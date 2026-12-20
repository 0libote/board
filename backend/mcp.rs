use crate::{Db, ResultResponse, auth, authorized, run};
use anyhow::Result;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
};
use rand::{RngCore, rngs::OsRng};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

mod oauth;
mod tools;

#[derive(Deserialize, Serialize, Default)]
#[serde(default, deny_unknown_fields)]
struct Permissions {
    #[serde(default = "legacy_read")]
    read: bool,
    create: bool,
    edit: bool,
    delete: bool,
}

// Existing grants predate the read checkbox and always included read access.
fn legacy_read() -> bool {
    true
}

impl Permissions {
    fn valid(&self) -> bool {
        self.read || (self.create && !self.edit && !self.delete)
    }
}

fn secret() -> String {
    let mut bytes = [0; 32];
    OsRng.fill_bytes(&mut bytes);
    format!("board_{}", hex::encode(bytes))
}

pub fn routes(db: &Connection) -> Result<Router<Db>> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS mcp_grants(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, permissions TEXT NOT NULL,
 access BLOB UNIQUE, expires INTEGER, refresh BLOB UNIQUE, valid_until INTEGER,
 code BLOB UNIQUE, challenge TEXT, callback TEXT, issuer TEXT)",
    )?;
    let origin = std::env::var("BOARD_PUBLIC_URL")
        .unwrap_or_default()
        .trim_end_matches('/')
        .to_string();
    let mut router = Router::new()
        .route("/api/mcp", get(list).post(create))
        .route("/api/mcp/{id}", delete(revoke))
        .route("/mcp", post(handle));
    if !origin.is_empty() {
        let host = origin
            .strip_prefix("https://")
            .and_then(|s| s.parse::<axum::http::uri::Authority>().ok());
        anyhow::ensure!(
            host.is_some() && !origin.contains('@'),
            "BOARD_PUBLIC_URL must be an HTTPS origin"
        );
        router = router.merge(oauth::routes());
    }
    Ok(router
        .layer(DefaultBodyLimit::max(256 * 1024))
        .layer(axum::Extension(origin)))
}
async fn list(
    State(db): State<Db>,
    h: HeaderMap,
    axum::Extension(origin): axum::Extension<String>,
) -> ResultResponse {
    authorized(db, h, move |db| {
        let mut stmt = db.prepare("SELECT id,name,permissions,callback IS NOT NULL FROM mcp_grants
             WHERE access IS NOT NULL AND (valid_until IS NULL OR valid_until>unixepoch()) ORDER BY id DESC")?;
        let mut grants = vec![];
        for row in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, bool>(3)?)))? {
            let (id, name, p, oauth) = row?;
            grants.push(json!({"id":id,"name":name,"permissions":serde_json::from_str::<Permissions>(&p)?,"oauth":oauth}));
        }
        let lan = std::env::var("BOARD_LAN_URL").unwrap_or_default();
        Ok(Json(json!({"origin":origin,"lan":lan.trim_end_matches('/'),"grants":grants})).into_response())
    })
    .await
}
#[derive(Deserialize)]
struct NewKey {
    name: String,
    permissions: Permissions,
}
async fn create(State(db): State<Db>, h: HeaderMap, Json(input): Json<NewKey>) -> ResultResponse {
    authorized(db, h, move |db| {
        let name = input.name.trim();
        if !input.permissions.valid() || name.is_empty() || name.chars().count() > 64 {
            return Ok(StatusCode::BAD_REQUEST.into_response());
        }
        let key = secret();
        db.execute(
            "INSERT INTO mcp_grants(name,permissions,access) VALUES(?,?,?)",
            params![
                name,
                serde_json::to_string(&input.permissions)?,
                auth::digest(&key)
            ],
        )?;
        Ok(Json(json!({"key":key})).into_response())
    })
    .await
}
async fn revoke(State(db): State<Db>, h: HeaderMap, Path(id): Path<i64>) -> ResultResponse {
    authorized(db, h, move |db| {
        db.execute("DELETE FROM mcp_grants WHERE id=?", [id])?;
        Ok(StatusCode::NO_CONTENT.into_response())
    })
    .await
}
async fn handle(
    State(db): State<Db>,
    h: HeaderMap,
    axum::Extension(origin): axum::Extension<String>,
    Json(body): Json<Value>,
) -> ResultResponse {
    if h.get(header::ORIGIN)
        .is_some_and(|o| origin.is_empty() || o != origin.as_str())
    {
        return Err(StatusCode::FORBIDDEN);
    }
    run(move || {
        let mut db = db.lock().unwrap();
        let key = h
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or_default();
        let permissions: Option<String> = db
            .query_row(
                "SELECT permissions FROM mcp_grants
             WHERE access=? AND (expires IS NULL OR expires>unixepoch())
             AND (issuer IS NULL OR issuer=?)",
                params![auth::digest(key), origin],
                |r| r.get(0),
            )
            .optional()?;
        let Some(p) = permissions else {
            let challenge = if origin.is_empty() {
                "Bearer".to_string()
            } else {
                format!(
                    "Bearer resource_metadata=\"{origin}/.well-known/oauth-protected-resource/mcp\""
                )
            };
            return Ok((
                StatusCode::UNAUTHORIZED,
                [(header::WWW_AUTHENTICATE, challenge)],
            )
                .into_response());
        };
        tools::dispatch(&mut db, serde_json::from_str(&p)?, body)
    })
    .await
}
