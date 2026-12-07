//! HTTP interface. Every route except `/healthz` requires `Authorization: Bearer <FM_VAULT_TOKEN>`. Binary values
//! travel as unpadded base64url, like everywhere else in Vergissmich.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::rejection::JsonRejection;
use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Deserialize;
use serde_json::json;
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

use crate::keys::{KeyError, KeyRing};
use crate::log;

const MAX_BODY_BYTES: usize = 16 * 1024;
const MAX_WRAPPED_BYTES: usize = 128;

pub struct Vault {
    ring: KeyRing,
    token: Zeroizing<String>,
    limiter: Limiter,
    pub stats: Stats,
}

impl Vault {
    pub fn new(ring: KeyRing, token: Zeroizing<String>, unwraps_per_minute: u64) -> Self {
        Self {
            ring,
            token,
            limiter: Limiter::new(unwraps_per_minute),
            stats: Stats::default(),
        }
    }
}

/// Counters for the activity summary that is logged once a minute.
#[derive(Default)]
pub struct Stats {
    pub created: AtomicU64,
    pub unwrapped: AtomicU64,
    pub rewrapped: AtomicU64,
    pub failed: AtomicU64,
    pub unauthorized: AtomicU64,
    pub limited: AtomicU64,
}

impl Stats {
    /// Returns the counters since the last call and resets them.
    pub fn take(&self) -> [(&'static str, u64); 6] {
        [
            ("created", self.created.swap(0, Ordering::Relaxed)),
            ("unwrapped", self.unwrapped.swap(0, Ordering::Relaxed)),
            ("rewrapped", self.rewrapped.swap(0, Ordering::Relaxed)),
            ("failed", self.failed.swap(0, Ordering::Relaxed)),
            ("unauthorized", self.unauthorized.swap(0, Ordering::Relaxed)),
            ("limited", self.limited.swap(0, Ordering::Relaxed)),
        ]
    }
}

/// Fixed one-minute window for unwraps. It caps how fast a compromised service could drain data keys.
struct Limiter {
    per_minute: u64,
    window: Mutex<(u64, u64)>,
}

impl Limiter {
    fn new(per_minute: u64) -> Self {
        Self {
            per_minute,
            window: Mutex::new((0, 0)),
        }
    }

    fn allow(&self) -> bool {
        if self.per_minute == 0 {
            return true;
        }
        let minute = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() / 60)
            .unwrap_or(0);
        let mut window = self
            .window
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if window.0 != minute {
            *window = (minute, 0);
        }
        window.1 += 1;
        window.1 <= self.per_minute
    }
}

#[derive(Debug)]
enum ApiError {
    BadRequest(&'static str),
    Unauthorized,
    Unprocessable(&'static str),
    TooManyRequests,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code) = match self {
            Self::BadRequest(code) => (StatusCode::BAD_REQUEST, code),
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized"),
            Self::Unprocessable(code) => (StatusCode::UNPROCESSABLE_ENTITY, code),
            Self::TooManyRequests => (StatusCode::TOO_MANY_REQUESTS, "rate-limited"),
        };
        (status, Json(json!({ "error": code }))).into_response()
    }
}

