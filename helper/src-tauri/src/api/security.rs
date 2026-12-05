//! Who may talk to the local API.
//!
//! The API hands out the player's live position and lets a caller change
//! where logs are read from, so every request has to clear all of these:
//!
//! 1. **Loopback only.** The server binds `127.0.0.1` (see `server.rs`);
//!    nothing else on the network can reach it.
//! 2. **Host header.** Must be `127.0.0.1:<port>` or `localhost:<port>`, which
//!    defeats DNS rebinding (an attacker's domain re-pointed at 127.0.0.1
//!    still sends its own name as the Host).
//! 3. **Origin.** Must be present and match one of the allowed origins
//!    exactly (the website, plus the Vite dev server in debug builds, plus
//!    `SCRSHIFT_ALLOWED_ORIGINS`). There is no wildcard. A request without an
//!    Origin, or with `Origin: null`, is refused, preflights included. The
//!    check runs *before* the handler, so a refused request has no effect:
//!    CORS alone would only stop the page from reading the answer.
//! 4. **Pairing token.** Every endpoint except `/api/health` needs
//!    `Authorization: Bearer <token>`. The token is random (256 bits), kept
//!    in the helper's config file and given to the website only when the
//!    player picks "Connect to website" in the tray, which opens the site with
//!    the token in the URL fragment (never sent to any server). Origin checks
//!    keep other web pages out; the token also keeps out local programs and
//!    browser extensions that can forge an Origin header.
//!
//! Chrome's Private Network Access preflight (a public https page calling a
//! loopback address) is answered with `Access-Control-Allow-Private-Network`
//! for allowed origins only. Chrome's newer Local Network Access asks the
//! player for permission instead; nothing to do here for that.

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;

use crate::state::AppState;

/// The website, as deployed on Vercel.
pub const SITE_URL: &str = "https://scrshift2.vercel.app";
/// The Vite dev server (`npm run dev`), allowed in debug builds only.
pub const DEV_ORIGINS: [&str; 2] = ["http://localhost:5173", "http://127.0.0.1:5173"];

/// Methods and request headers the API accepts.
const ALLOW_METHODS: &str = "GET, POST, PUT";
const ALLOW_HEADERS: [&str; 2] = ["authorization", "content-type"];
const HEALTH: &str = "/api/health";

const REQUEST_PNA: HeaderName = HeaderName::from_static("access-control-request-private-network");
const ALLOW_PNA: HeaderName = HeaderName::from_static("access-control-allow-private-network");

/// The canonical form of an http(s) origin (`scheme://host[:port]`,
/// lower-case, default port left out), or `None` if `s` isn't one. Browsers
/// send Origin headers in exactly this form, so allowed origins are stored
/// normalised and compared byte for byte.
pub fn normalize_origin(s: &str) -> Option<String> {
    let s = s.trim().trim_end_matches('/');
    let (scheme, rest) = s.split_once("://")?;
    let scheme = scheme.to_ascii_lowercase();
    let default_port = match scheme.as_str() {
        "http" => "80",
        "https" => "443",
        _ => return None,
    };
    let rest = rest.to_ascii_lowercase();
    let (host, port) = match rest.split_once(':') {
        Some((h, p)) => (h, Some(p)),
        None => (rest.as_str(), None),
    };
    let host_ok = !host.is_empty()
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        && !host.starts_with(['.', '-'])
        && !host.ends_with(['.', '-']);
    if !host_ok {
        return None;
    }
    match port {
        None => Some(format!("{scheme}://{host}")),
        Some(p) if p.is_empty() || p.len() > 5 || !p.bytes().all(|b| b.is_ascii_digit()) => None,
        Some(p) if p.parse::<u16>().ok().filter(|&n| n > 0).is_none() => None,
        Some(p) if p == default_port => Some(format!("{scheme}://{host}")),
        Some(p) => Some(format!("{scheme}://{host}:{p}")),
    }
}

/// The origins allowed to call the API: the website's, the dev server's in
/// debug builds, and any listed (comma-separated) in `extra`.
pub fn allowed_origins(site_url: &str, extra: Option<&str>) -> Vec<String> {
    let mut list: Vec<String> = Vec::new();
    let mut add = |o: &str| match normalize_origin(o) {
        Some(o) if !list.contains(&o) => list.push(o),
        Some(_) => {}
        None => tracing::warn!("ignoring {o:?}: not an http(s) origin"),
    };
    add(site_url);
    if cfg!(debug_assertions) {
        DEV_ORIGINS.iter().for_each(|o| add(o));
    }
    for o in extra.unwrap_or_default().split(',').filter(|o| !o.trim().is_empty()) {
        add(o);
    }
    list
}

/// Is `host` (a Host header) this server on the loopback address?
pub fn host_allowed(host: &str, port: u16) -> bool {
    let Some((name, p)) = host.rsplit_once(':') else {
        return false;
    };
    p == port.to_string() && (name == "127.0.0.1" || name.eq_ignore_ascii_case("localhost"))
}

/// Compares in time that doesn't depend on where the inputs differ.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Does the request carry this helper's pairing token?
pub fn authorized(headers: &HeaderMap, token: &str) -> bool {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .is_some_and(|given| constant_time_eq(given.trim().as_bytes(), token.as_bytes()))
}

