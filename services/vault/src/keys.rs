//! Data key wrapping in the byte format of `packages/security/src/envelope.ts`.
//!
//! A wrapped data key is `[version = 1][key id length][key id, ASCII][nonce, 12 bytes][ciphertext, 32 bytes]
//! [tag, 16 bytes]`, sealed with AES-256-GCM under the key encryption key (KEK) that the key id names. The associated
//! data is `forget-me:dek:v1:<subject>`, so a wrapped key only unwraps for the subject it was created for.

use std::collections::BTreeMap;
use std::fmt;

use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use zeroize::Zeroizing;

pub const KEY_BYTES: usize = 32;
const NONCE_BYTES: usize = 12;
const TAG_BYTES: usize = 16;
const FORMAT_VERSION: u8 = 1;
// Part of the stored format, so it keeps the project's first name; it must match DEK_CONTEXT in
// packages/security/src/envelope.ts.
const DEK_CONTEXT: &str = "forget-me:dek:v1:";

/// A 256-bit key that is wiped from memory when it is dropped.
pub type SecretKey = Zeroizing<[u8; KEY_BYTES]>;

#[derive(Debug, PartialEq, Eq)]
pub enum KeyError {
    /// The bytes do not start with a supported format version, or the key id is malformed.
    UnsupportedFormat,
    /// The wrapped key names a key encryption key that is not configured.
    UnknownKey(String),
    /// The wrapped key has the wrong length for its key id.
    WrongLength,
    /// Authentication failed: another subject, another key or tampered bytes.
    DecryptionFailed,
}

impl fmt::Display for KeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedFormat => write!(f, "unsupported wrapped key format"),
            Self::UnknownKey(id) => write!(f, "key \"{id}\" is not configured"),
            Self::WrongLength => write!(f, "wrapped key has the wrong length"),
            Self::DecryptionFailed => write!(f, "decryption failed"),
        }
    }
}

impl std::error::Error for KeyError {}

/// Key ids follow the TypeScript key ring: 1 to 32 characters from `A-Z a-z 0-9 _ -`.
pub fn valid_key_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 32
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The key encryption keys of one deployment. New data keys are wrapped with the active one; the others stay
/// available to unwrap and re-wrap older data keys during a rotation.
pub struct KeyRing {
    active: String,
    keys: BTreeMap<String, SecretKey>,
}

impl KeyRing {
    pub fn new(keys: BTreeMap<String, SecretKey>, active: &str) -> Result<Self, String> {
        if let Some(bad) = keys.keys().find(|id| !valid_key_id(id)) {
            return Err(format!("invalid key id \"{bad}\""));
        }
        if !keys.contains_key(active) {
            return Err(format!("active key \"{active}\" is not configured"));
        }
        Ok(Self {
            active: active.to_owned(),
            keys,
        })
    }

    pub fn active_key_id(&self) -> &str {
        &self.active
    }

    pub fn key_ids(&self) -> Vec<String> {
        self.keys.keys().cloned().collect()
    }

    /// Creates a random data key for a subject and returns it with its wrapped form.
    pub fn create(&self, subject: &str) -> (SecretKey, Vec<u8>) {
        let mut key: SecretKey = Zeroizing::new([0u8; KEY_BYTES]);
        OsRng.fill_bytes(key.as_mut());
        let wrapped = self.wrap(subject, &key);
        (key, wrapped)
    }

    /// Wraps a data key with the active key encryption key.
    pub fn wrap(&self, subject: &str, key: &[u8; KEY_BYTES]) -> Vec<u8> {
        let kek = &self.keys[&self.active];
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(kek.as_ref()));
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let aad = format!("{DEK_CONTEXT}{subject}");
        let sealed = cipher
            .encrypt(
                &nonce,
                Payload {
                    msg: key,
                    aad: aad.as_bytes(),
                },
            )
            .expect("sealing 32 bytes with AES-256-GCM cannot fail");
        let id = self.active.as_bytes();
        let mut out = Vec::with_capacity(2 + id.len() + NONCE_BYTES + sealed.len());
        out.push(FORMAT_VERSION);
        out.push(u8::try_from(id.len()).expect("key ids are at most 32 bytes"));
        out.extend_from_slice(id);
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&sealed);
        out
    }

    /// Unwraps a stored data key. Fails unless the subject is the one the key was created for.
    pub fn unwrap(&self, subject: &str, wrapped: &[u8]) -> Result<SecretKey, KeyError> {
        let id = wrapped_key_id(wrapped)?;
        let kek = self
            .keys
            .get(id)
            .ok_or_else(|| KeyError::UnknownKey(id.to_owned()))?;
        let start = 2 + id.len();
        if wrapped.len() != start + NONCE_BYTES + KEY_BYTES + TAG_BYTES {
            return Err(KeyError::WrongLength);
        }
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(kek.as_ref()));
        let nonce = Nonce::from_slice(&wrapped[start..start + NONCE_BYTES]);
        let aad = format!("{DEK_CONTEXT}{subject}");
        let plain = Zeroizing::new(
            cipher
                .decrypt(
                    nonce,
                    Payload {
                        msg: &wrapped[start + NONCE_BYTES..],
                        aad: aad.as_bytes(),
                    },
                )
                .map_err(|_| KeyError::DecryptionFailed)?,
        );
        let mut key: SecretKey = Zeroizing::new([0u8; KEY_BYTES]);
        key.copy_from_slice(&plain);
        Ok(key)
    }

    /// Re-wraps a data key with the active key. Returns `None` when it already uses the active key, like the
    /// TypeScript key ring.
    pub fn rewrap(&self, subject: &str, wrapped: &[u8]) -> Result<Option<Vec<u8>>, KeyError> {
        if wrapped_key_id(wrapped)? == self.active {
            return Ok(None);
        }
        let key = self.unwrap(subject, wrapped)?;
        Ok(Some(self.wrap(subject, &key)))
    }
}