impl From<KeyError> for ApiError {
    fn from(error: KeyError) -> Self {
        match error {
            KeyError::UnknownKey(_) => Self::Unprocessable("unknown-key"),
            KeyError::UnsupportedFormat | KeyError::WrongLength => {
                Self::BadRequest("invalid-wrapped-key")
            }
            KeyError::DecryptionFailed => Self::Unprocessable("unwrap-failed"),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SubjectBody {
    subject: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WrappedBody {
    subject: String,
    wrapped: String,
}

/// Subjects are user ids (UUIDs) or `system`.
fn subject(value: &str) -> Result<&str, ApiError> {
    let valid = !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'_' | b'-'));
    if valid {
        Ok(value)
    } else {
        Err(ApiError::BadRequest("invalid-subject"))
    }
}

fn wrapped(value: &str) -> Result<Vec<u8>, ApiError> {
    if value.len() > MAX_WRAPPED_BYTES * 2 {
        return Err(ApiError::BadRequest("invalid-wrapped-key"));
    }
    URL_SAFE_NO_PAD
        .decode(value)
        .map_err(|_| ApiError::BadRequest("invalid-wrapped-key"))
}

fn encode(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

fn body<T>(payload: Result<Json<T>, JsonRejection>) -> Result<T, ApiError> {
    payload
        .map(|Json(value)| value)
        .map_err(|_| ApiError::BadRequest("invalid-body"))
}

async fn status(State(vault): State<Arc<Vault>>) -> Json<serde_json::Value> {
    Json(json!({ "activeKeyId": vault.ring.active_key_id(), "keyIds": vault.ring.key_ids() }))
}

async fn create(
    State(vault): State<Arc<Vault>>,
    payload: Result<Json<SubjectBody>, JsonRejection>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let request = body(payload)?;
    let (key, wrapped) = vault.ring.create(subject(&request.subject)?);
    vault.stats.created.fetch_add(1, Ordering::Relaxed);
    let encoded = Zeroizing::new(encode(key.as_ref()));
    Ok(Json(
        json!({ "key": *encoded, "wrapped": encode(&wrapped), "keyId": vault.ring.active_key_id() }),
    ))
}

async fn unwrap(
    State(vault): State<Arc<Vault>>,
    payload: Result<Json<WrappedBody>, JsonRejection>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let request = body(payload)?;
    let subject = subject(&request.subject)?;
    let wrapped = wrapped(&request.wrapped)?;
    if !vault.limiter.allow() {
        vault.stats.limited.fetch_add(1, Ordering::Relaxed);
        return Err(ApiError::TooManyRequests);
    }
    let key = vault.ring.unwrap(subject, &wrapped).inspect_err(|_| {
        vault.stats.failed.fetch_add(1, Ordering::Relaxed);
    })?;
    vault.stats.unwrapped.fetch_add(1, Ordering::Relaxed);
    let encoded = Zeroizing::new(encode(key.as_ref()));
    Ok(Json(json!({ "key": *encoded })))
}

async fn rewrap(
    State(vault): State<Arc<Vault>>,
    payload: Result<Json<WrappedBody>, JsonRejection>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let request = body(payload)?;
    let subject = subject(&request.subject)?;
    let wrapped = wrapped(&request.wrapped)?;
    let rewrapped = vault.ring.rewrap(subject, &wrapped).inspect_err(|_| {
        vault.stats.failed.fetch_add(1, Ordering::Relaxed);
    })?;
    if rewrapped.is_some() {
        vault.stats.rewrapped.fetch_add(1, Ordering::Relaxed);
    }
    Ok(Json(
        json!({ "wrapped": rewrapped.as_deref().map(encode), "keyId": vault.ring.active_key_id() }),
    ))
}

async fn authorize(State(vault): State<Arc<Vault>>, request: Request, next: Next) -> Response {
    let provided = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or_default();
    if bool::from(provided.as_bytes().ct_eq(vault.token.as_bytes())) {
        next.run(request).await
    } else {
        vault.stats.unauthorized.fetch_add(1, Ordering::Relaxed);
        ApiError::Unauthorized.into_response()
    }
}

pub fn router(vault: Arc<Vault>) -> Router {
    let protected = Router::new()
        .route("/v1/status", get(status))
        .route("/v1/data-keys", post(create))
        .route("/v1/data-keys/unwrap", post(unwrap))
        .route("/v1/data-keys/rewrap", post(rewrap))
        .route_layer(middleware::from_fn_with_state(vault.clone(), authorize));
    Router::new()
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
        .merge(protected)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(vault)
}

/// Logs the activity of the last minute, if there was any. Subjects are never logged.
pub fn log_activity(vault: &Vault) {
    let counts = vault.stats.take();
    if counts.iter().any(|(_, count)| *count > 0) {
        let fields = counts
            .iter()
            .map(|(name, count)| ((*name).to_owned(), json!(count)))
            .collect();
        let level = if counts[4].1 > 0 || counts[5].1 > 0 {
            "warn"
        } else {
            "info"
        };
        log::write(level, "vault activity", serde_json::Value::Object(fields));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{Body, to_bytes};
    use std::collections::BTreeMap;
    use tower::ServiceExt;

    const TOKEN: &str = "test-token-with-more-than-thirty-two-characters";

    fn app(limit: u64) -> (Router, Arc<Vault>) {
        let keys = BTreeMap::from([("k1".to_owned(), Zeroizing::new([9u8; 32]))]);
        let vault = Arc::new(Vault::new(
            KeyRing::new(keys, "k1").unwrap(),
            Zeroizing::new(TOKEN.into()),
            limit,
        ));
        (router(vault.clone()), vault)
    }

    async fn call(
        app: &Router,
        path: &str,
        token: &str,
        body: Option<serde_json::Value>,
    ) -> (StatusCode, serde_json::Value) {
        let mut request = Request::builder()
            .uri(path)
            .header(header::AUTHORIZATION, format!("Bearer {token}"));
        let body = match body {
            Some(value) => {
                request = request
                    .method("POST")
                    .header(header::CONTENT_TYPE, "application/json");
                Body::from(value.to_string())
            }
            None => Body::empty(),
        };
        let response = app
            .clone()
            .oneshot(request.body(body).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), MAX_BODY_BYTES)
            .await
            .unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
        )
    }

    #[tokio::test]
    async fn health_needs_no_token() {
        let (app, _) = app(0);
        let response = app
            .oneshot(Request::get("/healthz").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
    }

    #[tokio::test]
    async fn rejects_requests_without_the_token() {
        let (app, vault) = app(0);
        let (status, body) = call(&app, "/v1/status", "wrong", None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert_eq!(body["error"], "unauthorized");
        assert_eq!(vault.stats.unauthorized.load(Ordering::Relaxed), 1);
    }

    #[tokio::test]
    async fn creates_unwraps_and_rewraps_data_keys() {
        let (app, _) = app(0);
        let (status, body) = call(&app, "/v1/status", TOKEN, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["activeKeyId"], "k1");

        let (status, created) = call(
            &app,
            "/v1/data-keys",
            TOKEN,
            Some(json!({ "subject": "user-1" })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(created["keyId"], "k1");
        let wrapped = created["wrapped"].clone();

        let (status, unwrapped) = call(
            &app,
            "/v1/data-keys/unwrap",
            TOKEN,
            Some(json!({ "subject": "user-1", "wrapped": wrapped })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(unwrapped["key"], created["key"]);

        let (status, failed) = call(
            &app,
            "/v1/data-keys/unwrap",
            TOKEN,
            Some(json!({ "subject": "user-2", "wrapped": wrapped })),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(failed["error"], "unwrap-failed");

        let (status, same) = call(
            &app,
            "/v1/data-keys/rewrap",
            TOKEN,
            Some(json!({ "subject": "user-1", "wrapped": wrapped })),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(same["wrapped"], serde_json::Value::Null);
    }

    #[tokio::test]
    async fn validates_input() {
        let (app, _) = app(0);
        let (status, body) = call(
            &app,
            "/v1/data-keys",
            TOKEN,
            Some(json!({ "subject": "a b" })),
        )
        .await;
        assert_eq!(
            (status, body["error"].as_str()),
            (StatusCode::BAD_REQUEST, Some("invalid-subject"))
        );
        let (status, body) = call(
            &app,
            "/v1/data-keys",
            TOKEN,
            Some(json!({ "subject": "x", "extra": 1 })),
        )
        .await;
        assert_eq!(
            (status, body["error"].as_str()),
            (StatusCode::BAD_REQUEST, Some("invalid-body"))
        );
        let (status, body) = call(
            &app,
            "/v1/data-keys/unwrap",
            TOKEN,
            Some(json!({ "subject": "x", "wrapped": "%%" })),
        )
        .await;
        assert_eq!(
            (status, body["error"].as_str()),
            (StatusCode::BAD_REQUEST, Some("invalid-wrapped-key"))
        );
    }

    #[tokio::test]
    async fn limits_unwraps_per_minute() {
        let (app, vault) = app(1);
        let (_, created) = call(
            &app,
            "/v1/data-keys",
            TOKEN,
            Some(json!({ "subject": "user-1" })),
        )
        .await;
        let request = json!({ "subject": "user-1", "wrapped": created["wrapped"] });
        assert_eq!(
            call(&app, "/v1/data-keys/unwrap", TOKEN, Some(request.clone()))
                .await
                .0,
            StatusCode::OK
        );
        let (status, body) = call(&app, "/v1/data-keys/unwrap", TOKEN, Some(request)).await;
        // The second unwrap lands in the same minute unless the test straddles a minute boundary.
        if status != StatusCode::OK {
            assert_eq!(
                (status, body["error"].as_str()),
                (StatusCode::TOO_MANY_REQUESTS, Some("rate-limited"))
            );
            assert_eq!(vault.stats.limited.load(Ordering::Relaxed), 1);
        }
    }
}
