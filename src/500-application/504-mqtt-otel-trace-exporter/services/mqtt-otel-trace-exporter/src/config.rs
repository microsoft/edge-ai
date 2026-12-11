use std::{env, net::SocketAddr, num::NonZeroU32, path::PathBuf};

use anyhow::{anyhow, Result};
use uuid::Uuid;

const DEFAULT_LOG_LEVEL: &str = "info";
const DEFAULT_SERVICE_NAME: &str = "mqtt-otel-trace-exporter";
const DEFAULT_SERVICE_NAMESPACE: &str = "edge-ai";
const DEFAULT_SAMPLING_RATIO: f64 = 1.0;
const DEFAULT_BSP_MAX_EXPORT_BATCH_SIZE: usize = 512;
const DEFAULT_BSP_MAX_QUEUE_SIZE: usize = 2048;
const DEFAULT_BSP_SCHEDULE_DELAY_MILLIS: u64 = 5_000;
const DEFAULT_BSP_EXPORT_TIMEOUT_MILLIS: u64 = 30_000;
const DEFAULT_MQTT_BROKER_HOST: &str = "localhost";
const DEFAULT_MQTT_BROKER_PORT: u16 = 1883;
const DEFAULT_MQTT_TOPIC_FILTERS: &str = "telemetry/#";
const DEFAULT_MQTT_SHARED_SUBSCRIPTION: &str = "edge-ai";
const DEFAULT_MQTT_SESSION_EXPIRY_SECS: u32 = 86_400;
const DEFAULT_MQTT_RECEIVE_MAX: u16 = 128;
const DEFAULT_MQTT_KEEP_ALIVE_SECS: u16 = 30;
const DEFAULT_MQTT_RETRY_MIN_BACKOFF_SECS: u64 = 5;
const DEFAULT_MQTT_RETRY_MAX_BACKOFF_SECS: u64 = 60;
const DEFAULT_CORRELATION_FIELD: &str = "correlationId";
const DEFAULT_HEALTH_BIND_ADDR: &str = "0.0.0.0:8080";
const DEFAULT_HEALTH_LIVENESS_PATH: &str = "/healthz";
const DEFAULT_HEALTH_READINESS_PATH: &str = "/readyz";

#[derive(Clone, Debug)]
pub struct AppConfig {
    pub logging: LoggingConfig,
    pub telemetry: TelemetryConfig,
    pub mqtt: MqttConfig,
    pub correlation: CorrelationConfig,
    pub health: HealthConfig,
}

#[derive(Clone, Debug)]
pub struct LoggingConfig {
    pub level: String,
}

#[derive(Clone, Debug)]
pub struct TelemetryConfig {
    pub collector_endpoint: Option<String>,
    pub service_name: String,
    pub service_namespace: String,
    pub service_instance_id: String,
    pub sampling_ratio: f64,
    pub max_export_batch_size: usize,
    pub max_queue_size: usize,
    pub scheduled_delay_millis: u64,
    pub export_timeout_millis: u64,
}

#[derive(Clone, Debug)]
pub struct MqttConfig {
    pub broker_host: String,
    pub broker_port: u16,
    pub client_id: String,
    pub topic_filters: Vec<String>,
    pub shared_subscription_group: String,
    pub session_expiry_secs: u32,
    pub receive_max: u16,
    pub keep_alive_secs: u16,
    #[expect(dead_code)]
    pub retry_min_backoff_secs: u64,
    #[expect(dead_code)]
    pub retry_max_backoff_secs: u64,
    pub use_tls: bool,
    pub tls_auto_enabled: bool,
    pub sat_token_path: Option<PathBuf>,
    pub ca_cert_path: Option<PathBuf>,
    pub x509_cert_path: Option<PathBuf>,
    pub x509_key_path: Option<PathBuf>,
}

#[derive(Clone, Debug)]
pub struct CorrelationConfig {
    pub field_name: String,
    pub allow_generated: bool,
}

#[derive(Clone, Debug)]
pub struct HealthConfig {
    pub bind_addr: SocketAddr,
    pub liveness_path: String,
    pub readiness_path: String,
}

