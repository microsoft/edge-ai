//! Avro to JSON transformation operator for Azure IoT Operations.
//!
//! Provides a stateless map operator that converts Apache Avro binary data to JSON.
//! Supports multiple Avro encoding formats:
//! - Detection of single-object encoding with embedded schema
//!   (schema lookup is not implemented; decoding is not supported)
//! - Schema-based decoding using a provided Avro schema
//! - Confluent Schema Registry wire format (magic byte 0x00 + 4-byte schema ID prefix)
//!
//! This operator is designed to be generic and reusable across different Avro schemas.

use apache_avro::{from_avro_datum, types::Value as AvroValue, Schema};
use azure_iot_operations_wasm_graph::logger::{self, Level};
use azure_iot_operations_wasm_graph::macros::map_operator;
use serde_json::{json, Value as JsonValue};
use std::sync::OnceLock;

static AVRO_SCHEMA: OnceLock<Option<Schema>> = OnceLock::new();

/// Wire format of incoming Avro messages.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WireFormat {
    /// Auto-detect: try raw Avro first, retry with Confluent prefix stripping on failure.
    Auto,
    /// Confluent Schema Registry: always strip 5-byte prefix before parsing.
    Confluent,
    /// Raw Avro binary: parse directly, no prefix handling.
    Raw,
}

static WIRE_FORMAT: OnceLock<WireFormat> = OnceLock::new();

/// Converts an Avro value to a JSON value recursively
fn avro_to_json(avro_value: &AvroValue) -> JsonValue {
    match avro_value {
        AvroValue::Null => JsonValue::Null,
        AvroValue::Boolean(b) => json!(b),
        AvroValue::Int(i) => json!(i),
        AvroValue::Long(l) => json!(l),
        AvroValue::Float(f) => json!(f),
        AvroValue::Double(d) => json!(d),
        AvroValue::Bytes(b) => {
            // Try to convert bytes to UTF-8 string, otherwise use base64
            match std::str::from_utf8(b) {
                Ok(s) => json!(s),
                Err(_) => {
                    // For binary data, encode as base64
                    let base64_encoded = base64_encode(b);
                    json!(base64_encoded)
                }
            }
        }
        AvroValue::String(s) => json!(s),
        AvroValue::Fixed(_, bytes) => {
            // Similar to Bytes - try UTF-8 first
            match std::str::from_utf8(bytes) {
                Ok(s) => json!(s),
                Err(_) => {
                    let base64_encoded = base64_encode(bytes);
                    json!(base64_encoded)
                }
            }
        }
        AvroValue::Enum(_, symbol) => json!(symbol),
        AvroValue::Union(_, boxed_value) => avro_to_json(boxed_value),
        AvroValue::Array(items) => {
            let json_items: Vec<JsonValue> = items.iter().map(avro_to_json).collect();
            json!(json_items)
        }
        AvroValue::Map(map) => {
            let json_map: serde_json::Map<String, JsonValue> = map
                .iter()
                .map(|(k, v)| (k.clone(), avro_to_json(v)))
                .collect();
            JsonValue::Object(json_map)
        }
        AvroValue::Record(fields) => {
            let json_map: serde_json::Map<String, JsonValue> = fields
                .iter()
                .map(|(k, v)| (k.clone(), avro_to_json(v)))
                .collect();
            JsonValue::Object(json_map)
        }
        AvroValue::Date(d) => json!(format_date(i64::from(*d))),
        AvroValue::Decimal(decimal) => {
            // Decimal wraps big-endian two's-complement bytes (unscaled integer)
            // Without schema-level scale info here, render as unscaled integer
            let bytes: Vec<u8> = decimal.clone().try_into().unwrap_or_default();
            if bytes.is_empty() {
                json!("0")
            } else {
                let mut value: i128 = if bytes[0] & 0x80 != 0 { -1 } else { 0 };
                for &b in &bytes {
                    value = (value << 8) | b as i128;
                }
                json!(value.to_string())
            }
        }
        AvroValue::TimeMillis(t) => json!(format_time_of_day(i64::from(*t), 1_000, 3)),
        AvroValue::TimeMicros(t) => json!(format_time_of_day(*t, 1_000_000, 6)),
        AvroValue::TimestampMillis(t) => json!(format_timestamp(*t, 1_000, 3, true)),
        AvroValue::TimestampMicros(t) => json!(format_timestamp(*t, 1_000_000, 6, true)),
        AvroValue::TimestampNanos(t) => json!(format_timestamp(*t, 1_000_000_000, 9, true)),
        AvroValue::LocalTimestampMillis(t) => json!(format_timestamp(*t, 1_000, 3, false)),
        AvroValue::LocalTimestampMicros(t) => json!(format_timestamp(*t, 1_000_000, 6, false)),
        AvroValue::LocalTimestampNanos(t) => json!(format_timestamp(*t, 1_000_000_000, 9, false)),
        AvroValue::Duration(d) => {
            json!({
                "months": u32::from(d.months()),
                "days": u32::from(d.days()),
                "millis": u32::from(d.millis())
            })
        }
        AvroValue::Uuid(u) => json!(u.to_string()),
        AvroValue::BigDecimal(bd) => {
            json!(format!("{}", bd))
        }
    }
}

