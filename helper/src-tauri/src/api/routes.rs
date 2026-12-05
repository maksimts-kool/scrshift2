//! The local API the website calls (`src/features/realtime/services/companion-api.ts`).
//!
//! | Route | |
//! | --- | --- |
//! | `GET /api/health` | `{ name, version, api, authorized }`, the only route without the token |
//! | `GET /api/info` | version, platform, default log folders, settings, update state |
//! | `PUT /api/settings` | `{ logDir, checkUpdates }` -> the saved settings |
//! | `GET /api/status` | the log watcher's status |
//! | `GET /api/lines` | every relevant line of the current log so far |
//! | `GET /api/events` | server-sent events: `status`, `lines`, `lagged` |
//! | `POST /api/open-log-folder` | show the Roblox log folder on this PC |
//! | `POST /api/update/check` | look for a newer helper (answers at once, 202) |
//! | `POST /api/update/install` | install it and restart (202) |
//!
//! Every route sits behind [`security::guard`](super::security::guard).

use std::convert::Infallible;
use std::sync::Arc;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{middleware, Json, Router};
use futures_util::{stream, Stream, StreamExt};
use serde::Serialize;
use tokio::sync::broadcast::error::RecvError;

use super::security::{self, Guard};
use super::{Host, API_VERSION};
use crate::roblox::discovery::default_log_dirs;
use crate::state::{AppState, HelperEvent, Settings};
use crate::updates::UpdateState;

pub struct Api {
    pub state: Arc<AppState>,
    pub host: Arc<dyn Host>,
}

type Shared = State<Arc<Api>>;

pub fn router(api: Arc<Api>, guard: Arc<Guard>) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/info", get(info))
        .route("/api/settings", put(put_settings))
        .route("/api/status", get(status))
        .route("/api/lines", get(lines))
        .route("/api/events", get(events))
        .route("/api/open-log-folder", post(open_log_folder))
        .route("/api/update/check", post(update_check))
        .route("/api/update/install", post(update_install))
        .fallback(|| async { error(StatusCode::NOT_FOUND, "unknown endpoint") })
        .with_state(api)
        .layer(middleware::from_fn_with_state(guard, security::guard))
}