impl AppConfig {
    pub fn load() -> Result<Self> {
        Self::from_lookup(&|key| env::var(key).ok())
    }

    fn from_lookup(lookup: &impl Fn(&str) -> Option<String>) -> Result<Self> {
        Ok(Self {
            logging: LoggingConfig {
                level: lookup("APP_LOG_LEVEL").unwrap_or_else(|| DEFAULT_LOG_LEVEL.to_string()),
            },
            telemetry: TelemetryConfig::from_lookup(lookup)?,
            mqtt: MqttConfig::from_lookup(lookup)?,
            correlation: CorrelationConfig::from_lookup(lookup)?,
            health: HealthConfig::from_lookup(lookup)?,
        })
    }
}

impl TelemetryConfig {
    fn from_lookup(lookup: &impl Fn(&str) -> Option<String>) -> Result<Self> {
        let max_export_batch_size = parse_env(
            lookup,
            "OTEL_BSP_MAX_EXPORT_BATCH_SIZE",
            DEFAULT_BSP_MAX_EXPORT_BATCH_SIZE,
        )?;
        let max_queue_size =
            parse_env(lookup, "OTEL_BSP_MAX_QUEUE_SIZE", DEFAULT_BSP_MAX_QUEUE_SIZE)?;
        if max_export_batch_size == 0 {
            return Err(anyhow!(
                "OTEL_BSP_MAX_EXPORT_BATCH_SIZE must be greater than zero"
            ));
        }
        if max_queue_size == 0 {
            return Err(anyhow!("OTEL_BSP_MAX_QUEUE_SIZE must be greater than zero"));
        }
        if max_export_batch_size > max_queue_size {
            return Err(anyhow!(
                "OTEL_BSP_MAX_EXPORT_BATCH_SIZE cannot exceed OTEL_BSP_MAX_QUEUE_SIZE"
            ));
        }

        let scheduled_delay_millis =
            parse_env(lookup, "OTEL_BSP_SCHEDULE_DELAY", DEFAULT_BSP_SCHEDULE_DELAY_MILLIS)?;
        if scheduled_delay_millis == 0 {
            return Err(anyhow!("OTEL_BSP_SCHEDULE_DELAY must be greater than zero"));
        }

        let export_timeout_millis =
            parse_env(lookup, "OTEL_BSP_EXPORT_TIMEOUT", DEFAULT_BSP_EXPORT_TIMEOUT_MILLIS)?;
        if export_timeout_millis == 0 {
            return Err(anyhow!("OTEL_BSP_EXPORT_TIMEOUT must be greater than zero"));
        }

        let sampling_ratio = parse_env(lookup, "OTEL_TRACES_SAMPLER_ARG", DEFAULT_SAMPLING_RATIO)?;
        if !(0.0..=1.0).contains(&sampling_ratio) || !sampling_ratio.is_finite() {
            return Err(anyhow!(
                "OTEL_TRACES_SAMPLER_ARG must be a finite value between 0.0 and 1.0"
            ));
        }

        Ok(Self {
            collector_endpoint: optional_value(lookup, "OTEL_EXPORTER_OTLP_ENDPOINT"),
            service_name: lookup("OTEL_SERVICE_NAME")
                .unwrap_or_else(|| DEFAULT_SERVICE_NAME.to_string()),
            service_namespace: lookup("OTEL_SERVICE_NAMESPACE")
                .unwrap_or_else(|| DEFAULT_SERVICE_NAMESPACE.to_string()),
            service_instance_id: lookup("OTEL_SERVICE_INSTANCE_ID")
                .unwrap_or_else(|| default_instance_id(lookup)),
            sampling_ratio,
            max_export_batch_size,
            max_queue_size,
            scheduled_delay_millis,
            export_timeout_millis,
        })
    }
}