/// Simple base64 encoding without external dependencies
fn base64_encode(bytes: &[u8]) -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::new();
    let mut i = 0;

    while i + 2 < bytes.len() {
        let b1 = bytes[i];
        let b2 = bytes[i + 1];
        let b3 = bytes[i + 2];

        result.push(CHARS[(b1 >> 2) as usize] as char);
        result.push(CHARS[(((b1 & 0x03) << 4) | (b2 >> 4)) as usize] as char);
        result.push(CHARS[(((b2 & 0x0f) << 2) | (b3 >> 6)) as usize] as char);
        result.push(CHARS[(b3 & 0x3f) as usize] as char);

        i += 3;
    }

    if i < bytes.len() {
        let b1 = bytes[i];
        result.push(CHARS[(b1 >> 2) as usize] as char);

        if i + 1 < bytes.len() {
            let b2 = bytes[i + 1];
            result.push(CHARS[(((b1 & 0x03) << 4) | (b2 >> 4)) as usize] as char);
            result.push(CHARS[((b2 & 0x0f) << 2) as usize] as char);
            result.push('=');
        } else {
            result.push(CHARS[((b1 & 0x03) << 4) as usize] as char);
            result.push('=');
            result.push('=');
        }
    }

    result
}

/// Converts a count of days since the Unix epoch (1970-01-01) to a `(year, month, day)`
/// civil date using Howard Hinnant's algorithm. Valid for the full proleptic Gregorian range.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// Builds a fractional-second suffix (e.g. `.123`) for the given sub-second value,
/// trimming trailing zeros. Returns an empty string when `frac` is zero.
fn fraction_suffix(frac: u64, digits: usize) -> String {
    if frac == 0 {
        return String::new();
    }
    let padded = format!("{frac:0digits$}");
    format!(".{}", padded.trim_end_matches('0'))
}

/// Formats a count of days since the Unix epoch as an ISO-8601 date (`YYYY-MM-DD`).
fn format_date(days: i64) -> String {
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Formats an Avro timestamp (count of `subsec_per_sec` units since the Unix epoch)
/// as an ISO-8601 / RFC 3339 string. When `utc` is true a trailing `Z` is appended,
/// matching the `timestamp-*` logical types; local timestamps omit the designator.
fn format_timestamp(value: i64, subsec_per_sec: i64, digits: usize, utc: bool) -> String {
    let seconds = value.div_euclid(subsec_per_sec);
    let frac = value.rem_euclid(subsec_per_sec) as u64;
    let days = seconds.div_euclid(86_400);
    let sod = seconds.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let hh = sod / 3_600;
    let mm = (sod % 3_600) / 60;
    let ss = sod % 60;
    format!(
        "{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}{frac}{zone}",
        frac = fraction_suffix(frac, digits),
        zone = if utc { "Z" } else { "" }
    )
}

/// Formats an Avro time-of-day (count of `subsec_per_sec` units since midnight)
/// as an ISO-8601 time string (`HH:MM:SS[.fff]`).
fn format_time_of_day(value: i64, subsec_per_sec: i64, digits: usize) -> String {
    let seconds = value.div_euclid(subsec_per_sec);
    let frac = value.rem_euclid(subsec_per_sec) as u64;
    let hh = seconds / 3_600;
    let mm = (seconds % 3_600) / 60;
    let ss = seconds % 60;
    format!(
        "{hh:02}:{mm:02}:{ss:02}{frac}",
        frac = fraction_suffix(frac, digits)
    )
}

/// Strips the Confluent Schema Registry wire format prefix if present.
/// Wire format: [0x00] [4-byte big-endian schema ID] [avro payload]
fn strip_confluent_header(data: &[u8]) -> Option<&[u8]> {
    if data.len() > 5 && data[0] == 0x00 {
        Some(&data[5..])
    } else {
        None
    }
}

/// Parses Avro data using the specified wire format and schema.
fn parse_with_schema_inner(
    data: &[u8],
    schema: &Schema,
    wire_format: WireFormat,
) -> Result<AvroValue, String> {
    match wire_format {
        WireFormat::Raw => {
            let mut cursor = data;
            from_avro_datum(schema, &mut cursor, None)
                .map_err(|e| format!("Failed to parse raw Avro with schema: {}", e))
        }
        WireFormat::Confluent => {
            let stripped = strip_confluent_header(data).ok_or_else(|| {
                format!(
                    "wireFormat is 'confluent' but payload does not have the expected \
                     5-byte prefix (0x00 + 4-byte schema ID). Payload size: {} bytes.",
                    data.len()
                )
            })?;
            let mut cursor = stripped;
            from_avro_datum(schema, &mut cursor, None)
                .map_err(|e| format!("Failed to parse Confluent-prefixed Avro with schema: {}", e))
        }
        WireFormat::Auto => {
            let mut cursor = data;
            match from_avro_datum(schema, &mut cursor, None) {
                Ok(value) => Ok(value),
                Err(first_err) => {
                    if let Some(stripped) = strip_confluent_header(data) {
                        let mut cursor2 = stripped;
                        from_avro_datum(schema, &mut cursor2, None).map_err(|e| {
                            format!(
                                "Failed to parse Avro with schema (also tried stripping \
                                 Confluent wire format prefix): {}",
                                e
                            )
                        })
                    } else {
                        Err(format!("Failed to parse Avro with schema: {}", first_err))
                    }
                }
            }
        }
    }
}

/// Attempts to parse Avro data with the provided schema.
/// Dispatches to the appropriate parsing strategy based on the configured wire format.
fn parse_with_schema(data: &[u8], schema: &Schema) -> Result<AvroValue, String> {
    let wire_format = WIRE_FORMAT.get().copied().unwrap_or(WireFormat::Auto);
    parse_with_schema_inner(data, schema, wire_format)
}

/// Attempts to detect and parse single-object encoded Avro
/// Single-object encoding: [C3 01] [8-byte schema fingerprint] [avro data]
fn try_parse_single_object(data: &[u8]) -> Option<Result<AvroValue, String>> {
    // Single-object encoded Avro starts with marker bytes [C3 01]
    if data.len() < 10 || data[0] != 0xC3 || data[1] != 0x01 {
        return None;
    }

    // Extract schema fingerprint (8 bytes after marker)
    let _fingerprint = &data[2..10];
    let _avro_data = &data[10..];

    logger::log(
        Level::Warn,
        "avro-to-json",
        "Detected single-object encoding but schema lookup is not implemented. \
         Consider providing schema via configuration.",
    );

    // Without a schema registry, we can't decode single-object encoding
    Some(Err(
        "Single-object encoding detected but schema resolution is not available. \
         Please provide schema via configuration or use a different encoding format."
            .to_string(),
    ))
}

/// Attempts to parse Object Container File format
/// OCF format includes schema in the file header
fn try_parse_container_file(data: &[u8]) -> Option<Result<AvroValue, String>> {
    // Object Container Files start with magic bytes: 'O', 'b', 'j', 0x01
    if data.len() < 4 || &data[0..4] != b"Obj\x01" {
        return None;
    }

    // Use apache-avro's built-in reader for container files
    use apache_avro::Reader;

    Some(
        Reader::new(data)
            .map_err(|e| format!("Failed to parse Avro container file: {}", e))
            .and_then(|mut reader| {
                // Read first record from container
                reader
                    .next()
                    .ok_or_else(|| "No records in Avro container file".to_string())?
                    .map_err(|e| format!("Failed to read record: {}", e))
            }),
    )
}

/// Unwraps a JSON-string-encoded schema value if needed.
///
/// The AIO runtime may deliver configuration values as JSON strings. When a user
/// sets `avroSchema` to a JSON object, the runtime can wrap it in an extra string
/// literal. This function detects that case and returns the inner string.
fn unwrap_schema_value(raw: &str) -> std::borrow::Cow<'_, str> {
    match serde_json::from_str::<serde_json::Value>(raw) {
        Ok(serde_json::Value::String(inner)) => std::borrow::Cow::Owned(inner),
        _ => std::borrow::Cow::Borrowed(raw),
    }
}

