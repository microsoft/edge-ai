# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

"""Uniform output containment across every runtime CLI subcommand."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

import runtime_a11y.__main__ as cli
from runtime_a11y import _intent as intent
from runtime_a11y._errors import EXIT_USAGE

_FIXTURES = Path(__file__).resolve().parent / "fixtures"
_RECORD = _FIXTURES / "design-intent/valid-repo/design-intent/valid-surface.intent.yaml"
_RESULTS = _FIXTURES / "design-intent/valid-repo/harness-results.json"
_MATRIX = _FIXTURES / "aria-at-modal-dialog-matrix.json"
_DIGEST = "a" * 64


@pytest.fixture(autouse=True)
def repo_root(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    monkeypatch.setattr(cli, "_REPO_ROOT", tmp_path)
    return tmp_path


def _config(tmp_path: Path) -> Path:
    path = tmp_path / "inputs" / "a11y-runtime.config.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            {
                "baseUrl": "http://127.0.0.1:3001",
                "serveMode": "off",
                "surfaces": [
                    {
                        "id": "home",
                        "route": "/edge-ai/",
                        "states": [{"state": "default"}],
                    }
                ],
                "visualReview": {
                    "enabled": True,
                    "operatorConfirmedNoPersonalData": True,
                },
                "calibration": {"journeys": [{"id": "alpha"}]},
            }
        ),
        encoding="utf-8",
    )
    return path


def _manifest_input(tmp_path: Path) -> Path:
    path = tmp_path / "inputs" / "manifest-input.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(
            {
                "revision": {
                    "sourceRevision": "b" * 40,
                    "diffDigest": _DIGEST,
                    "tracked": True,
                },
                "environment": {
                    "operatingSystem": "Linux test image",
                    "toolVersions": {"node": "24.19.0", "python": "3.12.0"},
                },
                "commands": [
                    {
                        "commandId": "runtime-contracts",
                        "command": "node --test",
                        "workingDirectory": ".",
                        "status": "passed",
                        "resultArtifactDigest": _DIGEST,
                    }
                ],
                "generatedInventory": [],
                "untrackedDeliverables": [],
                "assistiveTechnologySample": {
                    "advisory": True,
                    "journeys": ["screen-reader-integrity"],
                    "boundary": "Advisory only",
                },
            }
        ),
        encoding="utf-8",
    )
    return path


def _argv(name: str, tmp_path: Path) -> list[str]:
    outside_file = str(tmp_path / "outside" / "result.json")
    outside_dir = str(tmp_path / "outside" / "run")
    inside = str(tmp_path / "docs" / "docusaurus" / "a11y-output" / "ok.json")
    config = str(_config(tmp_path))
    commands = {
        "run-all": ["run-all", "--config", config, "--out", outside_file],
        "probe": ["probe", "probe-axe", "--config", config, "--out", outside_file],
        "render-artifacts": [
            "render-artifacts",
            "--matrix",
            str(_MATRIX),
            "--output-dir",
            outside_dir,
            "--repo-slug",
            "microsoft/edge-ai",
        ],
        "run-at-plan": [
            "run-at-plan",
            "--matrix",
            str(_MATRIX),
            "--list",
            "--out",
            outside_file,
        ],
        "compose-evidence": [
            "compose-evidence",
            "--asset-catalog",
            config,
            "--requirement-catalog",
            config,
            "--scope",
            config,
            "--run-context",
            config,
            "--state-proofs",
            config,
            "--out",
            outside_file,
        ],
        "emit-validation-manifest-out": [
            "emit-validation-manifest",
            "--input",
            str(_manifest_input(tmp_path)),
            "--out",
            outside_file,
            "--schema-report",
            inside,
        ],
        "emit-validation-manifest-report": [
            "emit-validation-manifest",
            "--input",
            str(_manifest_input(tmp_path)),
            "--out",
            inside,
            "--schema-report",
            outside_file,
        ],
        "project-intent": [
            "project-intent",
            "--record",
            str(_RECORD),
            "--out",
            outside_file,
        ],
        "verify-intent": [
            "verify-intent",
            "--record",
            str(_RECORD),
            "--results",
            str(_RESULTS),
            "--out",
            outside_file,
        ],
        "capture-visual-review-run-root": [
            "capture-visual-review",
            "--config",
            config,
            "--run-root",
            outside_dir,
        ],
        "capture-visual-review-out": [
            "capture-visual-review",
            "--config",
            config,
            "--out",
            outside_file,
        ],
        "run-calibration-run-root": [
            "run-calibration",
            "--config",
            config,
            "--prerequisite-only",
            "--run-root",
            outside_dir,
        ],
        "run-calibration-out": [
            "run-calibration",
            "--config",
            config,
            "--prerequisite-only",
            "--out",
            outside_file,
        ],
        "prepare-evidence": [
            "prepare-evidence",
            "--config",
            config,
            "--asset-catalog",
            config,
            "--requirement-catalog",
            config,
            "--scope",
            config,
            "--run-results",
            config,
            "--visual-summary",
            config,
            "--output-root",
            outside_dir,
        ],
    }
    return commands[name]


@pytest.mark.parametrize(
    "name",
    [
        "run-all",
        "probe",
        "render-artifacts",
        "run-at-plan",
        "compose-evidence",
        "emit-validation-manifest-out",
        "emit-validation-manifest-report",
        "project-intent",
        "verify-intent",
        "capture-visual-review-run-root",
        "capture-visual-review-out",
        "run-calibration-run-root",
        "run-calibration-out",
        "prepare-evidence",
    ],
)
def test_given_output_outside_output_root_when_running_then_rejects_before_work(
    name: str,
    tmp_path: Path,
    mocker,
    capsys: pytest.CaptureFixture[str],
) -> None:
    # Arrange
    mocker.patch.object(
        cli,
        "run",
        return_value={"tool": "runtime_a11y", "runs": [], "results": []},
    )
    mocker.patch.object(
        cli, "_run_prerequisite_probe", return_value={"ok": True, "reason": "ready"}
    )
    mocker.patch.object(cli, "_require_harness_dependencies")
    capture = mocker.patch.object(cli, "_run_visual_review_capture")
    mocker.patch.object(
        intent,
        "_write_verification_artifact",
        side_effect=lambda _record, destination, document: Path(destination),
    )

    # Act
    exit_code = cli.main(_argv(name, tmp_path))

    # Assert
    assert exit_code == EXIT_USAGE
    assert "a11y-output" in capsys.readouterr().err
    assert not (tmp_path / "outside").exists()
    capture.assert_not_called()


def test_output_root_is_the_docs_site_a11y_output_folder(tmp_path: Path) -> None:
    assert (
        cli._output_root()
        == (tmp_path / "docs" / "docusaurus" / "a11y-output").resolve()
    )


def test_given_no_run_root_when_resolving_calibration_root_then_it_is_contained(
    tmp_path: Path,
) -> None:
    run_root = Path(
        str(cli._resolve_calibration_run_root(SimpleNamespace(run_root=None, out=None)))
    )

    assert run_root.is_relative_to(cli._output_root() / "calibration")


def test_given_no_out_when_verifying_intent_then_artifact_lands_in_output_root(
    tmp_path: Path, mocker
) -> None:
    written: list[Path] = []

    def capture(*args: object, **kwargs: object) -> Path:
        destination = Path(str(kwargs.get("destination", args[1])))
        written.append(destination)
        return destination

    mocker.patch.object(intent, "_write_verification_artifact", side_effect=capture)

    cli.main(["verify-intent", "--record", str(_RECORD), "--results", str(_RESULTS)])

    assert written
    assert written[0].resolve().is_relative_to(cli._output_root())
