//! Configuration from the environment, with the same variable names and formats as the TypeScript services.

use std::collections::BTreeMap;
use std::env;
use std::fs;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use zeroize::Zeroizing;

use crate::keys::{KEY_BYTES, KeyRing, SecretKey};

pub const DEFAULT_BIND: &str = "127.0.0.1:4010";
const DEFAULT_UNWRAPS_PER_MINUTE: u64 = 6_000;

pub struct Config {
    pub ring: KeyRing,
    /// Shared bearer token of the services that may use the vault.
    pub token: Zeroizing<String>,
    pub bind: String,
    /// Upper bound for data key unwraps per minute across all clients; 0 disables the limit.
    pub unwraps_per_minute: u64,
}

/// Reads `FM_MASTER_KEYS` (or `FM_MASTER_KEYS_FILE`), `FM_MASTER_KEY_ID`, `FM_VAULT_TOKEN` (or `FM_VAULT_TOKEN_FILE`),
/// `FM_VAULT_BIND` and `FM_VAULT_UNWRAPS_PER_MINUTE`.
pub fn from_env() -> Result<Config, String> {
    let keys_json = secret("FM_MASTER_KEYS")?.ok_or("FM_MASTER_KEYS must be set")?;
    let active = variable("FM_MASTER_KEY_ID").ok_or("FM_MASTER_KEY_ID must be set")?;
    let token = secret("FM_VAULT_TOKEN")?.ok_or("FM_VAULT_TOKEN must be set")?;
    if token.len() < 32 {
        return Err("FM_VAULT_TOKEN must be at least 32 characters".into());
    }
    let encoded: BTreeMap<String, String> = serde_json::from_str(&keys_json).map_err(|_| {
        "FM_MASTER_KEYS must be a JSON object of key id to base64url key".to_owned()
    })?;
    let mut keys = BTreeMap::new();
    for (id, value) in encoded {
        let value = Zeroizing::new(value);
        let key = decode_key(&format!("FM_MASTER_KEYS.{id}"), &value)?;
        keys.insert(id, key);
    }
    let unwraps_per_minute = match variable("FM_VAULT_UNWRAPS_PER_MINUTE") {
        Some(value) => value
            .parse()
            .map_err(|_| "FM_VAULT_UNWRAPS_PER_MINUTE must be a whole number")?,
        None => DEFAULT_UNWRAPS_PER_MINUTE,
    };
    Ok(Config {
        ring: KeyRing::new(keys, &active)?,
        token,
        bind: variable("FM_VAULT_BIND").unwrap_or_else(|| DEFAULT_BIND.to_owned()),
        unwraps_per_minute,
    })
}

fn variable(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

fn secret(name: &str) -> Result<Option<Zeroizing<String>>, String> {
    if let Some(file) = variable(&format!("{name}_FILE")) {
        let content = Zeroizing::new(
            fs::read_to_string(&file).map_err(|error| format!("{name}_FILE: {error}"))?,
        );
        return Ok(Some(Zeroizing::new(content.trim().to_owned())));
    }
    Ok(variable(name).map(Zeroizing::new))
}

fn decode_key(name: &str, value: &str) -> Result<SecretKey, String> {
    let bytes = Zeroizing::new(
        URL_SAFE_NO_PAD
            .decode(value.trim_end_matches('='))
            .map_err(|_| format!("{name} must be base64url"))?,
    );
    let array: [u8; KEY_BYTES] = bytes
        .as_slice()
        .try_into()
        .map_err(|_| format!("{name} must be {KEY_BYTES} random bytes in base64url"))?;
    Ok(Zeroizing::new(array))
}
