# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

"""Prepare, validate, and stage one accessibility evidence run."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from runtime_a11y._atomic import atomic_write_bytes
from runtime_a11y._errors import EXIT_AUTOMATED_INCOMPLETE, EXIT_USAGE, ScriptError
from runtime_a11y.evidence_bundle import canonical_json, compose_evidence
from runtime_a11y.evidence_bundle._validate import verify_artifacts
from runtime_a11y.validation_manifest import (
    RETAINED_DOCUMENT_NAMES,
    build_schema_validation_report,
    build_validation_manifest,
    stage_retained_documents,
    verify_validation_manifest,
)


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ScriptError(
            f"Unable to read evidence input {path}: {exc}", EXIT_USAGE
        ) from exc


def _write_json(path: Path, document: Any) -> Path:
    return atomic_write_bytes(path, canonical_json(document).encode("utf-8"))


def _sha256(path: Path) -> str:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError as exc:
        raise ScriptError(
            f"Unable to digest evidence input {path}: {exc}", EXIT_USAGE
        ) from exc


def _digest_paths(paths: list[Path]) -> str:
    content = b""
    try:
        for path in paths:
            content += path.name.encode() + b"\0" + path.read_bytes() + b"\0"
    except OSError as exc:
        raise ScriptError(
            f"Unable to digest evidence inputs: {exc}", EXIT_USAGE
        ) from exc
    return hashlib.sha256(content).hexdigest()


def _run_context(
    *,
    docs_dir: Path,
    package_dir: Path,
    config_path: Path,
    mapping_paths: list[Path],
    source_revision: str,
    run_id: str,
    campaign_id: str,
    composed_at: str,
    environment_class: str,
    operating_system: str,
    browser: str,
    source_binding: dict[str, str],
) -> dict[str, Any]:
    return {
        "schemaVersion": "1.0.0",
        "runId": run_id,
        "campaignId": campaign_id,
        "composedAt": composed_at,
        **source_binding,
        "lockfileDigest": _digest_paths([docs_dir / "package-lock.json"]),
        "toolDigest": _digest_paths([docs_dir / "package.json"]),
        "harnessDigest": _sha256(package_dir / "uv.lock"),
        "mappingDigest": _digest_paths(mapping_paths),
        "environment": {
            "class": environment_class,
            "operatingSystem": operating_system,
            "browser": browser,
            "locale": "en-US",
            "viewport": "1440x900",
            "inputModes": ["keyboard"],
        },
    }


def _state_proofs(
    assets: dict[str, Any], run_results: dict[str, Any], run_id: str
) -> list[dict[str, Any]]:
    reached = {
        (run.get("surfaceId"), run.get("state")) for run in run_results.get("runs", [])
    }
    proofs = []
    for journey in assets["journeys"]:
        proved = (journey["surfaceId"], journey["state"]) in reached
        proofs.append(
            {
                "schemaVersion": "1.0.0",
                "proofId": f"proof-{journey['journeyId']}",
                "runId": run_id,
                "journeyId": journey["journeyId"],
                "fixtureId": journey["fixtureId"],
                "state": journey["state"],
                "status": "PROVED" if proved else "UNRESOLVED",
                "expected": (
                    "Production route reached in the declared interaction state"
                ),
                "observed": (
                    "Runtime run reached the route"
                    if proved
                    else "Runtime run did not reach the route"
                ),
                "steps": [{"action": "navigate"}, {"action": "assert"}],
                "artifactIds": [],
            }
        )
    return proofs


def _composition_summary(bundle: dict[str, Any]) -> dict[str, Any]:
    completeness = bundle["scopeCompleteness"]
    classification = (
        "complete"
        if completeness["automatedCollection"] == "complete"
        and completeness["reviewerEvidence"] in {"not-required", "complete"}
        else "incomplete"
    )
    return {
        "classification": classification,
        "bundleDigest": bundle["bundleDigest"],
        "runId": bundle["runManifest"]["runId"],
        "scopeCompleteness": completeness,
        "nonAttestation": bundle["nonAttestation"],
    }


def _inventory(repo_root: Path, output_root: Path) -> list[dict[str, str]]:
    excluded = (RETAINED_DOCUMENT_NAMES - {"evidence-bundle.json"}) | {
        "validation-input.json",
    }
    return [
        {
            "path": path.relative_to(repo_root).as_posix(),
            "sha256": _sha256(path),
        }
        for path in sorted(output_root.rglob("*.json"))
        if path.name not in excluded and "retained" not in path.parts
    ]


def prepare_evidence(
    *,
    repo_root: Path,
    package_dir: Path,
    docs_dir: Path,
    output_root: Path,
    config_path: Path,
    asset_catalog_path: Path,
    requirement_catalog_path: Path,
    scope_path: Path,
    run_results_path: Path,
    visual_manifest_paths: list[Path],
    source_revision: str,
    diff_digest: str,
    branch: str,
    run_id: str,
    campaign_id: str,
    composed_at: str,
    environment_class: str,
    operating_system: str,
    browser: str,
    tool_versions: dict[str, str],
    tracked: bool,
    source_binding: dict[str, str],
) -> dict[str, Any]:
    """Build, validate, and retain one complete accessibility evidence run."""
    assets = _read_json(asset_catalog_path)
    requirements = _read_json(requirement_catalog_path)
    scope = _read_json(scope_path)
    run_results = _read_json(run_results_path)
    visual_sources = [_read_json(path) for path in visual_manifest_paths]
    run_context = _run_context(
        docs_dir=docs_dir,
        package_dir=package_dir,
        config_path=config_path,
        mapping_paths=[asset_catalog_path, requirement_catalog_path, scope_path],
        source_revision=source_revision,
        run_id=run_id,
        campaign_id=campaign_id,
        composed_at=composed_at,
        environment_class=environment_class,
        operating_system=operating_system,
        browser=browser,
        source_binding=source_binding,
    )
    state_proofs = _state_proofs(assets, run_results, run_id)
    output_root.mkdir(parents=True, exist_ok=True)
    _write_json(output_root / "run-context.json", run_context)
    _write_json(output_root / "state-proofs.json", state_proofs)
    bundle = compose_evidence(
        asset_catalog=assets,
        requirement_catalog=requirements,
        scope=scope,
        run_context=run_context,
        sources=[run_results, *visual_sources],
        state_proofs=state_proofs,
    )
    for path, document in zip(visual_manifest_paths, visual_sources, strict=True):
        artifacts = []
        for entries in document["artifacts"].values():
            artifacts.extend(entries if isinstance(entries, list) else [entries])
        verify_artifacts(artifacts, path.parent)
    bundle_path = _write_json(output_root / "evidence-bundle.json", bundle)
    if bundle["scopeCompleteness"]["automatedCollection"] != "complete":
        return {"exitCode": EXIT_AUTOMATED_INCOMPLETE, "bundle": bundle, "staged": None}

    validation_input = {
        "revision": {
            "sourceRevision": source_revision,
            "diffDigest": diff_digest,
            "tracked": tracked,
            "branch": branch,
        },
        "environment": {
            "operatingSystem": operating_system,
            "toolVersions": dict(sorted(tool_versions.items())),
        },
        "commands": [
            {
                "commandId": "runtime-accessibility",
                "command": "runtime_a11y prepare-evidence",
                "workingDirectory": ".",
                "status": "passed",
                "resultArtifactDigest": _sha256(bundle_path),
            }
        ],
        "generatedInventory": _inventory(repo_root, output_root),
        "untrackedDeliverables": [],
        "assistiveTechnologySample": {
            "advisory": True,
            "journeys": [
                "search-keyboard-reachability",
                "search-status-announcement",
            ],
            "boundary": (
                "Real NVDA is a local Windows lane; Linux CI never treats "
                "scripted or virtual screen-reader evidence as a human run."
            ),
        },
    }
    _write_json(output_root / "validation-input.json", validation_input)
    manifest = build_validation_manifest(
        revision=validation_input["revision"],
        environment=validation_input["environment"],
        commands=validation_input["commands"],
        generated_inventory=validation_input["generatedInventory"],
        untracked_deliverables=validation_input["untrackedDeliverables"],
        assistive_technology_sample=validation_input["assistiveTechnologySample"],
    )
    verify_validation_manifest(manifest)
    manifest_path = _write_json(
        output_root / "accessibility-validation-manifest.json", manifest
    )
    report = build_schema_validation_report(
        [
            {
                "path": manifest_path.relative_to(repo_root).as_posix(),
                "schema": "validation-manifest.schema.json",
            }
        ]
    )
    documents = {
        "evidence-bundle.json": bundle,
        "composition-summary.json": _composition_summary(bundle),
        "accessibility-validation-manifest.json": manifest,
        "schema-validation-report.json": report,
    }
    _write_json(output_root / "schema-validation-report.json", report)
    _write_json(
        output_root / "composition-summary.json",
        documents["composition-summary.json"],
    )
    retained = stage_retained_documents(output_root, documents)
    return {"exitCode": 0, "bundle": bundle, "staged": retained}