/// What the guard needs: the allowed origins, the port and the token.
pub struct Guard {
    pub origins: Vec<String>,
    pub port: u16,
    pub state: Arc<AppState>,
}

fn refuse(status: StatusCode, msg: &str) -> Response {
    (status, Json(serde_json::json!({ "error": msg }))).into_response()
}

/// Headers every answer to an allowed origin gets.
fn with_cors(mut res: Response, origin: &HeaderValue) -> Response {
    let h = res.headers_mut();
    h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin.clone());
    h.append(header::VARY, HeaderValue::from_static("Origin"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    res
}

/// A CORS preflight from an allowed origin: says yes only to the methods and
/// headers the API uses.
fn preflight(headers: &HeaderMap, origin: &HeaderValue) -> Response {
    let method_ok = headers
        .get(header::ACCESS_CONTROL_REQUEST_METHOD)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|m| ["GET", "POST", "PUT"].contains(&m));
    let headers_ok = headers
        .get(header::ACCESS_CONTROL_REQUEST_HEADERS)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(',')
        .map(|h| h.trim().to_ascii_lowercase())
        .filter(|h| !h.is_empty())
        .all(|h| ALLOW_HEADERS.contains(&h.as_str()));
    if !method_ok || !headers_ok {
        return refuse(StatusCode::FORBIDDEN, "method or header not allowed");
    }
    let mut res = Response::builder()
        .status(StatusCode::NO_CONTENT)
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, ALLOW_METHODS)
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, ALLOW_HEADERS.join(", "))
        .header(header::ACCESS_CONTROL_MAX_AGE, "600")
        .body(Body::empty())
        .expect("static preflight response");
    let wants_pna = headers
        .get(&REQUEST_PNA)
        .is_some_and(|v| v.as_bytes().eq_ignore_ascii_case(b"true"));
    if wants_pna {
        res.headers_mut().insert(ALLOW_PNA, HeaderValue::from_static("true"));
    }
    with_cors(res, origin)
}

/// The middleware in front of every route (see the module docs).
pub async fn guard(State(g): State<Arc<Guard>>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok()).unwrap_or("");
    if !host_allowed(host, g.port) {
        tracing::warn!("refused a request for host {host:?}");
        return refuse(StatusCode::FORBIDDEN, "host not allowed");
    }
    let origin = match headers.get(header::ORIGIN) {
        Some(o) if o.to_str().is_ok_and(|o| g.origins.iter().any(|a| a == o)) => o.clone(),
        other => {
            tracing::warn!("refused a request from origin {other:?}");
            return refuse(StatusCode::FORBIDDEN, "origin not allowed");
        }
    };
    if req.method() == Method::OPTIONS {
        return preflight(headers, &origin);
    }
    if req.uri().path() != HEALTH && !authorized(headers, &g.state.token()) {
        return with_cors(refuse(StatusCode::UNAUTHORIZED, "not paired with this helper"), &origin);
    }
    with_cors(next.run(req).await, &origin)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origins_normalise() {
        assert_eq!(normalize_origin("https://scrshift2.vercel.app/").as_deref(), Some(SITE_URL));
        assert_eq!(normalize_origin("HTTPS://SCRshift2.Vercel.app:443").as_deref(), Some(SITE_URL));
        assert_eq!(
            normalize_origin("http://localhost:5173").as_deref(),
            Some("http://localhost:5173")
        );
        assert_eq!(normalize_origin("http://localhost:80").as_deref(), Some("http://localhost"));
        for bad in [
            "scrshift2.vercel.app",
            "ftp://example.com",
            "https://",
            "https://a.com/path",
            "https://user@a.com",
            "https://a.com:0",
            "https://a.com:99999",
            "https://a.com:",
            "https://*.vercel.app",
            "null",
        ] {
            assert_eq!(normalize_origin(bad), None, "{bad}");
        }
    }

    #[test]
    fn origin_list() {
        let list = allowed_origins(SITE_URL, Some(" http://localhost:4000 ,bogus,, https://scrshift2.vercel.app"));
        assert_eq!(list[0], SITE_URL);
        assert!(list.contains(&"http://localhost:4000".to_string()));
        assert!(!list.iter().any(|o| o.contains("bogus")));
        assert_eq!(list.iter().filter(|o| *o == SITE_URL).count(), 1);
        // tests are debug builds
        assert!(list.contains(&"http://localhost:5173".to_string()));
    }

    #[test]
    fn hosts() {
        assert!(host_allowed("127.0.0.1:8788", 8788));
        assert!(host_allowed("LOCALHOST:8788", 8788));
        assert!(!host_allowed("127.0.0.1:8789", 8788));
        assert!(!host_allowed("127.0.0.1", 8788));
        assert!(!host_allowed("evil.example:8788", 8788));
        assert!(!host_allowed("localhost.evil.example:8788", 8788));
        assert!(!host_allowed("", 8788));
    }

    #[test]
    fn tokens() {
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"abcd"));
        let mut h = HeaderMap::new();
        assert!(!authorized(&h, "secret"));
        h.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer secret"));
        assert!(authorized(&h, "secret"));
        assert!(!authorized(&h, "other"));
        h.insert(header::AUTHORIZATION, HeaderValue::from_static("Basic secret"));
        assert!(!authorized(&h, "secret"));
    }
}
