use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

use forget_me_vault::{config, http, log};
use serde_json::json;

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        return healthcheck();
    }
    let config = match config::from_env() {
        Ok(config) => config,
        Err(message) => {
            log::write(
                "error",
                "invalid configuration",
                json!({ "error": message }),
            );
            return ExitCode::FAILURE;
        }
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    match runtime.block_on(serve(config)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            log::write(
                "error",
                "vault stopped",
                json!({ "error": error.to_string() }),
            );
            ExitCode::FAILURE
        }
    }
}

async fn serve(config: config::Config) -> std::io::Result<()> {
    let key_ids = config.ring.key_ids();
    let active = config.ring.active_key_id().to_owned();
    let vault = Arc::new(http::Vault::new(
        config.ring,
        config.token,
        config.unwraps_per_minute,
    ));
    let listener = tokio::net::TcpListener::bind(&config.bind).await?;
    log::write(
        "info",
        "vault listening",
        json!({ "bind": config.bind, "activeKeyId": active, "keyIds": key_ids, "unwrapsPerMinute": config.unwraps_per_minute }),
    );
    let reporter = {
        let vault = vault.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(60));
            interval.tick().await;
            loop {
                interval.tick().await;
                http::log_activity(&vault);
            }
        })
    };
    axum::serve(listener, http::router(vault.clone()))
        .with_graceful_shutdown(shutdown())
        .await?;
    reporter.abort();
    http::log_activity(&vault);
    log::write("info", "vault stopped", json!({}));
    Ok(())
}

async fn shutdown() {
    let interrupt = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .expect("SIGTERM handler");
        tokio::select! {
            _ = interrupt => {},
            _ = terminate.recv() => {},
        }
    }
    #[cfg(not(unix))]
    let _ = interrupt.await;
}

/// `forget-me-vault healthcheck`: exits 0 when the local vault answers /healthz. Used by the container healthcheck,
/// because the distroless image has no shell or curl.
fn healthcheck() -> ExitCode {
    let bind = std::env::var("FM_VAULT_BIND").unwrap_or_else(|_| config::DEFAULT_BIND.to_owned());
    let port = bind
        .rsplit(':')
        .next()
        .and_then(|port| port.parse::<u16>().ok())
        .unwrap_or(4010);
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let healthy = (|| -> std::io::Result<bool> {
        let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(2))?;
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;
        stream
            .write_all(b"GET /healthz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")?;
        let mut response = String::new();
        stream.read_to_string(&mut response)?;
        Ok(response.split_whitespace().nth(1) == Some("204"))
    })();
    if matches!(healthy, Ok(true)) {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