impl MqttConfig {
    fn from_lookup(lookup: &impl Fn(&str) -> Option<String>) -> Result<Self> {
        let broker_host = lookup("MQTT_BROKER_HOST")
            .unwrap_or_else(|| DEFAULT_MQTT_BROKER_HOST.to_string());
        let broker_port_raw =
            parse_env(lookup, "MQTT_BROKER_PORT", u32::from(DEFAULT_MQTT_BROKER_PORT))?;
        if !(1..=u32::from(u16::MAX)).contains(&broker_port_raw) {
            return Err(anyhow!("MQTT_BROKER_PORT must be between 1 and 65535"));
        }
        let broker_port = broker_port_raw as u16;
        let raw_topics = lookup("MQTT_TOPIC_FILTERS")
            .unwrap_or_else(|| DEFAULT_MQTT_TOPIC_FILTERS.to_string());
        let topic_filters = raw_topics
            .split(',')
            .map(|topic| topic.trim().to_string())
            .filter(|topic| !topic.is_empty())
            .collect::<Vec<_>>();

        if topic_filters.is_empty() {
            return Err(anyhow!(
                "MQTT_TOPIC_FILTERS must contain at least one topic filter"
            ));
        }

        let session_expiry_secs =
            parse_env(lookup, "MQTT_SESSION_EXPIRY_SECS", DEFAULT_MQTT_SESSION_EXPIRY_SECS)?;
        if NonZeroU32::new(session_expiry_secs).is_none() {
            return Err(anyhow!(
                "MQTT_SESSION_EXPIRY_SECS must be greater than zero"
            ));
        }

        let retry_min_backoff_secs = parse_env(
            lookup,
            "MQTT_RETRY_MIN_BACKOFF_SECS",
            DEFAULT_MQTT_RETRY_MIN_BACKOFF_SECS,
        )?;
        let retry_max_backoff_secs = parse_env(
            lookup,
            "MQTT_RETRY_MAX_BACKOFF_SECS",
            DEFAULT_MQTT_RETRY_MAX_BACKOFF_SECS,
        )?;
        if retry_min_backoff_secs == 0 || retry_max_backoff_secs == 0 {
            return Err(anyhow!("MQTT backoff values must be greater than zero"));
        }
        if retry_min_backoff_secs > retry_max_backoff_secs {
            return Err(anyhow!(
                "MQTT_RETRY_MIN_BACKOFF_SECS cannot exceed MQTT_RETRY_MAX_BACKOFF_SECS"
            ));
        }

        let sat_token_path = optional_path(lookup, "MQTT_SAT_TOKEN_PATH");
        let ca_cert_path = optional_path(lookup, "MQTT_CA_CERT_PATH");
        let x509_cert_path = optional_path(lookup, "MQTT_X509_CERT_PATH");
        let x509_key_path = optional_path(lookup, "MQTT_X509_KEY_PATH");
        if x509_cert_path.is_some() != x509_key_path.is_some() {
            return Err(anyhow!(
                "MQTT_X509_CERT_PATH and MQTT_X509_KEY_PATH must be configured together"
            ));
        }

        let has_tls_material = sat_token_path.is_some()
            || ca_cert_path.is_some()
            || (x509_cert_path.is_some() && x509_key_path.is_some());

        let mut use_tls = match optional_value(lookup, "MQTT_USE_TLS") {
            Some(value) => value
                .parse::<bool>()
                .map_err(|err| anyhow!("failed to parse MQTT_USE_TLS='{}': {}", value, err))?,
            None => has_tls_material,
        };

        let mut tls_auto_enabled = false;
        if has_tls_material && !use_tls {
            use_tls = true;
            tls_auto_enabled = true;
        }

        let receive_max = parse_env(lookup, "MQTT_RECEIVE_MAX", DEFAULT_MQTT_RECEIVE_MAX)?;
        let keep_alive_secs =
            parse_env(lookup, "MQTT_KEEP_ALIVE_SECS", DEFAULT_MQTT_KEEP_ALIVE_SECS)?;
        if receive_max == 0 {
            return Err(anyhow!("MQTT_RECEIVE_MAX must be greater than zero"));
        }
        if keep_alive_secs == 0 {
            return Err(anyhow!("MQTT_KEEP_ALIVE_SECS must be greater than zero"));
        }

        Ok(Self {
            broker_host,
            broker_port,
            client_id: lookup("MQTT_CLIENT_ID")
                .unwrap_or_else(|| format!("mqtt-otel-{}", Uuid::new_v4())),
            topic_filters,
            shared_subscription_group: lookup("MQTT_SHARED_SUBSCRIPTION")
                .unwrap_or_else(|| DEFAULT_MQTT_SHARED_SUBSCRIPTION.to_string()),
            session_expiry_secs,
            receive_max,
            keep_alive_secs,
            retry_min_backoff_secs,
            retry_max_backoff_secs,
            use_tls,
            tls_auto_enabled,
            sat_token_path,
            ca_cert_path,
            x509_cert_path,
            x509_key_path,
        })
    }
}