fn error(status: StatusCode, msg: &str) -> Response {
    (status, Json(serde_json::json!({ "error": msg }))).into_response()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Health {
    name: &'static str,
    version: &'static str,
    api: u32,
    /// the request carried this helper's pairing token
    authorized: bool,
}

async fn health(State(api): Shared, headers: HeaderMap) -> Json<Health> {
    Json(Health {
        name: "scrshift-helper",
        version: env!("CARGO_PKG_VERSION"),
        api: API_VERSION,
        authorized: security::authorized(&headers, &api.state.token()),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    name: &'static str,
    version: &'static str,
    os: &'static str,
    arch: &'static str,
    default_log_dirs: Vec<String>,
    settings: Settings,
    update: UpdateState,
}

async fn info(State(api): Shared) -> Json<Info> {
    Json(Info {
        name: "SCR Shift Helper",
        version: env!("CARGO_PKG_VERSION"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        default_log_dirs: default_log_dirs()
            .iter()
            .map(|d| d.display().to_string())
            .collect(),
        settings: api.state.settings(),
        update: api.state.update_state(),
    })
}

async fn put_settings(State(api): Shared, Json(next): Json<Settings>) -> Response {
    let state = api.state.clone();
    // saving and restarting the watcher touch the disk and join a thread
    match tokio::task::spawn_blocking(move || state.set_settings(next)).await {
        Ok(Ok(saved)) => Json(saved).into_response(),
        Ok(Err(e)) => error(StatusCode::INTERNAL_SERVER_ERROR, &format!("couldn't save: {e}")),
        Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    }
}

async fn status(State(api): Shared) -> impl IntoResponse {
    Json(api.state.status())
}

async fn lines(State(api): Shared) -> impl IntoResponse {
    Json(api.state.lines())
}

fn sse_event(e: &HelperEvent) -> Event {
    let (name, data) = match e {
        HelperEvent::Lines(l) => ("lines", serde_json::to_string(l)),
        HelperEvent::Status(s) => ("status", serde_json::to_string(s)),
    };
    Event::default().event(name).data(data.unwrap_or_else(|_| "null".into()))
}

/// The watcher's events as they happen, starting with the current status. A
/// reader too slow to keep up gets `lagged` and should re-read `/api/lines`.
async fn events(State(api): Shared) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let rx = api.state.subscribe();
    let first = sse_event(&HelperEvent::Status(api.state.status()));
    let rest = stream::unfold(rx, |mut rx| async move {
        match rx.recv().await {
            Ok(e) => Some((Ok(sse_event(&e)), rx)),
            Err(RecvError::Lagged(n)) => Some((Ok(Event::default().event("lagged").data(n.to_string())), rx)),
            Err(RecvError::Closed) => None,
        }
    });
    Sse::new(stream::once(async move { Ok(first) }).chain(rest)).keep_alive(KeepAlive::default())
}

async fn open_log_folder(State(api): Shared) -> Response {
    match api.host.open_log_folder(&api.state.status()) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(e) => error(StatusCode::BAD_REQUEST, &e),
    }
}

async fn update_check(State(api): Shared) -> Response {
    api.host.check_update();
    (StatusCode::ACCEPTED, Json(api.state.update_state())).into_response()
}

async fn update_install(State(api): Shared) -> Response {
    match api.host.install_update() {
        Ok(()) => (StatusCode::ACCEPTED, Json(api.state.update_state())).into_response(),
        Err(e) => error(StatusCode::CONFLICT, &e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{to_bytes, Body};
    use axum::http::{header, Method, Request};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tower::ServiceExt;

    const PORT: u16 = 8788;
    const SITE: &str = security::SITE_URL;

    #[derive(Default)]
    struct MockHost {
        opened: AtomicUsize,
        checks: AtomicUsize,
    }

    impl Host for MockHost {
        fn open_log_folder(&self, _: &crate::roblox::WatcherStatus) -> Result<(), String> {
            self.opened.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }
        fn check_update(&self) {
            self.checks.fetch_add(1, Ordering::SeqCst);
        }
        fn install_update(&self) -> Result<(), String> {
            Err("no update to install".into())
        }
    }

    struct Fixture {
        app: Router,
        state: Arc<AppState>,
        host: Arc<MockHost>,
        _dir: tempfile::TempDir,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let state = AppState::load(Some(dir.path().join("helper.json")));
        let host = Arc::new(MockHost::default());
        let api = Arc::new(Api {
            state: state.clone(),
            host: host.clone(),
        });
        let guard = Arc::new(Guard {
            origins: security::allowed_origins(SITE, None),
            port: PORT,
            state: state.clone(),
        });
        Fixture {
            app: router(api, guard),
            state,
            host,
            _dir: dir,
        }
    }

    fn req(method: Method, path: &str) -> axum::http::request::Builder {
        Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::ORIGIN, SITE)
    }

    fn authed(f: &Fixture, method: Method, path: &str) -> axum::http::request::Builder {
        req(method, path).header(header::AUTHORIZATION, format!("Bearer {}", f.state.token()))
    }

    async fn send(f: &Fixture, r: Request<Body>) -> (StatusCode, HeaderMap, serde_json::Value) {
        let res = f.app.clone().oneshot(r).await.unwrap();
        let (parts, body) = res.into_parts();
        let bytes = to_bytes(body, 1 << 20).await.unwrap();
        let json = serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null);
        (parts.status, parts.headers, json)
    }

    #[tokio::test]
    async fn health_needs_an_allowed_origin_but_no_token() {
        let f = fixture();
        let (st, h, body) = send(&f, req(Method::GET, "/api/health").body(Body::empty()).unwrap()).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(h[header::ACCESS_CONTROL_ALLOW_ORIGIN], SITE);
        assert_eq!(body["name"], "scrshift-helper");
        assert_eq!(body["api"], API_VERSION);
        assert_eq!(body["authorized"], false);

        let (_, _, body) = send(&f, authed(&f, Method::GET, "/api/health").body(Body::empty()).unwrap()).await;
        assert_eq!(body["authorized"], true);
    }

    #[tokio::test]
    async fn refuses_bad_origins_and_hosts_before_doing_anything() {
        let f = fixture();
        let token = format!("Bearer {}", f.state.token());
        let cases: Vec<(Option<&str>, &str)> = vec![
            (None, "127.0.0.1:8788"),                          // no Origin (curl, a local program)
            (Some("null"), "127.0.0.1:8788"),                  // sandboxed iframe, file://
            (Some("https://evil.example"), "127.0.0.1:8788"),  // another site
            (Some("https://scrshift2-evil.vercel.app"), "127.0.0.1:8788"), // no wildcard
            (Some("http://scrshift2.vercel.app"), "127.0.0.1:8788"), // wrong scheme
            (Some(SITE), "evil.example:8788"),                 // DNS rebinding
            (Some(SITE), "127.0.0.1:9999"),
        ];
        for (origin, host) in cases {
            let mut r = Request::builder()
                .method(Method::POST)
                .uri("/api/open-log-folder")
                .header(header::HOST, host)
                .header(header::AUTHORIZATION, &token);
            if let Some(o) = origin {
                r = r.header(header::ORIGIN, o);
            }
            let (st, h, _) = send(&f, r.body(Body::empty()).unwrap()).await;
            assert_eq!(st, StatusCode::FORBIDDEN, "{origin:?} {host}");
            assert!(h.get(header::ACCESS_CONTROL_ALLOW_ORIGIN).is_none());
        }
        // even with the right token, nothing happened
        assert_eq!(f.host.opened.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn everything_else_needs_the_token() {
        let f = fixture();
        for (m, path) in [
            (Method::GET, "/api/info"),
            (Method::GET, "/api/status"),
            (Method::GET, "/api/lines"),
            (Method::GET, "/api/events"),
            (Method::POST, "/api/open-log-folder"),
            (Method::POST, "/api/update/check"),
        ] {
            let (st, h, body) = send(&f, req(m.clone(), path).body(Body::empty()).unwrap()).await;
            assert_eq!(st, StatusCode::UNAUTHORIZED, "{path}");
            // the site may read the refusal, to tell the player to pair
            assert_eq!(h[header::ACCESS_CONTROL_ALLOW_ORIGIN], SITE);
            assert_eq!(body["error"], "not paired with this helper");

            let wrong = req(m, path)
                .header(header::AUTHORIZATION, "Bearer 0000")
                .body(Body::empty())
                .unwrap();
            assert_eq!(send(&f, wrong).await.0, StatusCode::UNAUTHORIZED);
        }
        assert_eq!(f.host.opened.load(Ordering::SeqCst), 0);
        assert_eq!(f.host.checks.load(Ordering::SeqCst), 0);

        let (st, _, _) = send(&f, authed(&f, Method::POST, "/api/open-log-folder").body(Body::empty()).unwrap()).await;
        assert_eq!(st, StatusCode::NO_CONTENT);
        assert_eq!(f.host.opened.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_reset_token_stops_working() {
        let f = fixture();
        let old = authed(&f, Method::GET, "/api/status");
        f.state.reset_token().unwrap();
        assert_eq!(send(&f, old.body(Body::empty()).unwrap()).await.0, StatusCode::UNAUTHORIZED);
        let fresh = authed(&f, Method::GET, "/api/status").body(Body::empty()).unwrap();
        assert_eq!(send(&f, fresh).await.0, StatusCode::OK);
    }

    #[tokio::test]
    async fn preflight_with_private_network_access() {
        let f = fixture();
        let r = req(Method::OPTIONS, "/api/settings")
            .header(header::ACCESS_CONTROL_REQUEST_METHOD, "PUT")
            .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "authorization, content-type")
            .header("access-control-request-private-network", "true")
            .body(Body::empty())
            .unwrap();
        let (st, h, _) = send(&f, r).await;
        assert_eq!(st, StatusCode::NO_CONTENT);
        assert_eq!(h[header::ACCESS_CONTROL_ALLOW_ORIGIN], SITE);
        assert_eq!(h["access-control-allow-private-network"], "true");
        assert_eq!(h[header::ACCESS_CONTROL_ALLOW_HEADERS], "authorization, content-type");

        // no PNA request, no PNA answer
        let r = req(Method::OPTIONS, "/api/status")
            .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
            .body(Body::empty())
            .unwrap();
        let (st, h, _) = send(&f, r).await;
        assert_eq!(st, StatusCode::NO_CONTENT);
        assert!(h.get("access-control-allow-private-network").is_none());

        // a preflight from a stranger, or asking for more than the API uses
        let stranger = Request::builder()
            .method(Method::OPTIONS)
            .uri("/api/status")
            .header(header::HOST, "127.0.0.1:8788")
            .header(header::ORIGIN, "https://evil.example")
            .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
            .header("access-control-request-private-network", "true")
            .body(Body::empty())
            .unwrap();
        let (st, h, _) = send(&f, stranger).await;
        assert_eq!(st, StatusCode::FORBIDDEN);
        assert!(h.get("access-control-allow-private-network").is_none());
        for (method, hdrs) in [("DELETE", ""), ("GET", "x-custom"), ("PUT", "authorization, cookie")] {
            let r = req(Method::OPTIONS, "/api/settings")
                .header(header::ACCESS_CONTROL_REQUEST_METHOD, method)
                .header(header::ACCESS_CONTROL_REQUEST_HEADERS, hdrs)
                .body(Body::empty())
                .unwrap();
            assert_eq!(send(&f, r).await.0, StatusCode::FORBIDDEN, "{method} {hdrs}");
        }
    }

    #[tokio::test]
    async fn settings_round_trip() {
        let f = fixture();
        let r = authed(&f, Method::PUT, "/api/settings")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"logDir":" /my/logs ","checkUpdates":false}"#))
            .unwrap();
        let (st, _, body) = send(&f, r).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body, serde_json::json!({"logDir": "/my/logs", "checkUpdates": false}));
        // a log folder change starts the watcher on it
        assert_eq!(f.state.status().log_dirs, vec!["/my/logs".to_string()]);
        f.state.stop_watcher();

        let (_, _, info) = send(&f, authed(&f, Method::GET, "/api/info").body(Body::empty()).unwrap()).await;
        assert_eq!(info["settings"]["logDir"], "/my/logs");
        assert_eq!(info["update"]["current"], env!("CARGO_PKG_VERSION"));
        assert!(info["defaultLogDirs"].is_array());
    }

    #[tokio::test]
    async fn status_lines_and_updates() {
        let f = fixture();
        let (st, _, status) = send(&f, authed(&f, Method::GET, "/api/status").body(Body::empty()).unwrap()).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(status["watching"], false);
        let (_, _, lines) = send(&f, authed(&f, Method::GET, "/api/lines").body(Body::empty()).unwrap()).await;
        assert_eq!(lines, serde_json::json!({"generation": 0, "logFile": null, "from": 0, "lines": []}));

        let (st, _, _) = send(&f, authed(&f, Method::POST, "/api/update/check").body(Body::empty()).unwrap()).await;
        assert_eq!(st, StatusCode::ACCEPTED);
        assert_eq!(f.host.checks.load(Ordering::SeqCst), 1);
        let (st, _, body) = send(&f, authed(&f, Method::POST, "/api/update/install").body(Body::empty()).unwrap()).await;
        assert_eq!(st, StatusCode::CONFLICT);
        assert_eq!(body["error"], "no update to install");

        let (st, _, _) = send(&f, authed(&f, Method::GET, "/api/nope").body(Body::empty()).unwrap()).await;
        assert_eq!(st, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn event_stream_starts_with_the_status() {
        let f = fixture();
        let res = f
            .app
            .clone()
            .oneshot(authed(&f, Method::GET, "/api/events").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(res.headers()[header::CONTENT_TYPE], "text/event-stream");
        let mut body = res.into_body().into_data_stream();
        let first = body.next().await.unwrap().unwrap();
        let text = String::from_utf8_lossy(&first);
        assert!(text.starts_with("event: status\ndata: {"), "{text}");
    }
}
