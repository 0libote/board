mod assets;
mod auth;
mod live;
mod mcp;
mod model;
mod schedule;
mod store;
use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use rusqlite::Connection;
use std::{
    env,
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::task::spawn_blocking;
type Db = Arc<Mutex<Connection>>;
type ResultResponse = Result<Response, StatusCode>;
fn status(code: u16) -> StatusCode {
    StatusCode::from_u16(code).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR)
}
fn token(headers: &HeaderMap) -> String {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(';'))
        .find_map(|s| s.trim().strip_prefix("board_session="))
        .unwrap_or_default()
        .to_owned()
}
async fn run(f: impl FnOnce() -> anyhow::Result<Response> + Send + 'static) -> ResultResponse {
    spawn_blocking(f)
        .await
        .map_err(anyhow::Error::from)
        .and_then(|r| r)
        .map_err(|e| {
            eprintln!("Request failed: {e}");
            StatusCode::INTERNAL_SERVER_ERROR
        })
}
async fn session(State(db): State<Db>, headers: HeaderMap) -> ResultResponse {
    run(move || Ok(Json(auth::status(&db.lock().unwrap(), &token(&headers))?).into_response()))
        .await
}
fn login_address(
    peer: std::net::IpAddr,
    headers: &HeaderMap,
    proxy: Option<std::net::IpAddr>,
) -> std::net::IpAddr {
    if Some(peer) == proxy {
        return headers
            .get("cf-connecting-ip")
            .and_then(|h| h.to_str().ok())
            .and_then(|s| s.parse().ok())
            .unwrap_or(peer);
    }
    peer
}

#[test]
fn only_configured_tunnel_can_forward_login_address() {
    let mut headers = HeaderMap::new();
    headers.insert("cf-connecting-ip", "203.0.113.42".parse().unwrap());
    let peer = "192.168.1.2".parse().unwrap();
    assert_eq!(login_address(peer, &headers, None), peer);
    assert_eq!(
        login_address(peer, &headers, Some("192.168.1.3".parse().unwrap())),
        peer
    );
    assert_eq!(
        login_address(peer, &headers, Some(peer)).to_string(),
        "203.0.113.42"
    );
}

