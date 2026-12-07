//! Vergissmich vault: the only process that holds the key encryption keys.
//!
//! Services ask the vault to create, unwrap and re-wrap per-subject data keys over HTTP on an internal network.
//! The vault has no database access and never sees personal data; the services never see a key encryption key.
//! See docs/security/encryption.md.

pub mod config;
pub mod http;
pub mod keys;
pub mod log;
