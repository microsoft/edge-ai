use ai_edge_inference_crate::config::resolve_model_path;
use ai_edge_inference_crate::model_config::{defaults, ModelConfigError, ModelConfigManager};
use ai_edge_inference_crate::types::ModelOutput;
use ai_edge_inference_crate::{
    InferenceConfig, InferenceResult, ModelType, MqttInferenceResult, Prediction,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

fn valid_yaml(name: &str, model_path: &str) -> String {
    format!(
        r#"
model:
  name: "{name}"
  version: "1.2.3"
  model_type: "object_detection"
  description: "Fixture model"
  path: "{model_path}"
  backends: ["onnx"]
input:
  shape: [1, 3, 8, 8]
  dtype: "float32"
  format: "NCHW"
  value_range: [0.0, 1.0]
  input_type: "image"
output:
  tensors:
    - name: "output0"
      shape: [1, 6, 10]
      dtype: "float32"
      semantic: "detections"
  postprocess_type: "yolo"
  confidence_threshold: 0.6
preprocessing:
  resize_strategy: "letterbox"
  target_size: [8, 8]
postprocessing:
  postprocess_type: "yolo"
  output_format: "detection"
"#
    )
}

#[test]
fn config_defaults_round_trip_and_validate_exact_runtime_state() {
    let temp = TempDir::new().unwrap();
    let models = temp.path().join("models");
    std::fs::create_dir_all(&models).unwrap();
    std::fs::write(models.join("fixture.onnx"), b"fixture").unwrap();

    let mut config = InferenceConfig::default();
    config.models.models_directory = models.clone();
    config.models.default_models = Some(HashMap::from([(
        "fixture".to_string(),
        "fixture.onnx".to_string(),
    )]));
    config.models.global_confidence_threshold = 0.75;
    config.validate().unwrap();

    let config_path = temp.path().join("config.json");
    config.to_file(&config_path).unwrap();
    let restored = InferenceConfig::from_file(&config_path).unwrap();

    assert_eq!(restored.models.models_directory, models);
    assert_eq!(restored.models.global_confidence_threshold, 0.75);
    assert_eq!(restored.performance.batch_size, 1);
    assert!(restored.hardware.fallback_to_cpu);

    config.models.global_confidence_threshold = 1.1;
    assert!(config
        .validate()
        .unwrap_err()
        .contains("between 0.0 and 1.0"));

    config.models.global_confidence_threshold = 0.5;
    std::fs::remove_file(config.models.models_directory.join("fixture.onnx")).unwrap();
    assert!(config
        .validate()
        .unwrap_err()
        .contains("Model file does not exist"));
}

#[test]
fn model_path_resolution_rejects_escape_forms() {
    let base = Path::new("/models");
    assert_eq!(
        resolve_model_path(base, "./vision/model.onnx").unwrap(),
        PathBuf::from("/models/vision/model.onnx")
    );
    for invalid in [
        "",
        "/models/model.onnx",
        "../model.onnx",
        "nested/../../model.onnx",
    ] {
        assert!(resolve_model_path(base, invalid).is_err(), "{invalid}");
    }
}

#[tokio::test]
async fn model_manager_loads_summaries_and_skips_invalid_directory_entries() {
    let temp = TempDir::new().unwrap();
    std::fs::create_dir_all(temp.path().join("models")).unwrap();
    std::fs::create_dir_all(temp.path().join("configs")).unwrap();
    std::fs::write(temp.path().join("models/fixture.onnx"), b"fixture").unwrap();
    std::fs::write(
        temp.path().join("configs/fixture.yaml"),
        valid_yaml("fixture", "models/fixture.onnx"),
    )
    .unwrap();
    std::fs::write(
        temp.path().join("configs/broken.yaml"),
        "model: [unterminated",
    )
    .unwrap();
    std::fs::write(
        temp.path().join("configs/readme.txt"),
        valid_yaml("ignored", "models/fixture.onnx"),
    )
    .unwrap();

    let mut manager = ModelConfigManager::new(temp.path().to_path_buf());
    let loaded = manager.load_from_directory("configs").await.unwrap();

    assert_eq!(loaded, vec!["fixture".to_string()]);
    assert_eq!(manager.list_models(), vec!["fixture".to_string()]);
    let config = manager.get_config("fixture").unwrap();
    assert_eq!(config.model.version, "1.2.3");
    assert_eq!(config.input.shape, vec![1, 3, 8, 8]);

    let summary = manager.get_model_summary("fixture").unwrap();
    assert_eq!(summary.output_count, 1);
    assert_eq!(summary.input_shape, vec![1, 3, 8, 8]);
    assert_eq!(manager.get_all_summaries().len(), 1);
    assert!(manager.get_model_summary("missing").is_none());
}

#[tokio::test]
async fn model_manager_exposes_io_yaml_and_validation_errors() {
    let temp = TempDir::new().unwrap();
    let mut manager = ModelConfigManager::new(temp.path().to_path_buf());

    let missing = manager.load_config("missing.yaml").await.unwrap_err();
    assert!(matches!(missing, ModelConfigError::IoError(_)));

    std::fs::write(temp.path().join("malformed.yaml"), "model: [").unwrap();
    let malformed = manager.load_config("malformed.yaml").await.unwrap_err();
    assert!(matches!(malformed, ModelConfigError::YamlError(_)));

    std::fs::write(
        temp.path().join("missing-model.yaml"),
        valid_yaml("missing-model", "models/absent.onnx"),
    )
    .unwrap();
    let missing_model = manager.load_config("missing-model.yaml").await.unwrap_err();
    assert!(matches!(missing_model, ModelConfigError::InvalidConfig(_)));

    let invalid_name = valid_yaml("", "models/fixture.onnx");
    std::fs::write(temp.path().join("invalid-name.yaml"), invalid_name).unwrap();
    let name_error = manager.load_config("invalid-name.yaml").await.unwrap_err();
    assert!(name_error
        .to_string()
        .contains("Model name cannot be empty"));

    let invalid_shape =
        valid_yaml("shape", "models/fixture.onnx").replace("shape: [1, 3, 8, 8]", "shape: []");
    std::fs::write(temp.path().join("invalid-shape.yaml"), invalid_shape).unwrap();
    let shape_error = manager.load_config("invalid-shape.yaml").await.unwrap_err();
    assert!(shape_error
        .to_string()
        .contains("Input shape cannot be empty"));
}

#[test]
fn model_defaults_and_result_types_preserve_metadata() {
    let yolo = defaults::yolov8n_config(PathBuf::from("models/yolo.onnx"));
    assert_eq!(yolo.model.name, "yolov8n");
    assert_eq!(yolo.input.shape, vec![1, 3, 640, 640]);
    assert_eq!(
        yolo.output.class_labels.as_ref().unwrap().first().unwrap(),
        "person"
    );

    let mobilenet = defaults::mobilenetv2_config(PathBuf::from("models/mobilenet.onnx"));
    assert_eq!(mobilenet.input.shape, vec![1, 3, 224, 224]);
    assert_eq!(mobilenet.output.postprocess_type, "classification");

    for (kind, label) in [
        (ModelType::Vision, "vision"),
        (ModelType::Audio, "audio"),
        (ModelType::Text, "text"),
        (ModelType::Multimodal, "multimodal"),
        (ModelType::Custom, "custom"),
    ] {
        assert_eq!(kind.to_string(), label);
        assert_eq!(
            serde_json::from_value::<ModelType>(serde_json::json!(label)).unwrap(),
            kind
        );
    }

    let inference = InferenceResult::default();
    assert_eq!(inference.model_name, "unknown");
    assert_eq!(inference.confidence, 0.0);
    assert_eq!(inference.metadata, serde_json::json!({}));

    let mqtt = MqttInferenceResult::default();
    assert_eq!(mqtt.message_type, "ai_inference_result");
    assert_eq!(mqtt.source_device, "unknown");
    assert_eq!(mqtt.inference_result.model_type, ModelType::Vision);

    let prediction = Prediction::default();
    assert_eq!(prediction.class, "unknown");
    let model = ModelOutput::default();
    assert_eq!(model.model_version, "1.0.0");
}
