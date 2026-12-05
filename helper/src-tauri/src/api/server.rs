//! The HTTP server: Axum on Tokio, on the loopback address only.

use std::io;
use std::net::{Ipv4Addr, TcpListener};
use std::sync::Arc;

use super::routes::{self, Api};
use super::security::Guard;

/// The port the website looks for the helper on.
pub const DEFAULT_PORT: u16 = 8788;

/// `SCRSHIFT_PORT` for development (the website's `VITE_HELPER_URL` has to
/// match), else [`DEFAULT_PORT`].
pub fn port() -> u16 {
    std::env::var("SCRSHIFT_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .filter(|&p| p != 0)
        .unwrap_or(DEFAULT_PORT)
}

/// Take the port on 127.0.0.1. There is deliberately no way to bind any
/// other address: only programs on this PC can reach the API. Fails when
/// the port is taken, typically by a helper that's already running.
pub fn bind(port: u16) -> io::Result<TcpListener> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

/// Serve the API on `listener` until the helper quits.
pub async fn serve(listener: TcpListener, api: Arc<Api>, guard: Arc<Guard>) -> io::Result<()> {
    let listener = tokio::net::TcpListener::from_std(listener)?;
    tracing::info!("API listening on http://{}", listener.local_addr()?);
    axum::serve(listener, routes::router(api, guard)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binds_loopback_only() {
        let l = bind(0).unwrap();
        assert!(l.local_addr().unwrap().ip().is_loopback());
    }
}
