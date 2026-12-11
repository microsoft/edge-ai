use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use ai_edge_inference_crate::InferenceResult;
use tracing::debug;

/// Topic router for intelligent MQTT topic selection based on inference results
pub struct TopicRouter {
    topic_prefix: String,
    custom_routes: HashMap<String, String>,
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopicMapping {
    pub base_topic: String,
    pub site_id: Option<String>,
    pub model_type: Option<String>,
    pub model_name: Option<String>,
    pub priority: Option<String>,
}

impl TopicRouter {
    /// Create a new topic router with base prefix
    pub fn new(topic_prefix: String) -> Self {
        Self {
            topic_prefix,
            custom_routes: HashMap::new(),
        }
    }

    /// Add custom routing rule for specific models or scenarios
    #[allow(dead_code)]
    pub fn add_custom_route(&mut self, model_name: String, topic_pattern: String) {
        self.custom_routes.insert(model_name, topic_pattern);
    }

    /// Generate MQTT topic for inference result
    pub fn route_result(&self, result: &InferenceResult) -> String {
        // Check for custom routing first
        if let Some(custom_topic) = self.custom_routes.get(&result.model_name) {
            return self.apply_template(custom_topic, result);
        }

        // Generate standard topic based on result context
        let mut topic_parts = vec![
            self.topic_prefix.trim_end_matches('/').to_string(),
            "inference".to_string(),
            self.model_type_to_topic(&result.model_type),
            result.model_name.replace("-", "_"),
        ];

        // Add priority based on predictions
        let priority = self.determine_priority(result);
        if !priority.is_empty() {
            topic_parts.push(priority);
        }

        let topic = topic_parts.join("/");
        debug!("Generated topic for model {}: {}", result.model_name, topic);
        topic
    }

    /// Generate topic for status/health messages
    #[allow(dead_code)]
    pub fn route_status(&self, component: &str, status_type: &str) -> String {
        format!("{}/status/{}/{}",
            self.topic_prefix.trim_end_matches('/'),
            component,
            status_type
        )
    }

    /// Generate topic for metrics
    #[allow(dead_code)]
    pub fn route_metrics(&self, metric_type: &str) -> String {
        format!("{}/metrics/{}",
            self.topic_prefix.trim_end_matches('/'),
            metric_type
        )
    }

    /// Generate topic for errors
    #[allow(dead_code)]
    pub fn route_error(&self, component: &str, error_type: &str) -> String {
        format!("{}/errors/{}/{}",
            self.topic_prefix.trim_end_matches('/'),
            component,
            error_type
        )
    }

    /// Convert model type to topic segment
    fn model_type_to_topic(&self, model_type: &str) -> String {
        model_type.to_lowercase()
    }

    /// Determine priority level based on inference results
    fn determine_priority(&self, result: &InferenceResult) -> String {
        let mut max_confidence = result.confidence;
        let prediction_count = result.predictions.len();

        for prediction in &result.predictions {
            if prediction.confidence > max_confidence {
                max_confidence = prediction.confidence;
            }
        }

        // Determine priority based on confidence and prediction count
        if max_confidence >= 0.9 && prediction_count > 0 {
            "high".to_string()
        } else if max_confidence >= 0.7 && prediction_count > 0 {
            "medium".to_string()
        } else if prediction_count > 0 {
            "low".to_string()
        } else {
            "".to_string() // No priority for results without predictions
        }
    }

    /// Apply template variables to custom topic patterns
    fn apply_template(&self, template: &str, result: &InferenceResult) -> String {
        let mut topic = template.to_string();

        // Replace template variables
        topic = topic.replace("{prefix}", &self.topic_prefix);
        topic = topic.replace("{model_name}", &result.model_name);
        topic = topic.replace("{model_type}", &self.model_type_to_topic(&result.model_type));

        // Replace priority
        let priority = self.determine_priority(result);
        topic = topic.replace("{priority}", &priority);

        topic
    }

    /// Get topic mapping information for monitoring and debugging
    #[allow(dead_code)]
    pub fn get_topic_mapping(&self, result: &InferenceResult) -> TopicMapping {
        let topic = self.route_result(result);

        TopicMapping {
            base_topic: topic,
            site_id: None, // Site context not available in InferenceResult
            model_type: Some(self.model_type_to_topic(&result.model_type)),
            model_name: Some(result.model_name.clone()),
            priority: {
                let priority = self.determine_priority(result);
                if priority.is_empty() { None } else { Some(priority) }
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_edge_inference_crate::Prediction;
    use std::collections::HashMap;

    fn create_test_result() -> InferenceResult {
        InferenceResult {
            model_name: "industrial-safety-vision".to_string(),
            model_type: "vision".to_string(),
            predictions: vec![Prediction {
                class: "safety_helmet".to_string(),
                confidence: 0.95,
                bbox: Some([0.1, 0.1, 0.3, 0.4]),
                metadata: HashMap::new(),
                severity: None,
            }],
            confidence: 0.95,
            inference_time_ms: 45.0,
            metadata: serde_json::json!({}),
        }
    }

    #[test]
    fn test_basic_topic_routing() {
        let router = TopicRouter::new("edge-ai/downstream/facility_01/gateway_001".to_string());
        let result = create_test_result();

        let topic = router.route_result(&result);

        assert!(topic.contains("edge-ai/downstream/facility_01/gateway_001"));
        assert!(topic.contains("inference/vision"));
        assert!(topic.contains("industrial_safety_vision"));
        assert!(topic.contains("high")); // High confidence prediction
    }

    #[test]
    fn test_custom_routing() {
        let mut router = TopicRouter::new("edge-ai".to_string());
        router.add_custom_route(
            "industrial-safety-vision".to_string(),
            "{prefix}/safety/{model_name}/alerts/{priority}".to_string()
        );

        let result = create_test_result();
        let topic = router.route_result(&result);

        assert_eq!(topic, "edge-ai/safety/industrial-safety-vision/alerts/high");
    }

    #[test]
    fn test_status_routing() {
        let router = TopicRouter::new("edge-ai/test".to_string());

        let status_topic = router.route_status("ai-inference", "health");
        assert_eq!(status_topic, "edge-ai/test/status/ai-inference/health");

        let metrics_topic = router.route_metrics("performance");
        assert_eq!(metrics_topic, "edge-ai/test/metrics/performance");

        let error_topic = router.route_error("ai-inference", "model_load_failed");
        assert_eq!(error_topic, "edge-ai/test/errors/ai-inference/model_load_failed");
    }

    #[test]
    fn priority_mapping_and_custom_templates_cover_low_and_empty_results() {
        let router = TopicRouter::new("edge-ai/test/".to_string());
        let mut result = create_test_result();
        result.confidence = 0.8;
        result.predictions[0].confidence = 0.75;
        assert!(router.route_result(&result).ends_with("/medium"));

        result.confidence = 0.5;
        result.predictions[0].confidence = 0.5;
        assert!(router.route_result(&result).ends_with("/low"));

        let mapping = router.get_topic_mapping(&result);
        assert_eq!(mapping.model_type.as_deref(), Some("vision"));
        assert_eq!(mapping.priority.as_deref(), Some("low"));

        result.predictions.clear();
        let empty_topic = router.route_result(&result);
        assert!(!empty_topic.ends_with("/low"));
        assert!(router.get_topic_mapping(&result).priority.is_none());
    }
}
