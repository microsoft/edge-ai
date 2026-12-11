use ai_edge_inference_crate::model_config::{
    InputConfiguration, NormalizationConfig as ModelNormalizationConfig, OutputConfiguration,
    OutputTensorSpec, PreprocessingConfiguration, PreprocessingStep,
};
use ai_edge_inference_crate::preprocessing::NormalizationConfig;
use ai_edge_inference_crate::{
    InputFormat, PostprocessingError, PreprocessedImage, ResizeStrategy,
    UniversalImagePreprocessor, UniversalPostprocessor,
};
use approx::assert_relative_eq;
use image::{DynamicImage, ImageBuffer, Rgb};
use ndarray::{Array3, Array4};
use std::collections::HashMap;

fn solid_image(width: u32, height: u32, color: [u8; 3]) -> DynamicImage {
    DynamicImage::ImageRgb8(ImageBuffer::from_pixel(width, height, Rgb(color)))
}

fn preprocessing_info(
    original_size: (u32, u32),
    scale_factors: (f32, f32),
    padding: (u32, u32, u32, u32),
) -> PreprocessedImage {
    PreprocessedImage {
        tensor: Array4::zeros((1, 3, 4, 4)),
        original_size,
        tensor_shape: vec![1, 3, 4, 4],
        scale_factors,
        padding,
    }
}

fn image_input(shape: Vec<i64>, format: &str) -> InputConfiguration {
    InputConfiguration {
        shape,
        dtype: "float32".to_string(),
        format: format.to_string(),
        value_range: vec![0.0, 1.0],
        color_space: Some("RGB".to_string()),
        input_type: "image".to_string(),
    }
}

fn detection_output(
    postprocess_type: &str,
    class_labels: Option<Vec<String>>,
) -> OutputConfiguration {
    OutputConfiguration {
        tensors: vec![OutputTensorSpec {
            name: "output0".to_string(),
            shape: vec![1, -1, 6],
            dtype: "float32".to_string(),
            semantic: "detections".to_string(),
        }],
        postprocess_type: postprocess_type.to_string(),
        confidence_threshold: Some(0.5),
        nms_threshold: Some(0.4),
        max_detections: Some(10),
        class_labels,
    }
}

#[test]
fn preprocessing_preserves_channel_layout_and_normalized_values() {
    let image = DynamicImage::ImageRgb8(ImageBuffer::from_fn(2, 1, |x, _| {
        if x == 0 {
            Rgb([255, 0, 0])
        } else {
            Rgb([0, 255, 0])
        }
    }));
    let normalization = NormalizationConfig {
        mean: vec![0.0, 0.0, 0.0],
        std: vec![255.0, 255.0, 255.0],
        scale_to_unit: false,
    };

    let nchw = UniversalImagePreprocessor::new(
        (2, 1),
        ResizeStrategy::Stretch,
        normalization.clone(),
        InputFormat::NCHW,
    )
    .process(image.clone())
    .unwrap();
    let nhwc = UniversalImagePreprocessor::new(
        (2, 1),
        ResizeStrategy::Stretch,
        normalization,
        InputFormat::NHWC,
    )
    .process(image)
    .unwrap();

    assert_eq!(nchw.tensor.shape(), &[1, 3, 1, 2]);
    assert_eq!(nchw.tensor_shape, vec![1, 3, 1, 2]);
    assert_relative_eq!(nchw.tensor[[0, 0, 0, 0]], 1.0);
    assert_relative_eq!(nchw.tensor[[0, 1, 0, 1]], 1.0);

    assert_eq!(nhwc.tensor.shape(), &[1, 1, 2, 3]);
    assert_eq!(nhwc.tensor_shape, vec![1, 1, 2, 3]);
    assert_relative_eq!(nhwc.tensor[[0, 0, 0, 0]], 1.0);
    assert_relative_eq!(nhwc.tensor[[0, 0, 1, 1]], 1.0);
}

