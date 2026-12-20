use crate::{Db, ResultResponse, auth, authorized, store, token};
use axum::{
    Extension, Router,
    extract::{
        State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, StatusCode, header},
    routing::get,
};
use rusqlite::Connection;
use std::time::Duration;
use tokio::{sync::watch, task::spawn_blocking, time};

pub fn routes(db: &Connection) -> Router<Db> {
    let (changes, receiver) = watch::channel(());
    // SQLite calls this before commit. Readers take the same mutex after the transaction ends.
    db.update_hook(Some(move |_, _: &str, table: &str, _| {
        if table == "board" || table == "sessions" {
            changes.send_replace(());
        }
    }));
    Router::new()
        .route("/api/workspace/live", get(upgrade))
        .layer(Extension(receiver))
}

async fn upgrade(
    State(db): State<Db>,
    Extension(changes): Extension<watch::Receiver<()>>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> ResultResponse {
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .ok_or(StatusCode::FORBIDDEN)?;
    let scheme = if headers
        .get("x-forwarded-proto")
        .is_some_and(|v| v == "https")
    {
        "https"
    } else {
        "http"
    };
    if !headers
        .get(header::ORIGIN)
        .is_some_and(|v| *v == format!("{scheme}://{host}"))
    {
        return Err(StatusCode::FORBIDDEN);
    }
    let session = token(&headers);
    authorized(db.clone(), headers, move |_| {
        Ok(ws
            .max_message_size(1024)
            .max_frame_size(1024)
            .on_upgrade(move |socket| serve(socket, db, session, changes)))
    })
    .await
}

async fn serve(mut socket: WebSocket, db: Db, session: String, mut changes: watch::Receiver<()>) {
    let mut last = None;
    let mut heartbeat = time::interval(Duration::from_secs(30));
    heartbeat.tick().await;
    let mut awaiting_pong = false;
    changes.mark_changed();
    loop {
        tokio::select! {
            result = changes.changed() => {
                if result.is_err() { break; }
                let db = db.clone();
                let session = session.clone();
                let revision = spawn_blocking(move || {
                    let db = db.lock().unwrap();
                    auth::status(&db, &session).ok()?.get("username")?;
                    store::revision(&db).ok()
                }).await;
                let Ok(Some(revision)) = revision else { break };
                if last != Some(revision) {
                    if socket.send(Message::Text(revision.to_string().into())).await.is_err() { break; }
                    last = Some(revision);
                }
            }
            _ = heartbeat.tick() => {
                if awaiting_pong || socket.send(Message::Ping(Default::default())).await.is_err() { break; }
                awaiting_pong = true;
            }
            message = socket.recv() => match message {
                Some(Ok(Message::Pong(_))) => awaiting_pong = false,
                Some(Ok(Message::Ping(_))) => (),
                _ => break,
            }
        }
    }
}
