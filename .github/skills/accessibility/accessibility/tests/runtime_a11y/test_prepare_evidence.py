# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

"""Behavior tests for the one-command accessibility evidence pipeline."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

import runtime_a11y.__main__ as cli
from runtime_a11y._errors import ScriptError
from runtime_a11y.validation_manifest import (
    RETAINED_DOCUMENT_NAMES,
    stage_retained_documents,
    verify_validation_manifest,
)
from runtime_a11y.visual_review import (
    build_visual_review_manifest,
    write_visual_review_manifest,
)

_REVISION = "a" * 40
_DIFF_DIGEST = hashlib.sha256(b"diff").hexdigest()


def _write(path: Path, document: Any) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(document, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    return path


def _catalogs(docs: Path) -> tuple[Path, Path, Path]:
    assets = _write(
        docs / "a11y-evidence/asset-journeys.json",
        {
            "schemaVersion": "1.0.0",
            "assets": [{"assetId": "asset-docs"}],
            "fixtures": [{"fixtureId": "fixture-docs"}],
            "journeys": [
                {
                    "journeyId": "journey-home",
                    "assetId": "asset-docs",
                    "fixtureId": "fixture-docs",
                    "surfaceId": "homepage",
                    "state": "desktop",
                    "role": "reader",
                    "requiredMethods": ["visual-review"],
                }
            ],
        },
    )
    requirements = _write(
        docs / "a11y-evidence/requirement-methods.json",
        {
            "schemaVersion": "1.0.0",
            "requirements": [
                {
                    "requirementId": "req-home",
                    "framework": "wcag-22",
                    "journeyIds": ["journey-home"],
                    "freshnessRule": "Invalidate on interaction changes",
                    "methods": [
                        {
                            "method": "visual-review",
                            "probe": "visual-review",
                            "disposition": "decides",
                            "proposition": "The route is visually coherent",
                        }
                    ],
                }
            ],
        },
    )
    scope = _write(
        docs / "a11y-evidence/evidence-scope.json",
        {
            "schemaVersion": "1.0.0",
            "profileId": "scope-pr",
            "cadenceClass": "pull-request",
            "manualEvidencePolicy": "defer",
            "selectors": {
                "assetIds": ["asset-docs"],
                "journeyIds": ["journey-home"],
                "states": ["desktop"],
                "methods": ["visual-review"],
                "probes": ["visual-review"],
                "fixtureIds": ["fixture-docs"],
            },
        },
    )
    return assets, requirements, scope


def _visual_manifest(output: Path, bound_to: dict[str, str]) -> Path:
    root = output / "visual-review/run"
    root.mkdir(parents=True)
    artifacts = root / "artifacts"
    artifacts.mkdir()
    (artifacts / "screenshot.png").write_bytes(b"screen\n")
    (artifacts / "trace.zip").write_bytes(b"trace\n")
    (artifacts / "measurements.json").write_bytes(b"{}\n")
    manifest = build_visual_review_manifest(
        run_root=root,
        run_id="visual-home",
        route="/edge-ai/",
        surface="homepage",
        state="desktop",
        viewport={"width": 1440, "height": 900},
        browser={"name": "chrome", "version": "140"},
        platform={"os": "linux", "version": "test"},
        screenshot_path="artifacts/screenshot.png",
        trace_path="artifacts/trace.zip",
        measurement_path="artifacts/measurements.json",
        deterministic_metrics={"fixedOverlayCount": 0},
        probe_outcomes=[{"id": "visual-home", "status": "pass"}],
        bound_to=bound_to,
    )
    return write_visual_review_manifest(root, manifest)


@pytest.fixture()
def prepared(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, Path]:
    repo = tmp_path / "repo"
    docs = repo / "docs/docusaurus"
    output = docs / "a11y-output"
    for path, payload in [
        (docs / "build/index.html", b"<main>ready</main>\n"),
        (docs / "package-lock.json", b"{}\n"),
        (docs / "package.json", b"{}\n"),
        (
            docs / "static/accessibility/screen-reader-calibration.html",
            b"<html></html>\n",
        ),
    ]:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(payload)
    config = _write(docs / "a11y-runtime.config.json", {})
    binding = cli._build_source_binding(config, _REVISION)
    assets, requirements, scope = _catalogs(docs)
    manifest = _visual_manifest(output, binding)
    summary = _write(
        output / "visual-review-summary.json",
        {"manifestPaths": [str(manifest)]},
    )
    runs = _write(
        output / "run-all.json",
        {
            "tool": "runtime_a11y",
            "runAt": "2026-12-10T00:00:00Z",
            "boundTo": binding,
            "runs": [
                {
                    "probeId": "visual-review",
                    "surfaceId": "homepage",
                    "state": "desktop",
                }
            ],
            "results": [],
        },
    )
    monkeypatch.setattr(cli, "_REPO_ROOT", repo)
    monkeypatch.setattr(cli, "_output_root", lambda: output.resolve())
    monkeypatch.setattr(cli, "_tool_version", lambda command: f"{command[0]} test")
    monkeypatch.setattr(cli, "_git_text", lambda *_: _REVISION)
    diff_result = SimpleNamespace(stdout=b"diff")
    monkeypatch.setattr(cli.subprocess, "run", lambda *_, **__: diff_result)
    monkeypatch.setattr(cli.platform, "platform", lambda: "test-platform")

    arguments = ["prepare-evidence"]
    for flag, value in [
        ("--config", config),
        ("--asset-catalog", assets),
        ("--requirement-catalog", requirements),
        ("--scope", scope),
        ("--run-results", runs),
        ("--visual-summary", summary),
        ("--output-root", output),
        ("--source-revision", _REVISION),
        ("--run-id", "run-test"),
        ("--campaign-id", "campaign-test"),
        ("--composed-at", "2026-12-10T00:00:00Z"),
    ]:
        arguments.extend((flag, str(value)))
    assert cli.main(arguments) == 0
    return repo, output


def _retained(output: Path) -> dict[str, dict[str, Any]]:
    return {
        name: json.loads((output / "retained" / name).read_text(encoding="utf-8"))
        for name in RETAINED_DOCUMENT_NAMES
    }


def test_given_valid_run_when_prepared_then_stages_bound_allowlist(
    prepared: tuple[Path, Path],
) -> None:
    # Arrange
    repo, output = prepared

    # Act
    documents = _retained(output)
    manifest = documents["accessibility-validation-manifest.json"]
    verify_validation_manifest(manifest)

    # Assert
    assert set(path.name for path in (output / "retained").iterdir()) == (
        RETAINED_DOCUMENT_NAMES
    )
    assert manifest["revision"]["sourceRevision"] == _REVISION
    assert manifest["revision"]["diffDigest"] == _DIFF_DIGEST
    assert manifest["commands"][0]["command"] == "runtime_a11y prepare-evidence"
    assert "pytest" not in manifest["commands"][0]["command"]
    bundle = output / "evidence-bundle.json"
    digest = hashlib.sha256(bundle.read_bytes()).hexdigest()
    assert manifest["commands"][0]["resultArtifactDigest"] == digest
    inventory = {
        item["path"]: item["sha256"] for item in manifest["generatedInventory"]
    }
    assert inventory[bundle.relative_to(repo).as_posix()] == digest
    required = RETAINED_DOCUMENT_NAMES | {
        "run-context.json",
        "state-proofs.json",
        "validation-input.json",
    }
    assert required <= {path.name for path in output.iterdir()}
    assert all(b"\r" not in (output / name).read_bytes() for name in required)

    for name, message in [
        ("composition-summary.json", "schema validation failed"),
        ("unexpected.json", "allowlist mismatch"),
    ]:
        documents = _retained(output)
        documents[name] = {}
        before = {
            path.name: path.read_bytes() for path in (output / "retained").iterdir()
        }
        with pytest.raises(ScriptError, match=message):
            stage_retained_documents(output, documents)
        assert {
            path.name: path.read_bytes() for path in (output / "retained").iterdir()
        } == before
