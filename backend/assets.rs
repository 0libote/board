use axum::{
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
};
use include_dir::{Dir, include_dir};
static FILES: Dir = include_dir!("$CARGO_MANIFEST_DIR/dist");
static BR: Dir = include_dir!("$OUT_DIR/br");

fn accepts_br(headers: &HeaderMap) -> bool {
    headers
        .get_all(header::ACCEPT_ENCODING)
        .iter()
        .filter_map(|h| h.to_str().ok())
        .flat_map(|s| s.split(','))
        .any(|part| {
            let mut tokens = part.split(';').map(str::trim);
            tokens.next().is_some_and(|s| s.eq_ignore_ascii_case("br"))
                && tokens.all(|s| {
                    s.strip_prefix("q=")
                        .and_then(|q| q.parse::<f32>().ok())
                        .is_some_and(|q| q > 0.0)
                })
        })
}
pub async fn serve(uri: Uri, headers: HeaderMap) -> Response {
    let path = match uri.path() {
        "/" | "/oauth/authorize" | "/index.html" => "index.html",
        p if p.starts_with("/assets/") => &p[1..],
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let Some(file) = FILES.get_file(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = match path.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("woff2") => "font/woff2",
        Some("svg") => "image/svg+xml",
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let br = accepts_br(&headers).then(|| BR.get_file(path)).flatten();
    let cache = if path == "index.html" {
        "no-cache"
    } else {
        "public, max-age=31536000, immutable"
    };
    let mut response = (
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, cache),
            (header::VARY, "Accept-Encoding"),
        ],
        br.unwrap_or(file).contents(),
    )
        .into_response();
    if br.is_some() {
        response
            .headers_mut()
            .insert(header::CONTENT_ENCODING, "br".parse().unwrap());
    }
    response
}