/// Key id that wrapped a stored data key.
pub fn wrapped_key_id(wrapped: &[u8]) -> Result<&str, KeyError> {
    if wrapped.len() < 2 || wrapped[0] != FORMAT_VERSION {
        return Err(KeyError::UnsupportedFormat);
    }
    let id = wrapped
        .get(2..2 + usize::from(wrapped[1]))
        .ok_or(KeyError::UnsupportedFormat)?;
    std::str::from_utf8(id)
        .ok()
        .filter(|id| valid_key_id(id))
        .ok_or(KeyError::UnsupportedFormat)
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;

    fn ring(ids: &[(&str, u8)], active: &str) -> KeyRing {
        let keys = ids
            .iter()
            .map(|(id, fill)| ((*id).to_owned(), Zeroizing::new([*fill; KEY_BYTES])))
            .collect();
        KeyRing::new(keys, active).unwrap()
    }

    #[test]
    fn wraps_and_unwraps_for_the_same_subject() {
        let ring = ring(&[("k1", 7)], "k1");
        let (key, wrapped) = ring.create("user-1");
        assert_eq!(wrapped.len(), 2 + 2 + NONCE_BYTES + KEY_BYTES + TAG_BYTES);
        assert_eq!(wrapped_key_id(&wrapped).unwrap(), "k1");
        assert_eq!(*ring.unwrap("user-1", &wrapped).unwrap(), *key);
    }

    #[test]
    fn refuses_another_subject_and_tampered_bytes() {
        let ring = ring(&[("k1", 7)], "k1");
        let (_, mut wrapped) = ring.create("user-1");
        assert_eq!(
            ring.unwrap("user-2", &wrapped).unwrap_err(),
            KeyError::DecryptionFailed
        );
        let last = wrapped.len() - 1;
        wrapped[last] ^= 1;
        assert_eq!(
            ring.unwrap("user-1", &wrapped).unwrap_err(),
            KeyError::DecryptionFailed
        );
    }

    #[test]
    fn rejects_unknown_keys_and_malformed_input() {
        let old = ring(&[("old", 1)], "old");
        let current = ring(&[("new", 2)], "new");
        let (_, wrapped) = old.create("user-1");
        assert_eq!(
            current.unwrap("user-1", &wrapped).unwrap_err(),
            KeyError::UnknownKey("old".into())
        );
        assert_eq!(
            current.unwrap("user-1", &[]).unwrap_err(),
            KeyError::UnsupportedFormat
        );
        assert_eq!(
            current.unwrap("user-1", &[2, 0]).unwrap_err(),
            KeyError::UnsupportedFormat
        );
        assert_eq!(
            current
                .unwrap("user-1", &[1, 3, b'n', b'e', b'w'])
                .unwrap_err(),
            KeyError::WrongLength
        );
        assert!(KeyRing::new(BTreeMap::new(), "missing").is_err());
    }

    #[test]
    fn rewraps_old_keys_with_the_active_key() {
        let before = ring(&[("old", 1)], "old");
        let after = ring(&[("old", 1), ("new", 2)], "new");
        let (key, wrapped) = before.create("user-1");
        let rewrapped = after
            .rewrap("user-1", &wrapped)
            .unwrap()
            .expect("rewrapped");
        assert_eq!(wrapped_key_id(&rewrapped).unwrap(), "new");
        assert_eq!(*after.unwrap("user-1", &rewrapped).unwrap(), *key);
        assert_eq!(after.rewrap("user-1", &rewrapped).unwrap(), None);
    }

    /// Wrapped keys written by the TypeScript key ring (packages/security) unwrap here, byte for byte.
    #[test]
    fn unwraps_keys_written_by_the_typescript_key_ring() {
        let vectors: serde_json::Value =
            serde_json::from_str(include_str!("../testdata/typescript-vectors.json")).unwrap();
        let decode =
            |value: &serde_json::Value| URL_SAFE_NO_PAD.decode(value.as_str().unwrap()).unwrap();
        let keys = vectors["keys"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(id, key)| {
                (
                    id.clone(),
                    Zeroizing::new(<[u8; KEY_BYTES]>::try_from(decode(key)).unwrap()),
                )
            })
            .collect();
        let ring = KeyRing::new(keys, vectors["activeKeyId"].as_str().unwrap()).unwrap();
        let cases = vectors["cases"].as_array().unwrap();
        assert!(!cases.is_empty());
        for case in cases {
            let subject = case["subject"].as_str().unwrap();
            let key = ring.unwrap(subject, &decode(&case["wrapped"])).unwrap();
            assert_eq!(key.to_vec(), decode(&case["key"]), "case {subject}");
        }
    }
}