impl CorrelationConfig {
    fn from_lookup(lookup: &impl Fn(&str) -> Option<String>) -> Result<Self> {
        let field_name = lookup("CORRELATION_ID_FIELD")
            .unwrap_or_else(|| DEFAULT_CORRELATION_FIELD.to_string());
        if field_name.trim().is_empty() {
            return Err(anyhow!("CORRELATION_ID_FIELD cannot be empty"));
        }

        Ok(Self {
            field_name,
            allow_generated: parse_env(lookup, "CORRELATION_ALLOW_GENERATED", true)?,
        })
    }
}

impl HealthConfig {
    fn from_lookup(lookup: &impl Fn(&str) -> Option<String>) -> Result<Self> {
        let bind_addr = optional_value(lookup, "HTTP_HEALTH_ADDR")
            .map(|value| {
                value
                    .parse::<SocketAddr>()
                    .map_err(|err| anyhow!("failed to parse HTTP_HEALTH_ADDR='{}': {}", value, err))
            })
            .transpose()?
            .unwrap_or_else(|| {
                DEFAULT_HEALTH_BIND_ADDR
                    .parse::<SocketAddr>()
                    .expect("invalid default HTTP health bind address")
            });

        let liveness_path = normalize_health_path(
            optional_value(lookup, "HTTP_HEALTH_LIVENESS_PATH"),
            DEFAULT_HEALTH_LIVENESS_PATH,
        );
        let readiness_path = normalize_health_path(
            optional_value(lookup, "HTTP_HEALTH_READINESS_PATH"),
            DEFAULT_HEALTH_READINESS_PATH,
        );

        Ok(Self {
            bind_addr,
            liveness_path,
            readiness_path,
        })
    }
}

fn parse_env<T>(lookup: &impl Fn(&str) -> Option<String>, key: &str, default: T) -> Result<T>
where
    T: std::str::FromStr,
    T::Err: std::error::Error + Send + Sync + 'static,
{
    match lookup(key) {
        Some(value) => value
            .parse::<T>()
            .map_err(|err| anyhow!("failed to parse {}='{}': {}", key, value, err)),
        None => Ok(default),
    }
}

fn optional_value(lookup: &impl Fn(&str) -> Option<String>, key: &str) -> Option<String> {
    lookup(key).filter(|value| !value.trim().is_empty())
}

fn optional_path(lookup: &impl Fn(&str) -> Option<String>, key: &str) -> Option<PathBuf> {
    optional_value(lookup, key).map(PathBuf::from)
}

fn normalize_health_path(value: Option<String>, default: &str) -> String {
    value
        .and_then(|raw| {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else if trimmed.starts_with('/') {
                Some(trimmed.to_string())
            } else {
                Some(format!("/{}", trimmed))
            }
        })
        .unwrap_or_else(|| default.to_string())
}

