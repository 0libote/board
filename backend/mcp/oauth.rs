use super::*;
use axum::{Extension, Form, extract::Query};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};

pub(super) fn routes() -> Router<Db> {
    Router::new()
        .route("/.well-known/oauth-protected-resource/mcp", get(resource))
        .route("/.well-known/oauth-protected-resource", get(resource))
        .route("/.well-known/oauth-authorization-server", get(metadata))
        .route("/oauth/register", post(register))
        .route("/api/mcp/approve", post(approve))
        .route("/oauth/token", post(exchange))
}
async fn resource(Extension(origin): Extension<String>) -> Json<Value> {
    Json(
        json!({"resource":format!("{origin}/mcp"),"authorization_servers":[origin],"scopes_supported":["board"]}),
    )
}
async fn metadata(Extension(origin): Extension<String>) -> Json<Value> {
    Json(json!({
            "issuer":origin,"authorization_endpoint":format!("{origin}/oauth/authorize"),
            "registration_endpoint":format!("{origin}/oauth/register"),"token_endpoint":format!("{origin}/oauth/token"),
            "authorization_response_iss_parameter_supported":true,"response_types_supported":["code"],
            "grant_types_supported":["authorization_code","refresh_token"],"code_challenge_methods_supported":["S256"],
            "token_endpoint_auth_methods_supported":["none"],"scopes_supported":["board","offline_access"]}))
}

// Public clients have no secret. Bind each client ID to one trusted callback without storing registrations.
fn client(callback: &str) -> Option<String> {
    let valid = callback == "https://chatgpt.com/connector_platform_oauth_redirect"
        || callback
            .strip_prefix("https://chatgpt.com/connector/oauth/")
            .is_some_and(|id| {
                !id.is_empty()
                    && id.len() <= 128
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            });
    valid.then(|| hex::encode(auth::digest(callback)))
}
fn error(reason: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({"error":reason}))).into_response()
}
#[derive(Deserialize)]
struct Registration {
    redirect_uris: Vec<String>,
}
async fn register(Json(input): Json<Registration>) -> Response {
    if let [callback] = input.redirect_uris.as_slice()
        && let Some(id) = client(callback)
    {
        return (StatusCode::CREATED, Json(json!({"client_id":id,"redirect_uris":[callback],"token_endpoint_auth_method":"none","grant_types":["authorization_code","refresh_token"],"response_types":["code"]}))).into_response();
    }
    error("invalid_redirect_uri")
}
#[derive(Deserialize)]
struct Authorization {
    client_id: String,
    redirect_uri: String,
    response_type: String,
    code_challenge: String,
    code_challenge_method: String,
    state: String,
    resource: String,
    #[serde(default)]
    scope: String,
}
#[derive(Deserialize)]
struct Decision {
    allow: bool,
    permissions: Permissions,
}
async fn approve(
    State(db): State<Db>,
    Extension(origin): Extension<String>,
    h: HeaderMap,
    Query(q): Query<Authorization>,
    Json(decision): Json<Decision>,
) -> ResultResponse {
    if (decision.allow && !decision.permissions.valid())
        || h.get(header::ORIGIN).is_none_or(|v| v != origin.as_str())
        || client(&q.redirect_uri).as_ref() != Some(&q.client_id)
        || q.response_type != "code"
        || q.code_challenge_method != "S256"
        || !URL_SAFE_NO_PAD
            .decode(&q.code_challenge)
            .is_ok_and(|v| v.len() == 32)
        || q.resource != format!("{origin}/mcp")
        || q.state.is_empty()
        || q.scope
            .split_whitespace()
            .any(|s| !matches!(s, "board" | "offline_access"))
    {
        return Ok(error("invalid_request"));
    }
    authorized(db, h, move |db| {
        let mut query = form_urlencoded::Serializer::new(String::new());
        query.append_pair("iss", &origin).append_pair("state", &q.state);
        if decision.allow {
            let code = secret();
            db.execute("DELETE FROM mcp_grants WHERE valid_until<=unixepoch()", [])?;
            db.execute(
                "INSERT INTO mcp_grants(name,permissions,code,challenge,callback,issuer,valid_until) VALUES('ChatGPT',?,?,?,?,?,unixepoch()+120)",
                params![serde_json::to_string(&decision.permissions)?, auth::digest(&code), q.code_challenge, q.redirect_uri, origin],
            )?;
            query.append_pair("code", &code);
        } else {
            query.append_pair("error", "access_denied");
        }
        Ok(Json(json!({"redirect":format!("{}?{}",q.redirect_uri,query.finish())})).into_response())
    })
    .await
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Exchange {
    grant_type: String,
    client_id: String,
    redirect_uri: String,
    code: String,
    code_verifier: String,
    refresh_token: String,
    resource: String,
}
async fn exchange(
    State(db): State<Db>,
    Extension(origin): Extension<String>,
    Form(q): Form<Exchange>,
) -> ResultResponse {
    run(move || {
        if !q.resource.is_empty() && q.resource != format!("{origin}/mcp") {
            return Ok(error("invalid_target"));
        }
        let db = db.lock().unwrap();
        let access = secret();
        let refresh = secret();
        let changed = match q.grant_type.as_str() {
            "authorization_code" if client(&q.redirect_uri).as_ref() == Some(&q.client_id) && (43..=128).contains(&q.code_verifier.len()) => db.execute(
                "UPDATE mcp_grants SET access=?,refresh=?,expires=unixepoch()+3600,
                    valid_until=unixepoch()+2592000,code=NULL,challenge=NULL
                 WHERE code=? AND challenge=? AND callback=? AND issuer=? AND valid_until>unixepoch()",
                params![auth::digest(&access), auth::digest(&refresh), auth::digest(&q.code), URL_SAFE_NO_PAD.encode(auth::digest(&q.code_verifier)), q.redirect_uri, origin],
            )?,
            "refresh_token" => {
                let hash = auth::digest(&q.refresh_token);
                let callback: Option<String> = db.query_row("SELECT callback FROM mcp_grants WHERE refresh=?", [hash], |r| r.get(0)).optional()?;
                if callback.as_deref().and_then(client).as_ref() != Some(&q.client_id) {
                    return Ok(error("invalid_grant"));
                }
                db.execute("UPDATE mcp_grants SET access=?,refresh=?,expires=unixepoch()+3600,
                    valid_until=unixepoch()+2592000
                 WHERE refresh=? AND issuer=? AND valid_until>unixepoch()", params![auth::digest(&access), auth::digest(&refresh), hash, origin])?
            }
            _ => 0,
        };
        if changed != 1 {
            return Ok(error("invalid_grant"));
        }
        Ok(Json(json!({"token_type":"Bearer","access_token":access,"expires_in":3600,"refresh_token":refresh,"scope":"board"})).into_response())
    })
    .await
}