#[test]
fn resize_strategies_report_exact_padding_and_scale() {
    let letterbox = UniversalImagePreprocessor::new(
        (4, 4),
        ResizeStrategy::Letterbox {
            fill_color: [114, 114, 114],
        },
        NormalizationConfig {
            scale_to_unit: false,
            ..NormalizationConfig::default()
        },
        InputFormat::NCHW,
    )
    .process(solid_image(2, 1, [255, 0, 0]))
    .unwrap();

    assert_eq!(letterbox.scale_factors, (2.0, 2.0));
    assert_eq!(letterbox.padding, (0, 1, 0, 1));
    assert_eq!(letterbox.tensor[[0, 0, 0, 0]], 114.0);
    assert_eq!(letterbox.tensor[[0, 0, 1, 0]], 255.0);

    let pad_square = UniversalImagePreprocessor::new(
        (2, 2),
        ResizeStrategy::PadSquare {
            fill_color: [12, 13, 14],
        },
        NormalizationConfig {
            scale_to_unit: false,
            ..NormalizationConfig::default()
        },
        InputFormat::NCHW,
    )
    .process(solid_image(2, 1, [200, 0, 0]))
    .unwrap();

    assert_eq!(pad_square.scale_factors, (1.0, 1.0));
    assert_eq!(pad_square.padding, (0, 0, 0, 1));
    assert_eq!(pad_square.tensor[[0, 0, 0, 0]], 200.0);
    assert_eq!(pad_square.tensor[[0, 0, 1, 0]], 12.0);
}

#[test]
fn yaml_configuration_supports_steps_and_reports_invalid_shapes() {
    let input = image_input(vec![1, 3, 2, 2], "NCHW");
    let preprocessing = PreprocessingConfiguration {
        resize_strategy: "stretch".to_string(),
        target_size: Some([2, 2]),
        normalization: Some(ModelNormalizationConfig {
            mean: vec![0.0, 0.0, 0.0],
            std: vec![1.0, 1.0, 1.0],
            scale_to_unit: true,
        }),
        steps: Some(vec![
            PreprocessingStep {
                step_type: "contrast_enhancement".to_string(),
                parameters: HashMap::from([("factor".to_string(), serde_json::Value::from(2.0))]),
            },
            PreprocessingStep {
                step_type: "future_step".to_string(),
                parameters: HashMap::new(),
            },
        ]),
    };
    let processor =
        UniversalImagePreprocessor::from_yaml_config(&input, Some(&preprocessing)).unwrap();
    let result = processor
        .process(solid_image(2, 2, [64, 128, 192]))
        .unwrap();

    assert_eq!(result.tensor.shape(), &[1, 3, 2, 2]);
    assert_relative_eq!(result.tensor[[0, 0, 0, 0]], 0.0 / 255.0);
    assert_relative_eq!(result.tensor[[0, 1, 0, 0]], 128.0 / 255.0);
    assert_relative_eq!(result.tensor[[0, 2, 0, 0]], 1.0);

    let short = image_input(vec![1, 3, 2], "NCHW");
    assert!(UniversalImagePreprocessor::from_yaml_config(&short, None).is_err());
    let unsupported = image_input(vec![1, 2, 2, 3], "CHWN");
    assert!(UniversalImagePreprocessor::from_yaml_config(&unsupported, None).is_err());
}

#[test]
fn preprocessing_rejects_invalid_steps_normalization_and_dimensions() {
    let base = image_input(vec![1, 3, 2, 2], "NCHW");
    let crop = PreprocessingConfiguration {
        resize_strategy: "stretch".to_string(),
        target_size: Some([2, 2]),
        normalization: Some(ModelNormalizationConfig {
            mean: vec![0.0, 0.0, 0.0],
            std: vec![1.0, 1.0, 1.0],
            scale_to_unit: true,
        }),
        steps: Some(vec![PreprocessingStep {
            step_type: "center_crop".to_string(),
            parameters: HashMap::from([("size".to_string(), serde_json::json!([4, 4]))]),
        }]),
    };
    let processor = UniversalImagePreprocessor::from_yaml_config(&base, Some(&crop)).unwrap();
    assert!(processor
        .process(solid_image(2, 2, [1, 2, 3]))
        .unwrap_err()
        .to_string()
        .contains("exceed image dimensions"));

    let zero_std = UniversalImagePreprocessor::new(
        (2, 2),
        ResizeStrategy::Stretch,
        NormalizationConfig {
            mean: vec![0.0; 3],
            std: vec![1.0, 0.0, 1.0],
            scale_to_unit: true,
        },
        InputFormat::NCHW,
    );
    assert!(zero_std
        .process(solid_image(2, 2, [1, 2, 3]))
        .unwrap_err()
        .to_string()
        .contains("std values must be positive"));

    let zero_target = UniversalImagePreprocessor::new(
        (0, 2),
        ResizeStrategy::Stretch,
        NormalizationConfig::default(),
        InputFormat::NCHW,
    );
    assert!(zero_target
        .process(solid_image(2, 2, [1, 2, 3]))
        .unwrap_err()
        .to_string()
        .contains("greater than zero"));
}