fn default_instance_id(lookup: &impl Fn(&str) -> Option<String>) -> String {
    lookup("HOSTNAME").unwrap_or_else(|| Uuid::new_v4().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let values: HashMap<String, String> = pairs
            .iter()
            .map(|(key, value)| ((*key).to_string(), (*value).to_string()))
            .collect();
        move |key| values.get(key).cloned()
    }

    #[test]
    fn app_config_applies_defaults_and_normalizes_health_paths() {
        let config = AppConfig::from_lookup(&lookup(&[
            ("APP_LOG_LEVEL", "debug"),
            ("OTEL_SERVICE_INSTANCE_ID", "fixture-instance"),
            ("HTTP_HEALTH_LIVENESS_PATH", "live"),
            ("HTTP_HEALTH_READINESS_PATH", "/ready"),
        ]))
        .unwrap();

        assert_eq!(config.logging.level, "debug");
        assert_eq!(config.telemetry.service_name, DEFAULT_SERVICE_NAME);
        assert_eq!(config.telemetry.service_instance_id, "fixture-instance");
        assert_eq!(config.mqtt.broker_host, DEFAULT_MQTT_BROKER_HOST);
        assert_eq!(config.mqtt.topic_filters, vec!["telemetry/#"]);
        assert!(!config.mqtt.use_tls);
        assert_eq!(config.health.liveness_path, "/live");
        assert_eq!(config.health.readiness_path, "/ready");
    }

    #[test]
    fn telemetry_rejects_invalid_batches_delays_and_sampling() {
        for pairs in [
            &[("OTEL_BSP_MAX_EXPORT_BATCH_SIZE", "0")][..],
            &[("OTEL_BSP_MAX_QUEUE_SIZE", "1"), ("OTEL_BSP_MAX_EXPORT_BATCH_SIZE", "2")][..],
            &[("OTEL_BSP_SCHEDULE_DELAY", "0")][..],
            &[("OTEL_BSP_EXPORT_TIMEOUT", "0")][..],
            &[("OTEL_TRACES_SAMPLER_ARG", "-0.1")][..],
            &[("OTEL_TRACES_SAMPLER_ARG", "1.1")][..],
        ] {
            assert!(AppConfig::from_lookup(&lookup(pairs)).is_err(), "{pairs:?}");
        }
    }

    #[test]
    fn mqtt_validates_topics_backoff_and_tls_material() {
        for pairs in [
            &[("MQTT_BROKER_PORT", "0")][..],
            &[("MQTT_BROKER_PORT", "65536")][..],
            &[("MQTT_TOPIC_FILTERS", " , ")][..],
            &[("MQTT_SESSION_EXPIRY_SECS", "0")][..],
            &[("MQTT_RETRY_MIN_BACKOFF_SECS", "6"), ("MQTT_RETRY_MAX_BACKOFF_SECS", "5")][..],
            &[("MQTT_RECEIVE_MAX", "0")][..],
            &[("MQTT_KEEP_ALIVE_SECS", "0")][..],
            &[("MQTT_X509_CERT_PATH", "/cert.pem")][..],
            &[("MQTT_USE_TLS", "invalid")][..],
        ] {
            assert!(AppConfig::from_lookup(&lookup(pairs)).is_err(), "{pairs:?}");
        }

        let config = AppConfig::from_lookup(&lookup(&[
            ("MQTT_BROKER_PORT", "8883"),
            ("MQTT_TOPIC_FILTERS", "telemetry/a, telemetry/b"),
            ("MQTT_SAT_TOKEN_PATH", "/sat"),
            ("MQTT_USE_TLS", "false"),
        ]))
        .unwrap();
        assert_eq!(config.mqtt.broker_port, 8883);
        assert_eq!(config.mqtt.topic_filters, vec!["telemetry/a", "telemetry/b"]);
        assert!(config.mqtt.use_tls);
        assert!(config.mqtt.tls_auto_enabled);

        let x509 = AppConfig::from_lookup(&lookup(&[
            ("MQTT_X509_CERT_PATH", "/cert.pem"),
            ("MQTT_X509_KEY_PATH", "/key.pem"),
        ]))
        .unwrap();
        assert!(x509.mqtt.use_tls);
        assert_eq!(x509.mqtt.x509_cert_path, Some(PathBuf::from("/cert.pem")));
    }

    #[test]
    fn correlation_and_health_reject_invalid_values() {
        assert!(AppConfig::from_lookup(&lookup(&[("CORRELATION_ID_FIELD", "")])).is_err());
        assert!(AppConfig::from_lookup(&lookup(&[("HTTP_HEALTH_ADDR", "invalid")]))
            .is_err());

        let config = AppConfig::from_lookup(&lookup(&[("CORRELATION_ALLOW_GENERATED", "false")]))
            .unwrap();
        assert!(!config.correlation.allow_generated);
    }
}
