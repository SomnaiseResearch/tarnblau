//! Structured JSON log lines in the same shape as the TypeScript services.

use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value, json};

/// Writes one JSON line to stdout. Never pass key material or subjects in `fields`.
pub fn write(level: &str, message: &str, fields: Value) {
    let mut line = Map::new();
    line.insert("time".into(), json!(now_iso()));
    line.insert("level".into(), json!(level));
    line.insert("service".into(), json!("vault"));
    line.insert("message".into(), json!(message));
    if let Value::Object(extra) = fields {
        line.extend(extra);
    }
    println!("{}", Value::Object(line));
}

/// Current UTC time as an RFC 3339 timestamp with milliseconds, for example `2026-12-06T20:08:57.246Z`.
pub fn now_iso() -> String {
    let elapsed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format_iso(elapsed.as_secs(), elapsed.subsec_millis())
}

fn format_iso(seconds: u64, millis: u32) -> String {
    let days = i64::try_from(seconds / 86_400).unwrap_or(0);
    let rest = seconds % 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{millis:03}Z",
        rest / 3_600,
        rest % 3_600 / 60,
        rest % 60
    )
}

#[cfg(test)]
mod tests {
    use super::format_iso;

    #[test]
    fn formats_utc_timestamps() {
        assert_eq!(format_iso(0, 0), "1970-01-01T00:00:00.000Z");
        assert_eq!(format_iso(951_782_400, 5), "2000-02-29T00:00:00.005Z");
        assert_eq!(format_iso(1_796_587_696, 801), "2026-12-06T20:08:16.801Z");
    }
}
