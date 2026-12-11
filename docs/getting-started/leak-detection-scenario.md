---
title: Deploy a Leak Detection Scenario on full-multi-node-cluster
description: End-to-end deployment of a vision-based leak detection scenario built on the full-multi-node-cluster blueprint, using edge AI inference, video capture, and cloud alerting
author: Edge AI Team
ms.date: 2026-03-12
ms.topic: tutorial
estimated_reading_time: 60
keywords:
  - leak detection
  - vision
  - inference
  - video capture
  - edge AI
  - scenario deployment
---

## Deploy a Leak Detection Scenario on full-multi-node-cluster

This guide walks through a vision-based leak detection scenario built on top of the [`full-multi-node-cluster`](https://github.com/microsoft/edge-ai/blob/main/blueprints/full-multi-node-cluster/README.md) blueprint. There is no dedicated `leak-detection` blueprint; the scenario is enabled by applying the `full-multi-node-cluster` Terraform with the provided `leak-detection.tfvars.example` and supporting CI/CD scripts.

The pipeline captures camera frames at the edge, runs AI inference for leak detection, routes alerts to Microsoft Teams, and stores video clips for review.

**Total time:** ~2 hours (including infrastructure provisioning)

### Overview

#### Architecture

```mermaid
graph LR
    accTitle: Leak detection architecture
    accDescr: Camera frames flow over RTSP to the media connector, which publishes them to the MQTT broker for the AI inference component. Inference results flow through messaging dataflows to Event Hub and Azure Functions, which send notifications to Teams; media capture stores clips in Blob Storage for the video query API.
    CAM[Camera / RTSP Source]
    MC[508-media-connector]
    INF[507-ai-inference]
    MQTT((MQTT Broker))
    DF[130-messaging Dataflows]
    EH[Event Hub]
    FN[Azure Functions]
    NOTIFY[045-notification → Teams]
    CAP[503-media-capture]
    VQ[520-video-query-api]
    BLOB[(Blob Storage)]

    CAM -->|RTSP frames| MC
    MC -->|Frames via MQTT| MQTT
    MQTT -->|Inference input| INF
    INF -->|ALERT events| MQTT
    MQTT -->|Dataflow routing| DF
    DF -->|Alert events| EH
    EH --> FN
    EH --> NOTIFY
    NOTIFY -->|Teams message| TEAMS[Microsoft Teams]
    INF -->|Capture trigger| CAP
    CAP -->|Video clips| BLOB
    BLOB -->|Query API| VQ
```

#### Component Map

| Component | Name              | Role in Pipeline                                             |
|-----------|-------------------|--------------------------------------------------------------|
| 508       | media-connector   | Captures RTSP/ONVIF camera frames, publishes to MQTT         |
| 507       | ai-inference      | Runs ONNX leak detection model on frames, emits ALERT events |
| 503       | media-capture     | Records video clips to blob storage on alert trigger         |
| 509       | sse-connector     | Server-Sent Events connector for real-time UI streaming      |
| 130       | messaging         | Dataflows routing ALERT events from MQTT to Event Hub        |
| 045       | notification      | Logic App deduplicating alerts and posting to Teams          |
| 040       | messaging (cloud) | Event Hub and Event Grid for cloud-side event processing     |
| 520       | video-query-api   | REST API for querying stored video captures                  |

#### Data Flow

1. **Camera Ingestion** — 508-media-connector captures frames from ONVIF/RTSP cameras via Akri connectors and publishes them to the MQTT broker
2. **AI Inference** — 507-ai-inference consumes frames, runs the ONNX leak detection model, and publishes ALERT events back to MQTT
3. **Edge Routing** — 130-messaging dataflows route ALERT events from MQTT to Event Hub
4. **Cloud Processing** — Azure Functions process events; 045-notification deduplicates and posts to Teams
5. **Video Capture** — 503-media-capture stores video clips to blob storage for later review via 520-video-query-api

### Prerequisites

* **Azure subscription** with Contributor access
* **Azure CLI** authenticated (`az login`)
* **Terraform** >= 1.9.8
* **Docker** installed and running
* **kubectl** configured for your cluster
* **jq** installed for JSON processing
* **Basic understanding** of Azure IoT Operations — see the [General User Guide](general-user.md) for orientation

### Phase 1: Deploy Infrastructure

**Estimated time:** ~20 minutes + provisioning

The `blueprints/full-multi-node-cluster/terraform/` directory contains the infrastructure-as-code for this scenario. A dedicated variable file `leak-detection.tfvars.example` enables the leak-detection-specific components.

#### Configure Variables

```bash
source scripts/az-sub-init.sh
cd blueprints/full-multi-node-cluster/terraform
cp leak-detection.tfvars.example leak-detection.tfvars
```

Edit `leak-detection.tfvars` with your environment values. Key variables to set:

* `environment` — Deployment environment name (e.g., `dev`)
* `resource_prefix` — Prefix for all resource names (e.g., `leakdet`)
* `location` — Azure region (e.g., `westus3`)
* `instance` — Instance identifier (e.g., `001`)
* `teams_recipient_id` — Your Teams chat or channel thread ID for alert notifications

#### Deploy

```bash
terraform init
terraform apply -var-file=leak-detection.tfvars
```

#### Verify Outputs

After deployment completes, verify the key resources:

```bash
terraform output deployment_summary
```

Confirm the following resources are provisioned:

* Resource group
* Virtual network and subnets
* Key Vault and managed identities
* Storage account and Schema Registry
* Event Hub namespace with alert Event Hub
* Container Registry
* VM host with K3s cluster connected to Arc
* IoT Operations instance with assets and dataflows

### Phase 2: Select Verified Application Images

**Estimated time:** ~30 minutes

The scenario uses three application container images built from this repository
and published to the configured registry by the protected GitHub release
workflow. The Azure IoT Operations Media Connector is **not** built here; it is
a first-party AIO component enabled by the blueprint.

| Image                   | Source path                                                                    | Role                                                                                                     |
|-------------------------|--------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------|
| `ai-edge-inference`     | `src/500-application/507-ai-inference/services/ai-edge-inference`              | Rust ONNX/Candle vision inference service that publishes alert events to the AIO MQTT broker.            |
| `sse-server`            | `src/500-application/509-sse-connector/services/sse-server`                    | Python analytics-camera simulator that emits Server-Sent Events consumed by the Akri SSE HTTP connector. |
| `media-capture-service` | `src/500-application/503-media-capture-service/services/media-capture-service` | Rust workload that maintains an RTSP ring buffer and extracts clips on alert to Azure Blob via ACSA.     |

#### Protected Release Images

Obtain the immutable image digests and approved tags from the protected release
evidence. The release workflow stages the images in GHCR, verifies provenance,
and promotes the exact digests to the configured final registry. Workstation
`docker push`, `oras push`, and `az acr login` commands are not supported
publication paths.

Use those verified references for the manifests in Phase 3. Pull access from the
cluster must use its registry identity; it does not require operator
authentication.

#### Local Build Validation

Build all three images locally to validate Dockerfiles and build dependencies:

```bash
TAG="latest"

./src/501-ci-cd/scripts/build-leak-detection-images.sh --tag "$TAG"
```

The script creates local `ai-edge-inference`, `sse-server`, and
`media-capture-service` tags. It does not make those images available to a
remote cluster.

#### Verify Images

```bash
az acr repository list --name "$ACR_NAME" --output table
```

Expected repositories: `ai-edge-inference`, `sse-server`, `media-capture-service`.

### Phase 3: Deploy Kubernetes Workloads

**Estimated time:** ~15 minutes

#### Option A: Automated Deployment

```bash
cd blueprints/full-multi-node-cluster

../../src/501-ci-cd/scripts/deploy-leak-detection-apps.sh
```

#### Option B: Manual Deployment

Apply manifests in dependency order:

```bash
kubectl apply -f ../../src/500-application/508-media-connector/kubernetes/
kubectl apply -f ../../src/500-application/507-ai-inference/kubernetes/
kubectl apply -f ../../src/500-application/503-media-capture/kubernetes/
kubectl apply -f ../../src/500-application/509-sse-connector/kubernetes/
```

#### Verify Pods

```bash
kubectl get pods -n azure-iot-operations
```

All application pods should reach `Running` status.

### Phase 4: Configure IoT Operations

**Estimated time:** ~15 minutes

#### Camera Asset Definitions

Camera assets are configured through the 111-assets component deployed in Phase 1. Verify the asset definitions:

```bash
kubectl get assets -n azure-iot-operations
```

#### MQTT Topic Routing

Verify MQTT topics are configured for the inference pipeline:

* Input topic: frames from 508-media-connector
* Output topic: ALERT events from 507-ai-inference
* Dataflow routing: ALERT events forwarded to Event Hub

#### Dataflow Verification

Confirm the dataflow resources are active:

```bash
kubectl get dataflows -n azure-iot-operations
```

### Phase 5: Validate End-to-End

**Estimated time:** ~10 minutes

#### Test Event Flow

1. Verify camera frames are being captured:

   ```bash
   kubectl logs -n azure-iot-operations -l app=media-connector --tail=20
   ```

2. Verify inference is processing frames:

   ```bash
   kubectl logs -n azure-iot-operations -l app=ai-inference --tail=20
   ```

#### Check Notifications

Trigger a test event and verify the alert appears in the configured Teams channel. The 045-notification Logic App deduplicates alerts by `camera_id` before posting.

#### Query Stored Video

After a capture event:

```bash
curl -s "https://<video-query-api-url>/api/captures?camera_id=<camera-id>" | jq
```

Replace `<video-query-api-url>` and `<camera-id>` with values from your deployment.

### Troubleshooting

* **ACR authentication failures** — Verify the cluster managed identity has
  `AcrPull` on the final registry and confirm that the protected publisher
  completed for the selected digest
* **MQTT topic mismatches** — Check the asset definitions in 111-assets match the topic names expected by 507-ai-inference and 508-media-connector
* **kubectl context** — Ensure `kubectl config current-context` points to your Arc-connected K3s cluster
* **Notification webhook not firing** — Verify `teams_recipient_id` in `terraform.tfvars` is a valid Teams chat or channel thread ID
* **Pods in CrashLoopBackOff** — Check container image names match the ACR repository names; verify image pull secrets are configured
* **No alert events in Event Hub** — Confirm the 130-messaging dataflows are active and the MQTT topics are correct

### Known Limitations

* The 507-ai-inference component ships with a placeholder ONNX model (~0.001 MB). Real leak detection requires a trained industrial safety model.
* The local image-build helper validates builds only; it cannot populate the
  release registry.
* The blueprint assumes a single-node K3s cluster. Multi-node deployments require the `full-multi-node-cluster` blueprint as a base.

### Next Steps

* **Customize the inference model** — Replace the placeholder ONNX model in 507-ai-inference with a trained leak detection model
* **Add camera sources** — Extend 111-assets definitions to include additional ONVIF/RTSP cameras
* **Scale to multi-node** — Use the [full-multi-node-cluster](https://github.com/microsoft/edge-ai/tree/main/blueprints/full-multi-node-cluster) blueprint as a base, then layer leak detection components
* **Explore other getting-started guides** — Browse the [Getting Started index](README.md) for additional walkthroughs and learning resources