/// Resolves a wire format configuration value to a `WireFormat` variant.
///
/// Applies trimming and case-insensitive matching. Unknown values default to `Auto`.
/// Returns `(WireFormat, Option<String>)` where the second element is the unknown
/// value if defaulting occurred, enabling the caller to log a warning.
fn resolve_wire_format(value: Option<&str>) -> (WireFormat, Option<String>) {
    match value {
        Some(v) => match v.trim().to_lowercase().as_str() {
            "confluent" => (WireFormat::Confluent, None),
            "raw" => (WireFormat::Raw, None),
            "auto" => (WireFormat::Auto, None),
            _ => (WireFormat::Auto, Some(v.to_string())),
        },
        None => (WireFormat::Auto, None),
    }
}

/// Initialize the operator with optional schema configuration
fn avro_init(configuration: ModuleConfiguration) -> bool {
    logger::log(
        Level::Info,
        "avro-to-json",
        "Initializing Avro to JSON transformation operator",
    );

    // Log all received configuration properties at Info level (AIO convention)
    for (key, _) in &configuration.properties {
        logger::log(
            Level::Info,
            "avro-to-json",
            &format!("Configuration property received: {}", key),
        );
    }

    let wire_format_value = configuration
        .properties
        .iter()
        .find(|(k, _)| k == "wireFormat")
        .map(|(_, v)| v.as_str());

    let (wire_format, unknown) = resolve_wire_format(wire_format_value);

    if let Some(unknown_value) = &unknown {
        logger::log(
            Level::Warn,
            "avro-to-json",
            &format!(
                "Unknown wireFormat '{}', defaulting to 'auto'. \
                 Supported values: auto, confluent, raw.",
                unknown_value
            ),
        );
    }

    logger::log(
        Level::Info,
        "avro-to-json",
        &format!("Wire format: {:?}", wire_format),
    );

    let _ = WIRE_FORMAT.set(wire_format);

    let schema_result = configuration
        .properties
        .iter()
        .find(|(k, _)| k == "avroSchema")
        .map(|(_, v)| {
            let schema_str = unwrap_schema_value(v);
            Schema::parse_str(&schema_str).map_err(|e| {
                logger::log(
                    Level::Error,
                    "avro-to-json",
                    &format!(
                        "Failed to parse provided Avro schema: {}. \
                         Ensure avroSchema is valid Avro schema JSON. \
                         Example: {{\"type\":\"record\",\"name\":\"Example\",\"fields\":[...]}}. \
                         See: https://avro.apache.org/docs/current/spec.html#schemas",
                        e
                    ),
                );
                e
            })
        });

    match schema_result {
        Some(Ok(schema)) => {
            logger::log(
                Level::Info,
                "avro-to-json",
                &format!("Loaded Avro schema: {}", schema.canonical_form()),
            );
            let _ = AVRO_SCHEMA.set(Some(schema));
        }
        Some(Err(_)) => {
            logger::log(
                Level::Error,
                "avro-to-json",
                "Cannot start: avroSchema configuration is invalid. \
                 Fix the schema or remove it to use auto-detection.",
            );
            return false;
        }
        None => {
            logger::log(
                Level::Info,
                "avro-to-json",
                "No schema provided - will attempt auto-detection from message format",
            );
            let _ = AVRO_SCHEMA.set(None);
        }
    }

    true
}