async fn account(
    State(db): State<Db>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Path(action): Path<String>,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> ResultResponse {
    run(move || {
        let secure = headers
            .get("x-forwarded-proto")
            .is_some_and(|v| v == "https");
        let client = login_address(
            addr.ip(),
            &headers,
            env::var("BOARD_CLOUDFLARED_IP")
                .ok()
                .and_then(|s| s.parse().ok()),
        );
        let (code, new_token) = match action.as_str() {
            "logout" => {
                auth::logout(&db.lock().unwrap(), &token(&headers))?;
                (204, Some(String::new()))
            }
            "login" | "setup" => auth::authenticate(&db, &action, body, client)?,
            _ => return Ok(StatusCode::NOT_FOUND.into_response()),
        };
        let mut response = status(code).into_response();
        if let Some(t) = new_token {
            response
                .headers_mut()
                .insert(header::SET_COOKIE, auth::cookie(&t, secure).parse()?);
        }
        Ok(response)
    })
    .await
}
async fn authorized(
    db: Db,
    headers: HeaderMap,
    operation: impl FnOnce(&mut Connection) -> anyhow::Result<Response> + Send + 'static,
) -> ResultResponse {
    run(move || {
        let mut db = db.lock().unwrap();
        if auth::status(&db, &token(&headers))?
            .get("username")
            .is_none()
        {
            return Ok(StatusCode::UNAUTHORIZED.into_response());
        }
        operation(&mut db)
    })
    .await
}
async fn workspace(State(db): State<Db>, h: HeaderMap) -> ResultResponse {
    authorized(db, h, |db| Ok(Json(store::read(db)?).into_response())).await
}
async fn save(
    State(db): State<Db>,
    h: HeaderMap,
    Json(body): Json<model::Workspace>,
) -> ResultResponse {
    authorized(db, h, move |db| {
        Ok(status(store::save(db, body)?).into_response())
    })
    .await
}
async fn task(State(db): State<Db>, h: HeaderMap, Path(id): Path<i64>) -> ResultResponse {
    authorized(db, h, move |db| {
        Ok(match store::task(db, id)? {
            Some(t) => Json(t).into_response(),
            None => StatusCode::NOT_FOUND.into_response(),
        })
    })
    .await
}
async fn create(
    State(db): State<Db>,
    h: HeaderMap,
    Json(body): Json<model::TaskEdit>,
) -> ResultResponse {
    authorized(db, h, move |db| {
        Ok(status(store::write_task(db, None, body, None)?).into_response())
    })
    .await
}
#[derive(serde::Deserialize)]
struct Delete {
    revision: i64,
}
async fn delete(
    State(db): State<Db>,
    h: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<Delete>,
) -> ResultResponse {
    authorized(db, h, move |db| {
        Ok(status(store::delete(db, id, body.revision)?).into_response())
    })
    .await
}
#[derive(serde::Deserialize)]
struct Position {
    before: Option<i64>,
}
async fn edit(
    Query(position): Query<Position>,
    State(db): State<Db>,
    h: HeaderMap,
    Path(id): Path<i64>,
    Json(body): Json<model::TaskEdit>,
) -> ResultResponse {
    authorized(db, h, move |db| {
        Ok(status(store::write_task(db, Some(id), body, position.before)?).into_response())
    })
    .await
}
async fn history(
    State(db): State<Db>,
    h: HeaderMap,
    Path((key, id)): Path<(String, i64)>,
) -> ResultResponse {
    authorized(db, h, move |db| {
        Ok(Json(store::history(db, &key, id)?).into_response())
    })
    .await
}

async fn headers(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let path = req.uri().path();
    let session_check = path == "/api/session" && req.method() == Method::GET;
    if path.starts_with("/api/")
        && !session_check
        && req
            .headers()
            .get("sec-fetch-site")
            .is_some_and(|v| v == "cross-site")
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.entry(header::CACHE_CONTROL)
        .or_insert("no-store".parse().unwrap());
    const CSP: &str = concat!(
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; ",
        "frame-ancestors 'none'; base-uri 'none'"
    );
    h.insert(header::CONTENT_SECURITY_POLICY, CSP.parse().unwrap());
    h.insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    res
}
#[tokio::main(worker_threads = 2)]
async fn main() -> anyhow::Result<()> {
    if env::args().nth(1).as_deref() == Some("--types") {
        print!("{}", model::bindings());
        return Ok(());
    }
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let port = env::var("PORT")
        .unwrap_or_else(|_| "8080".into())
        .parse::<u16>()?;
    if env::args().nth(1).as_deref() == Some("--health") {
        use std::io::{Read, Write};
        let mut stream = std::net::TcpStream::connect(("127.0.0.1", port))?;
        stream.set_read_timeout(Some(Duration::from_secs(3)))?;
        stream
            .write_all(b"GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")?;
        let mut response = String::new();
        stream.read_to_string(&mut response)?;
        anyhow::ensure!(response.starts_with("HTTP/1.1 200 ") && response.ends_with("ok"));
        return Ok(());
    }
    let dir = PathBuf::from(env::var_os("DATA_DIR").unwrap_or_else(|| "data".into()));
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("board.sqlite");
    match env::args().nth(1).as_deref() {
        Some("--backup") => return store::export(&path, std::io::stdout().lock()),
        Some("--restore") => return store::restore(&path, std::io::stdin().lock()),
        Some(other) => anyhow::bail!("Unknown argument {other}"),
        None => {}
    }
    let db = store::open(&path)?;
    let live = live::routes(&db);
    let integrations = mcp::routes(&db)?;
    let configured = auth::status(&db, "")?["setup"] == false;
    let db = Arc::new(Mutex::new(db));
    schedule::spawn(db.clone());
    let app = Router::new()
        .merge(live)
        .merge(integrations)
        .route("/health", get(|| async { "ok" }))
        .route("/api/session", get(session))
        .route(
            "/api/{action}",
            post(account).layer(DefaultBodyLimit::max(8192)),
        )
        .route("/api/workspace", get(workspace).put(save))
        .route("/api/tasks", post(create))
        .route("/api/tasks/{id}", get(task).patch(edit).delete(delete))
        .route("/api/history/{key}/{id}", get(history))
        .fallback_service(get(assets::serve))
        .layer(DefaultBodyLimit::max(5_100_000))
        .layer(axum::middleware::from_fn(headers))
        .with_state(db);
    let listener = tokio::net::TcpListener::bind((host.as_str(), port)).await?;
    println!("Board listening on {}", listener.local_addr()?);
    tokio::spawn(async move {
        if !configured {
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
        loop {
            let p = path.clone();
            if let Err(e) = spawn_blocking(move || store::backup(&Connection::open(&p)?, &p))
                .await
                .unwrap_or_else(|e| Err(e.into()))
            {
                eprintln!("Backup failed: {e}")
            }
            tokio::time::sleep(Duration::from_secs(86400)).await;
        }
    });
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