#[test]
fn yolo_postprocessing_converts_coordinates_and_applies_nms() {
    let output = detection_output(
        "yolov8",
        Some(vec!["person".to_string(), "vehicle".to_string()]),
    );
    let postprocessor = UniversalPostprocessor::from_yaml_config(&output, None).unwrap();
    let mut tensor = Array3::<f32>::zeros((1, 3, 6));

    tensor[[0, 0, 0]] = 10.0;
    tensor[[0, 0, 1]] = 20.0;
    tensor[[0, 0, 2]] = 4.0;
    tensor[[0, 0, 3]] = 4.0;
    tensor[[0, 0, 4]] = 0.9;

    tensor[[0, 1, 0]] = 10.0;
    tensor[[0, 1, 1]] = 20.0;
    tensor[[0, 1, 2]] = 4.0;
    tensor[[0, 1, 3]] = 4.0;
    tensor[[0, 1, 4]] = 0.8;

    tensor[[0, 2, 0]] = 80.0;
    tensor[[0, 2, 1]] = 70.0;
    tensor[[0, 2, 2]] = 10.0;
    tensor[[0, 2, 3]] = 8.0;
    tensor[[0, 2, 5]] = 0.7;

    let predictions = postprocessor
        .process(
            &[tensor],
            &preprocessing_info((100, 100), (2.0, 2.0), (4, 2, 4, 2)),
        )
        .unwrap();

    assert_eq!(predictions.len(), 2);
    assert_eq!(predictions[0].class, "person");
    assert_eq!(predictions[0].bbox, Some([2.0, 8.0, 4.0, 10.0]));
    assert_eq!(predictions[1].class, "vehicle");
    assert_relative_eq!(predictions[1].confidence, 0.7);
}

#[test]
fn classification_ranks_softmax_results_and_filters_by_threshold() {
    let output = OutputConfiguration {
        tensors: vec![OutputTensorSpec {
            name: "logits".to_string(),
            shape: vec![1, 3, 1],
            dtype: "float32".to_string(),
            semantic: "classification".to_string(),
        }],
        postprocess_type: "classification".to_string(),
        confidence_threshold: Some(0.1),
        nms_threshold: None,
        max_detections: Some(2),
        class_labels: Some(vec![
            "cat".to_string(),
            "dog".to_string(),
            "bird".to_string(),
        ]),
    };
    let postprocessor = UniversalPostprocessor::from_yaml_config(&output, None).unwrap();
    let tensor = Array3::from_shape_vec((1, 3, 1), vec![3.0, 1.0, 0.0]).unwrap();

    let predictions = postprocessor
        .process(
            &[tensor],
            &preprocessing_info((3, 3), (1.0, 1.0), (0, 0, 0, 0)),
        )
        .unwrap();

    assert_eq!(predictions.len(), 2);
    assert_eq!(predictions[0].class, "cat");
    assert_eq!(predictions[1].class, "dog");
    assert!(predictions[0].confidence > predictions[1].confidence);
}

#[test]
fn postprocessing_handles_empty_custom_and_segmentation_outputs() {
    let yolo = UniversalPostprocessor::from_yaml_config(
        &detection_output(
            "yolo",
            Some(vec!["person".to_string(), "vehicle".to_string()]),
        ),
        None,
    )
    .unwrap();
    let info = preprocessing_info((10, 10), (1.0, 1.0), (0, 0, 0, 0));
    assert!(yolo.process(&[], &info).unwrap().is_empty());

    let invalid = Array3::<f32>::zeros((1, 1, 5));
    let error = yolo.process(&[invalid], &info).unwrap_err();
    assert!(matches!(error, PostprocessingError::ConfigError(_)));

    let segmentation = OutputConfiguration {
        tensors: vec![],
        postprocess_type: "segmentation".to_string(),
        confidence_threshold: None,
        nms_threshold: None,
        max_detections: None,
        class_labels: Some(vec!["foreground".to_string(), "background".to_string()]),
    };
    let custom = OutputConfiguration {
        postprocess_type: "vendor".to_string(),
        ..segmentation.clone()
    };

    let segmentation_result = UniversalPostprocessor::from_yaml_config(&segmentation, None)
        .unwrap()
        .process(&[Array3::zeros((1, 1, 1))], &info)
        .unwrap();
    assert_eq!(segmentation_result[0].class, "segmentation");
    assert_eq!(
        segmentation_result[0].metadata["num_classes"],
        serde_json::json!(2)
    );

    let custom_result = UniversalPostprocessor::from_yaml_config(&custom, None)
        .unwrap()
        .process(&[], &info)
        .unwrap();
    assert_eq!(custom_result[0].class, "custom");
}