/// Map operator that converts Avro binary data to JSON
#[map_operator(init = "avro_init")]
fn transform(input: DataModel) -> Result<DataModel, Error> {
    let DataModel::Message(mut result) = input else {
        return Err(Error {
            message: "Unexpected input type".to_string(),
        });
    };

    let payload = match &result.payload {
        BufferOrBytes::Buffer(buffer) => buffer.read(),
        BufferOrBytes::Bytes(bytes) => bytes.clone(),
    };

    if payload.is_empty() {
        logger::log(
            Level::Warn,
            "avro-to-json",
            "Received empty payload - passing through",
        );
        return Ok(DataModel::Message(result));
    }

    // Try different parsing strategies in order of preference:
    // 1. If schema is configured, use it
    // 2. Try Object Container File format (has embedded schema)
    // 3. Try single-object encoding (requires schema registry - will log warning)
    // 4. If all strategies fail, return an error and log a warning

    let avro_value = if let Some(schema) = AVRO_SCHEMA.get().and_then(|s| s.as_ref()) {
        // Use configured schema (handles raw Avro and Confluent wire format)
        match parse_with_schema(&payload, schema) {
            Ok(value) => {
                logger::log(
                    Level::Debug,
                    "avro-to-json",
                    "Successfully parsed Avro using configured schema",
                );
                Some(Ok(value))
            }
            Err(e) => {
                logger::log(
                    Level::Error,
                    "avro-to-json",
                    &format!("Failed to parse with configured schema: {}", e),
                );
                Some(Err(e))
            }
        }
    } else if let Some(result) = try_parse_container_file(&payload) {
        logger::log(
            Level::Debug,
            "avro-to-json",
            "Detected Object Container File format",
        );
        Some(result)
    } else if let Some(result) = try_parse_single_object(&payload) {
        Some(result)
    } else {
        // Could not determine format
        logger::log(
            Level::Error,
            "avro-to-json",
            "Could not detect Avro format. Supported formats: \
             (1) Object Container File (starts with magic bytes 'Obj\\x01'), \
             (2) Schema-based encoding (provide 'avroSchema' configuration). \
             Verify your Kafka producer is sending valid Avro data. \
             See: https://avro.apache.org/docs/current/spec.html",
        );
        None
    };

    match avro_value {
        Some(Ok(avro_value)) => {
            // Convert Avro to JSON
            let json_value = avro_to_json(&avro_value);

            // Serialize to JSON bytes
            match serde_json::to_vec(&json_value) {
                Ok(json_bytes) => {
                    logger::log(
                        Level::Debug,
                        "avro-to-json",
                        &format!("Successfully converted Avro to JSON ({} bytes)", json_bytes.len()),
                    );

                    result.payload = BufferOrBytes::Bytes(json_bytes);
                    Ok(DataModel::Message(result))
                }
                Err(e) => {
                    logger::log(
                        Level::Error,
                        "avro-to-json",
                        &format!("Failed to serialize JSON: {}", e),
                    );
                    Err(Error {
                        message: format!("JSON serialization error: {}", e),
                    })
                }
            }
        }
        Some(Err(e)) => {
            // Parsing failed
            Err(Error {
                message: format!("Avro parsing error: {}", e),
            })
        }
        None => {
            // Could not detect format - return error
            Err(Error {
                message: format!(
                    "Could not detect Avro format (payload size: {} bytes). \
                     Supported formats: (1) Object Container File (starts with magic bytes 'Obj\\x01'), \
                     (2) Schema-based encoding (provide 'avroSchema' configuration). \
                     Verify your Kafka producer is sending valid Avro data. \
                     First 10 bytes (hex): {:02X?}",
                    payload.len(),
                    &payload.iter().take(10).copied().collect::<Vec<u8>>()
                ),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use apache_avro::types::Value as AvroValue;

    // --- base64_encode tests ---

    #[test]
    fn base64_empty_input() {
        assert_eq!(base64_encode(b""), "");
    }

    #[test]
    fn base64_rfc4648_vectors() {
        // RFC 4648 Section 10 test vectors
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn base64_binary_data() {
        assert_eq!(base64_encode(&[0x00, 0xFF, 0x80]), "AP+A");
    }

    // --- avro_to_json core variant tests ---

    #[test]
    fn avro_null_to_json() {
        assert_eq!(avro_to_json(&AvroValue::Null), serde_json::Value::Null);
    }

    #[test]
    fn avro_primitives_to_json() {
        assert_eq!(avro_to_json(&AvroValue::Boolean(true)), json!(true));
        assert_eq!(avro_to_json(&AvroValue::Int(42)), json!(42));
        assert_eq!(avro_to_json(&AvroValue::Long(123456789)), json!(123456789));
        assert_eq!(avro_to_json(&AvroValue::Float(3.14)), json!(3.14_f32));
        assert_eq!(avro_to_json(&AvroValue::Double(2.718)), json!(2.718));
    }

    #[test]
    fn avro_string_to_json() {
        assert_eq!(
            avro_to_json(&AvroValue::String("hello".to_string())),
            json!("hello")
        );
    }

    #[test]
    fn avro_bytes_utf8_to_json() {
        assert_eq!(
            avro_to_json(&AvroValue::Bytes(b"text".to_vec())),
            json!("text")
        );
    }

    #[test]
    fn avro_bytes_binary_to_json() {
        // Non-UTF8 bytes should base64 encode
        let binary = vec![0x00, 0xFF, 0x80];
        let result = avro_to_json(&AvroValue::Bytes(binary));
        assert_eq!(result, json!("AP+A"));
    }

    #[test]
    fn avro_record_to_json() {
        let record = AvroValue::Record(vec![
            ("name".to_string(), AvroValue::String("test".to_string())),
            ("count".to_string(), AvroValue::Int(42)),
        ]);
        let json = avro_to_json(&record);
        assert_eq!(json["name"], "test");
        assert_eq!(json["count"], 42);
    }

    #[test]
    fn avro_array_to_json() {
        let arr = AvroValue::Array(vec![AvroValue::Int(1), AvroValue::Int(2), AvroValue::Int(3)]);
        assert_eq!(avro_to_json(&arr), json!([1, 2, 3]));
    }

    #[test]
    fn avro_map_to_json() {
        let mut map = std::collections::HashMap::new();
        map.insert("key".to_string(), AvroValue::String("value".to_string()));
        let result = avro_to_json(&AvroValue::Map(map));
        assert_eq!(result["key"], "value");
    }

    #[test]
    fn avro_union_null_to_json() {
        let union_val = AvroValue::Union(0, Box::new(AvroValue::Null));
        assert_eq!(avro_to_json(&union_val), serde_json::Value::Null);
    }

    #[test]
    fn avro_union_string_to_json() {
        let union_val = AvroValue::Union(1, Box::new(AvroValue::String("data".to_string())));
        assert_eq!(avro_to_json(&union_val), json!("data"));
    }

    #[test]
    fn avro_enum_to_json() {
        let enum_val = AvroValue::Enum(0, "ACTIVE".to_string());
        assert_eq!(avro_to_json(&enum_val), json!("ACTIVE"));
    }

    #[test]
    fn avro_uuid_to_json() {
        let uuid = uuid::Uuid::parse_str("550e8400-e29b-41d4-a716-446655440000").unwrap();
        assert_eq!(
            avro_to_json(&AvroValue::Uuid(uuid)),
            json!("550e8400-e29b-41d4-a716-446655440000")
        );
    }

    #[test]
    fn avro_timestamp_types_to_json() {
        // Logical date/time types render as ISO-8601 strings (matching the Kafka UI view).
        assert_eq!(avro_to_json(&AvroValue::Date(19000)), json!("2022-01-08"));
        assert_eq!(avro_to_json(&AvroValue::TimeMillis(43200000)), json!("12:00:00"));
        assert_eq!(avro_to_json(&AvroValue::TimeMicros(43200000000)), json!("12:00:00"));
        assert_eq!(
            avro_to_json(&AvroValue::TimestampMillis(1700000000000)),
            json!("2023-11-14T22:13:20Z")
        );
        assert_eq!(
            avro_to_json(&AvroValue::TimestampMicros(1700000000000000)),
            json!("2023-11-14T22:13:20Z")
        );
    }

    #[test]
    fn avro_plain_long_stays_epoch() {
        // A non-logical long (raw epoch number) must remain a number, not an ISO string.
        assert_eq!(avro_to_json(&AvroValue::Long(1700000000000)), json!(1700000000000_i64));
        assert_eq!(avro_to_json(&AvroValue::Int(19000)), json!(19000));
    }

    #[test]
    fn avro_timestamp_millis_with_fraction() {
        // 1700000000123 ms -> sub-second .123 preserved.
        assert_eq!(
            avro_to_json(&AvroValue::TimestampMillis(1700000000123)),
            json!("2023-11-14T22:13:20.123Z")
        );
    }

    #[test]
    fn avro_timestamp_micros_with_fraction_trims_trailing_zeros() {
        // 500_000 micros -> .5 (trailing zeros trimmed).
        assert_eq!(
            avro_to_json(&AvroValue::TimestampMicros(1700000000500000)),
            json!("2023-11-14T22:13:20.5Z")
        );
    }

    #[test]
    fn avro_timestamp_nanos_to_json() {
        assert_eq!(
            avro_to_json(&AvroValue::TimestampNanos(1700000000000000007)),
            json!("2023-11-14T22:13:20.000000007Z")
        );
    }

    #[test]
    fn avro_local_timestamp_has_no_zone_designator() {
        assert_eq!(
            avro_to_json(&AvroValue::LocalTimestampMillis(1700000000000)),
            json!("2023-11-14T22:13:20")
        );
        assert_eq!(
            avro_to_json(&AvroValue::LocalTimestampMicros(1700000000000000)),
            json!("2023-11-14T22:13:20")
        );
        assert_eq!(
            avro_to_json(&AvroValue::LocalTimestampNanos(1700000000000000000)),
            json!("2023-11-14T22:13:20")
        );
    }

    #[test]
    fn avro_timestamp_epoch_zero() {
        assert_eq!(
            avro_to_json(&AvroValue::TimestampMillis(0)),
            json!("1970-01-01T00:00:00Z")
        );
        assert_eq!(avro_to_json(&AvroValue::Date(0)), json!("1970-01-01"));
    }

    #[test]
    fn avro_timestamp_before_epoch() {
        // -1 ms before epoch -> 1969-12-31T23:59:59.999Z.
        assert_eq!(
            avro_to_json(&AvroValue::TimestampMillis(-1)),
            json!("1969-12-31T23:59:59.999Z")
        );
        assert_eq!(avro_to_json(&AvroValue::Date(-1)), json!("1969-12-31"));
    }

    #[test]
    fn avro_time_of_day_with_fraction() {
        // 1 hour, 2 minutes, 3 seconds, 45 ms.
        let millis = (3600 + 120 + 3) * 1000 + 45;
        assert_eq!(avro_to_json(&AvroValue::TimeMillis(millis)), json!("01:02:03.045"));
    }

    #[test]
    fn avro_nullable_timestamp_union_to_json() {
        // Mirrors the customer schema: ["null", {"type":"long","logicalType":"timestamp-millis"}].
        let present = AvroValue::Union(1, Box::new(AvroValue::TimestampMillis(1700000000000)));
        assert_eq!(avro_to_json(&present), json!("2023-11-14T22:13:20Z"));

        let absent = AvroValue::Union(0, Box::new(AvroValue::Null));
        assert_eq!(avro_to_json(&absent), serde_json::Value::Null);
    }

    #[test]
    fn avro_record_with_nullable_timestamp_field() {
        // Mirrors the PalletResults entry with a nullable DateValue timestamp-millis field.
        let record = AvroValue::Record(vec![
            ("IdParamResultat".to_string(), AvroValue::String("3450".to_string())),
            (
                "DateValue".to_string(),
                AvroValue::Union(1, Box::new(AvroValue::TimestampMillis(1700000000000))),
            ),
        ]);
        let json = avro_to_json(&record);
        assert_eq!(json["IdParamResultat"], "3450");
        assert_eq!(json["DateValue"], "2023-11-14T22:13:20Z");
    }

    // --- format helper tests ---

    #[test]
    fn civil_from_days_known_dates() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(31), (1970, 2, 1));
        assert_eq!(civil_from_days(-1), (1969, 12, 31));
        // 2020-02-29 (leap day) is 18321 days after epoch.
        assert_eq!(civil_from_days(18321), (2020, 2, 29));
    }

    #[test]
    fn fraction_suffix_zero_is_empty() {
        assert_eq!(fraction_suffix(0, 3), "");
    }

    #[test]
    fn fraction_suffix_pads_and_trims() {
        assert_eq!(fraction_suffix(5, 3), ".005");
        assert_eq!(fraction_suffix(120, 3), ".12");
        assert_eq!(fraction_suffix(123456, 6), ".123456");
    }


    // --- Regression tests for R01 (Decimal) and R02 (Duration) ---

    #[test]
    fn avro_decimal_to_json_positive() {
        // Decimal(42) = big-endian bytes [0x2A]
        let decimal = apache_avro::Decimal::from(vec![0x2A]);
        assert_eq!(avro_to_json(&AvroValue::Decimal(decimal)), json!("42"));
    }

    #[test]
    fn avro_decimal_to_json_negative() {
        // Decimal(-1) = big-endian two's complement [0xFF]
        let decimal = apache_avro::Decimal::from(vec![0xFF]);
        assert_eq!(avro_to_json(&AvroValue::Decimal(decimal)), json!("-1"));
    }

    #[test]
    fn avro_decimal_to_json_zero() {
        let decimal = apache_avro::Decimal::from(vec![0x00]);
        assert_eq!(avro_to_json(&AvroValue::Decimal(decimal)), json!("0"));
    }

    #[test]
    fn avro_decimal_empty_bytes() {
        let decimal = apache_avro::Decimal::from(Vec::<u8>::new());
        assert_eq!(avro_to_json(&AvroValue::Decimal(decimal)), json!("0"));
    }

    #[test]
    fn avro_decimal_exceeds_json_safe_integer() {
        // 2^53 + 1 = 9007199254740993, exceeds JSON safe integer range
        // Big-endian bytes: 0x00, 0x20, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01
        let decimal = apache_avro::Decimal::from(vec![0x00, 0x20, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01]);
        assert_eq!(
            avro_to_json(&AvroValue::Decimal(decimal)),
            json!("9007199254740993")
        );
    }

    #[test]
    fn avro_decimal_max_i128() {
        // i128::MAX = 170141183460469231731687303715884105727
        // 16 bytes: 0x7F followed by fifteen 0xFF bytes
        let decimal = apache_avro::Decimal::from(vec![
            0x7F, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
            0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        ]);
        assert_eq!(
            avro_to_json(&AvroValue::Decimal(decimal)),
            json!("170141183460469231731687303715884105727")
        );
    }

    #[test]
    fn avro_decimal_min_i128() {
        // i128::MIN = -170141183460469231731687303715884105728
        // 16 bytes: 0x80 followed by fifteen 0x00 bytes
        let decimal = apache_avro::Decimal::from(vec![
            0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        ]);
        assert_eq!(
            avro_to_json(&AvroValue::Decimal(decimal)),
            json!("-170141183460469231731687303715884105728")
        );
    }

    #[test]
    fn avro_duration_to_json() {
        let duration = apache_avro::Duration::new(
            apache_avro::Months::new(12),
            apache_avro::Days::new(30),
            apache_avro::Millis::new(5000),
        );
        let result = avro_to_json(&AvroValue::Duration(duration));
        assert_eq!(result["months"], 12);
        assert_eq!(result["days"], 30);
        assert_eq!(result["millis"], 5000);
    }

    #[test]
    fn avro_duration_zero_values() {
        let duration = apache_avro::Duration::new(
            apache_avro::Months::new(0),
            apache_avro::Days::new(0),
            apache_avro::Millis::new(0),
        );
        let result = avro_to_json(&AvroValue::Duration(duration));
        assert_eq!(result, json!({"months": 0, "days": 0, "millis": 0}));
    }

    #[test]
    fn avro_bigdecimal_to_json() {
        use apache_avro::BigDecimal;
        use std::str::FromStr;

        let bd = BigDecimal::from_str("123.456").unwrap();
        let result = avro_to_json(&AvroValue::BigDecimal(bd));
        assert_eq!(result, json!("123.456"));
    }

    #[test]
    fn avro_bigdecimal_large_value() {
        use apache_avro::BigDecimal;
        use std::str::FromStr;

        let bd = BigDecimal::from_str("999999999999999999.123456789").unwrap();
        let result = avro_to_json(&AvroValue::BigDecimal(bd));
        assert_eq!(result, json!("999999999999999999.123456789"));
    }

    #[test]
    fn avro_bigdecimal_negative() {
        use apache_avro::BigDecimal;
        use std::str::FromStr;

        let bd = BigDecimal::from_str("-42.5").unwrap();
        let result = avro_to_json(&AvroValue::BigDecimal(bd));
        assert_eq!(result, json!("-42.5"));
    }

    // --- unwrap_schema_value tests ---

    #[test]
    fn unwrap_schema_value_raw_json_object() {
        let raw = r#"{"type":"record","name":"Example","fields":[{"name":"id","type":"string"}]}"#;
        let result = unwrap_schema_value(raw);
        assert_eq!(result, raw);
    }

    #[test]
    fn unwrap_schema_value_json_string_encoded() {
        let inner = r#"{"type":"record","name":"Example","fields":[{"name":"id","type":"string"}]}"#;
        let encoded = serde_json::to_string(inner).unwrap();
        let result = unwrap_schema_value(&encoded);
        assert_eq!(result, inner);
    }

    #[test]
    fn unwrap_schema_value_primitive_schema() {
        let raw = r#""string""#;
        let result = unwrap_schema_value(raw);
        assert_eq!(result, "string");
    }

    #[test]
    fn unwrap_schema_value_non_json() {
        let raw = "not valid json at all";
        let result = unwrap_schema_value(raw);
        assert_eq!(result, raw);
    }

    // --- Schema parsing with unwrap_schema_value ---

    #[test]
    fn schema_parse_raw_json_object() {
        let raw = r#"{"type":"record","name":"TestRecord","namespace":"com.test","fields":[{"name":"value","type":"string"}]}"#;
        let schema_str = unwrap_schema_value(raw);
        let schema = Schema::parse_str(&schema_str);
        assert!(schema.is_ok(), "Raw JSON object schema should parse: {:?}", schema.err());
    }

    #[test]
    fn schema_parse_json_string_encoded() {
        let inner = r#"{"type":"record","name":"TestRecord","namespace":"com.test","fields":[{"name":"value","type":"string"}]}"#;
        let encoded = serde_json::to_string(inner).unwrap();
        let schema_str = unwrap_schema_value(&encoded);
        let schema = Schema::parse_str(&schema_str);
        assert!(schema.is_ok(), "JSON-string-encoded schema should parse after unwrap: {:?}", schema.err());
    }

    #[test]
    fn schema_parse_nested_record_raw() {
        let raw = r#"{"type":"record","name":"Outer","namespace":"com.test","fields":[{"name":"Header","type":{"type":"record","name":"Header","namespace":"com.test.inner","fields":[{"name":"Source","type":"string"},{"name":"Timestamp","type":"long"}]}},{"name":"Payload","type":"string"}]}"#;
        let schema_str = unwrap_schema_value(raw);
        let schema = Schema::parse_str(&schema_str);
        assert!(schema.is_ok(), "Nested record raw schema should parse: {:?}", schema.err());
    }

    #[test]
    fn schema_parse_nested_record_json_string_encoded() {
        let inner = r#"{"type":"record","name":"Outer","namespace":"com.test","fields":[{"name":"Header","type":{"type":"record","name":"Header","namespace":"com.test.inner","fields":[{"name":"Source","type":"string"},{"name":"Timestamp","type":"long"}]}},{"name":"Payload","type":"string"}]}"#;
        let encoded = serde_json::to_string(inner).unwrap();

        // Without unwrap, this would fail with InvalidSchemaName
        let schema_str = unwrap_schema_value(&encoded);
        let schema = Schema::parse_str(&schema_str);
        assert!(schema.is_ok(), "Nested record JSON-string-encoded schema should parse after unwrap: {:?}", schema.err());
    }

    #[test]
    fn schema_parse_json_string_encoded_fails_without_unwrap() {
        let inner = r#"{"type":"record","name":"TestRecord","namespace":"com.test","fields":[{"name":"value","type":"string"}]}"#;
        let encoded = serde_json::to_string(inner).unwrap();

        // Parsing the encoded string directly should fail (the original bug)
        let result = Schema::parse_str(&encoded);
        assert!(result.is_err(), "Parsing JSON-string-encoded schema without unwrap should fail");
    }

    // --- Confluent wire format tests ---

    #[test]
    fn strip_confluent_header_present() {
        // Magic byte 0x00 + 4-byte schema ID + some payload
        let data = [0x00, 0x00, 0x00, 0x00, 0x01, 0xAA, 0xBB];
        let stripped = strip_confluent_header(&data);
        assert_eq!(stripped, Some(&[0xAA, 0xBB][..]));
    }

    #[test]
    fn strip_confluent_header_not_present() {
        let data = [0x01, 0x00, 0x00, 0x00, 0x01, 0xAA];
        assert!(strip_confluent_header(&data).is_none());
    }

    #[test]
    fn strip_confluent_header_too_short() {
        let data = [0x00, 0x01, 0x02];
        assert!(strip_confluent_header(&data).is_none());
    }

    #[test]
    fn parse_with_schema_confluent_prefix() {
        // Schema with 5 string fields: the Confluent prefix [0x00 x4, 0x07] causes
        // the 5th field to read 0x07 as a zigzag varint (-4), producing a negative
        // string length that triggers the retry path
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"},{"name":"b","type":"string"},
            {"name":"c","type":"string"},{"name":"d","type":"string"},
            {"name":"e","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();

        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".to_string()));
        record.put("b", AvroValue::String("v2".to_string()));
        record.put("c", AvroValue::String("v3".to_string()));
        record.put("d", AvroValue::String("v4".to_string()));
        record.put("e", AvroValue::String("v5".to_string()));
        let raw_avro = apache_avro::to_avro_datum(&schema, record).unwrap();

        // Prepend Confluent wire format header (magic 0x00 + 4-byte schema ID)
        let mut confluent_data = vec![0x00, 0x00, 0x00, 0x00, 0x07];
        confluent_data.extend_from_slice(&raw_avro);

        // parse_with_schema should succeed by stripping the prefix on retry
        let result = parse_with_schema(&confluent_data, &schema);
        assert!(result.is_ok(), "parse_with_schema should handle Confluent prefix: {:?}", result.err());

        let json = avro_to_json(&result.unwrap());
        assert_eq!(json["a"], "v1");
        assert_eq!(json["e"], "v5");
    }

    // --- wireFormat tests ---

    #[test]
    fn parse_inner_raw_mode_succeeds_on_raw_data() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"},{"name":"b","type":"string"},
            {"name":"c","type":"string"},{"name":"d","type":"string"},
            {"name":"e","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".into()));
        record.put("b", AvroValue::String("v2".into()));
        record.put("c", AvroValue::String("v3".into()));
        record.put("d", AvroValue::String("v4".into()));
        record.put("e", AvroValue::String("v5".into()));
        let raw = apache_avro::to_avro_datum(&schema, record).unwrap();
        let result = parse_with_schema_inner(&raw, &schema, WireFormat::Raw);
        assert!(result.is_ok());
        let json = avro_to_json(&result.unwrap());
        assert_eq!(json["a"], "v1");
    }

    #[test]
    fn parse_inner_raw_mode_fails_on_confluent_data() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"},{"name":"b","type":"string"},
            {"name":"c","type":"string"},{"name":"d","type":"string"},
            {"name":"e","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".into()));
        record.put("b", AvroValue::String("v2".into()));
        record.put("c", AvroValue::String("v3".into()));
        record.put("d", AvroValue::String("v4".into()));
        record.put("e", AvroValue::String("v5".into()));
        let raw = apache_avro::to_avro_datum(&schema, record).unwrap();
        let mut confluent = vec![0x00, 0x00, 0x00, 0x00, 0x07];
        confluent.extend_from_slice(&raw);
        let result = parse_with_schema_inner(&confluent, &schema, WireFormat::Raw);
        assert!(result.is_err());
    }

    #[test]
    fn parse_inner_confluent_mode_succeeds_on_confluent_data() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".into()));
        let raw = apache_avro::to_avro_datum(&schema, record).unwrap();
        let mut confluent = vec![0x00, 0x00, 0x00, 0x00, 0x07];
        confluent.extend_from_slice(&raw);
        let result = parse_with_schema_inner(&confluent, &schema, WireFormat::Confluent);
        assert!(result.is_ok());
        let json = avro_to_json(&result.unwrap());
        assert_eq!(json["a"], "v1");
    }

    #[test]
    fn parse_inner_confluent_mode_fails_on_raw_data_no_prefix() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".into()));
        let raw = apache_avro::to_avro_datum(&schema, record).unwrap();
        if raw.first() != Some(&0x00) || raw.len() <= 5 {
            let result = parse_with_schema_inner(&raw, &schema, WireFormat::Confluent);
            assert!(result.is_err());
            assert!(result.unwrap_err().contains("does not have the expected"));
        }
    }

    #[test]
    fn parse_inner_auto_mode_succeeds_on_raw_data() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".into()));
        let raw = apache_avro::to_avro_datum(&schema, record).unwrap();
        let result = parse_with_schema_inner(&raw, &schema, WireFormat::Auto);
        assert!(result.is_ok());
    }

    #[test]
    fn parse_inner_auto_mode_succeeds_on_confluent_data() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let mut record = apache_avro::types::Record::new(&schema).unwrap();
        record.put("a", AvroValue::String("v1".into()));
        let raw = apache_avro::to_avro_datum(&schema, record).unwrap();
        let mut confluent = vec![0x00, 0x00, 0x00, 0x00, 0x07];
        confluent.extend_from_slice(&raw);
        let result = parse_with_schema_inner(&confluent, &schema, WireFormat::Auto);
        assert!(result.is_ok());
    }

    #[test]
    fn parse_inner_confluent_mode_short_payload_fails() {
        let schema_json = r#"{"type":"record","name":"Msg","fields":[
            {"name":"a","type":"string"}
        ]}"#;
        let schema = Schema::parse_str(schema_json).unwrap();
        let short = vec![0x00, 0x01, 0x02];
        let result = parse_with_schema_inner(&short, &schema, WireFormat::Confluent);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("does not have the expected"));
    }

    // --- resolve_wire_format tests ---

    #[test]
    fn resolve_wire_format_lowercase_confluent() {
        assert_eq!(resolve_wire_format(Some("confluent")), (WireFormat::Confluent, None));
    }

    #[test]
    fn resolve_wire_format_uppercase_confluent() {
        assert_eq!(resolve_wire_format(Some("CONFLUENT")), (WireFormat::Confluent, None));
    }

    #[test]
    fn resolve_wire_format_mixed_case_confluent() {
        assert_eq!(resolve_wire_format(Some("Confluent")), (WireFormat::Confluent, None));
    }

    #[test]
    fn resolve_wire_format_trimmed_raw() {
        assert_eq!(resolve_wire_format(Some("  raw  ")), (WireFormat::Raw, None));
    }

    #[test]
    fn resolve_wire_format_unknown_defaults_to_auto() {
        let (format, unknown) = resolve_wire_format(Some("invalid"));
        assert_eq!(format, WireFormat::Auto);
        assert_eq!(unknown, Some("invalid".to_string()));
    }

    #[test]
    fn resolve_wire_format_missing_defaults_to_auto() {
        assert_eq!(resolve_wire_format(None), (WireFormat::Auto, None));
    }

    #[test]
    fn resolve_wire_format_auto_explicit() {
        assert_eq!(resolve_wire_format(Some("auto")), (WireFormat::Auto, None));
    }

    #[test]
    fn oncelock_second_set_is_silently_ignored() {
        let lock = std::sync::OnceLock::new();
        assert!(lock.set(WireFormat::Raw).is_ok());
        assert!(lock.set(WireFormat::Confluent).is_err());
        assert_eq!(*lock.get().unwrap(), WireFormat::Raw);
    }
}
