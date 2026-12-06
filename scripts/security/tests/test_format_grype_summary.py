#!/usr/bin/env python3
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

"""Unit tests for scripts/security/format_grype_summary.py."""

from __future__ import annotations

import io
import json
from pathlib import Path
import sys
import tempfile
from typing import Any
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import format_grype_summary as formatter  # noqa: E402


def _make_match(
    *,
    package: str = "demo-pkg",
    installed: str = "1.0.0",
    pkg_type: str = "npm",
    vuln_id: str = "GHSA-0001-0002-0003",
    severity: str = "High",
    risk: float = 10.0,
    fix_state: str = "fixed",
    fix_versions: list[str] | None = None,
    suggested_version: str | None = None,
) -> dict[str, Any]:
    """Build a minimal Grype v0.109.1 match object for testing."""
    versions = ["1.0.1"] if fix_versions is None and fix_state == "fixed" else (fix_versions or [])
    detail: dict[str, Any] = {"type": "exact-direct-match", "matcher": "javascript-matcher"}
    if suggested_version is not None:
        detail["fix"] = {"suggestedVersion": suggested_version}
    return {
        "vulnerability": {
            "id": vuln_id,
            "severity": severity,
            "risk": risk,
            "fix": {
                "versions": versions,
                "state": fix_state,
            },
        },
        "matchDetails": [detail],
        "artifact": {
            "name": package,
            "version": installed,
            "type": pkg_type,
        },
    }


def _make_document(
    matches: list[dict[str, Any]],
    *,
    fail_on_severity: str | None = "high",
    ignored_matches: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build a minimal Grype v0.109.1 JSON document."""
    config: dict[str, Any] = {}
    if fail_on_severity is not None:
        config["fail-on-severity"] = fail_on_severity
    doc: dict[str, Any] = {
        "matches": matches,
        "descriptor": {
            "name": "grype",
            "version": "0.109.1",
            "configuration": config,
        },
    }
    if ignored_matches is not None:
        doc["ignoredMatches"] = ignored_matches
    return doc


class TestFormatGrypeSummary(unittest.TestCase):
    """Behavioral tests for Grype summary and annotation formatting."""

    def _write_json(self, directory: str, payload: Any, name: str = "grype.json") -> Path:
        path = Path(directory) / name
        path.write_text(json.dumps(payload), encoding="utf-8")
        return path

    def test_given_exit_code_zero_when_rendering_then_passed_summary_and_no_annotation(self) -> None:
        # Arrange
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document([]))

            # Act
            summary = formatter.render_summary(report, "0")
            annotation = formatter.render_annotation(report, "0")

            # Assert
            self.assertEqual(summary, "- :white_check_mark: Grype: passed")
            self.assertEqual(annotation, "")

    def test_given_unset_exit_code_when_rendering_then_skipped_summary_and_no_annotation(self) -> None:
        # Arrange
        missing = Path("/nonexistent/grype-results.json")

        # Act
        summary = formatter.render_summary(missing, "")
        annotation = formatter.render_annotation(missing, "")

        # Assert
        self.assertIn("Grype: skipped", summary)
        self.assertEqual(annotation, "")

    def test_given_threshold_in_json_when_filtering_then_respects_config_and_excludes_ignored(self) -> None:
        # Arrange
        matches = [
            _make_match(package="crit-pkg", vuln_id="CVE-2026-0001", severity="Critical", risk=80.0),
            _make_match(package="high-pkg", vuln_id="CVE-2026-0002", severity="High", risk=40.0),
            _make_match(package="med-pkg", vuln_id="CVE-2026-0003", severity="Medium", risk=20.0),
            _make_match(package="low-pkg", vuln_id="CVE-2026-0004", severity="Low", risk=5.0),
        ]
        ignored = [
            _make_match(package="ignored-pkg", vuln_id="CVE-2026-9999", severity="Critical", risk=99.0)
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            high_report = self._write_json(
                tmpdir,
                _make_document(matches, fail_on_severity="high", ignored_matches=ignored),
                "high.json",
            )
            med_report = self._write_json(
                tmpdir,
                _make_document(matches, fail_on_severity="medium", ignored_matches=ignored),
                "med.json",
            )

            # Act
            high_summary = formatter.render_summary(high_report, "2")
            med_summary = formatter.render_summary(med_report, "2")

            # Assert
            self.assertIn("2 vulnerabilities found (1 Critical, 1 High; threshold: `high`)", high_summary)
            self.assertIn("`crit-pkg`", high_summary)
            self.assertIn("`high-pkg`", high_summary)
            self.assertNotIn("med-pkg", high_summary)
            self.assertNotIn("low-pkg", high_summary)
            self.assertNotIn("ignored-pkg", high_summary)

            self.assertIn("3 vulnerabilities found (1 Critical, 1 High, 1 Medium; threshold: `medium`)", med_summary)
            self.assertIn("`med-pkg`", med_summary)
            self.assertNotIn("low-pkg", med_summary)

    def test_given_missing_threshold_in_json_when_rendering_then_uses_labeled_default_fallback(self) -> None:
        # Arrange
        matches = [_make_match(package="fallback-pkg", severity="High")]
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document(matches, fail_on_severity=None))

            # Act
            summary = formatter.render_summary(report, "2", default_threshold="high")

            # Assert
            self.assertIn("threshold: `high (default fallback)`", summary)
            self.assertIn("#### Grype Findings (`>= high (default fallback)`)", summary)

    def test_given_duplicate_lockfile_matches_when_extracting_then_deduplicates_and_sorts_by_severity_and_risk(self) -> None:
        # Arrange
        matches = [
            _make_match(package="alpha", installed="1.0.0", pkg_type="rust-crate", vuln_id="RUSTSEC-1", severity="High", risk=12.0),
            _make_match(package="alpha", installed="1.0.0", pkg_type="rust-crate", vuln_id="RUSTSEC-1", severity="High", risk=35.0),
            _make_match(package="alpha", installed="1.0.0", pkg_type="rust-crate", vuln_id="RUSTSEC-1", severity="High", risk=20.0),
            _make_match(package="beta", installed="2.0.0", pkg_type="python", vuln_id="GHSA-2", severity="Critical", risk=50.0),
            _make_match(package="gamma", installed="3.0.0", pkg_type="npm", vuln_id="GHSA-3", severity="High", risk=60.0),
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document(matches))

            # Act
            summary = formatter.render_summary(report, "2")

            # Assert
            self.assertIn("3 vulnerabilities found (1 Critical, 2 High", summary)
            self.assertIn("`alpha` (x3)", summary)
            self.assertIn("(5 raw matches across lockfiles)", summary)
            self.assertLess(summary.index("`beta`"), summary.index("`gamma`"))
            self.assertLess(summary.index("`gamma`"), summary.index("`alpha`"))

    def test_given_more_than_top_n_and_long_values_when_rendering_then_caps_rows_and_cell_length(self) -> None:
        # Arrange
        long_pkg = "a" * 160
        matches = [
            _make_match(
                package=long_pkg if i == 0 else f"pkg-{i:02d}",
                vuln_id=f"CVE-2026-{i:04d}",
                severity="High",
                risk=float(100 - i),
            )
            for i in range(30)
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document(matches))

            # Act
            summary = formatter.render_summary(report, "2", top_n=25)
            annotation = formatter.render_annotation(report, "2", annotation_level="warning", soft_fail=True)

            # Assert
            table_rows = [line for line in summary.splitlines() if line.startswith("| `")]
            self.assertEqual(len(table_rows), 25)
            self.assertIn("Showing top 25 of 30 unique findings (5 more omitted)", summary)
            self.assertIn("`security-scan-results`", summary)
            first_pkg_cell = table_rows[0].split("|")[2].strip()
            self.assertTrue(first_pkg_cell.startswith("`") and first_pkg_cell.endswith("`"))
            self.assertLessEqual(len(first_pkg_cell.strip("`")), 120)
            self.assertEqual(len(annotation.splitlines()), 1)

    def test_given_varied_fix_states_when_extracting_then_formats_suggested_list_wontfix_and_unfixed(self) -> None:
        # Arrange
        matches = [
            _make_match(
                package="suggested",
                vuln_id="CVE-1",
                fix_state="fixed",
                fix_versions=["1.2.0", "2.0.0"],
                suggested_version="1.2.0",
            ),
            _make_match(
                package="many-fixes",
                vuln_id="CVE-2",
                fix_state="fixed",
                fix_versions=["1.2.3-rc1", "2.3.4-beta2", "3.4.5-final", "4.5.6-patch1"],
            ),
            _make_match(package="wontfix", vuln_id="CVE-3", fix_state="wont-fix", fix_versions=[]),
            _make_match(package="unfixed", vuln_id="CVE-4", fix_state="not-fixed", fix_versions=[]),
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document(matches))

            # Act
            summary = formatter.render_summary(report, "2")

            # Assert
            self.assertIn("| `suggested` | `1.0.0` | `1.2.0` |", summary)
            self.assertIn("| `many-fixes` | `1.0.0` | `1.2.3-rc1, 2.3.4-beta2, ...` |", summary)
            self.assertIn("| `wontfix` | `1.0.0` | `(won't fix)` |", summary)
            self.assertIn("| `unfixed` | `1.0.0` | `-` |", summary)

    def test_given_untrusted_characters_when_rendering_then_sanitizes_markdown_and_annotation(self) -> None:
        # Arrange
        matches = [
            _make_match(
                package="evil|pkg`[x](https://x)\n<script>alert(1)</script>%0A",
                installed="1.0\r\n|2",
                vuln_id="GHSA-evil|id`100%",
                severity="Critical",
                fix_versions=["2.0|`fix"],
            )
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document(matches))

            # Act
            summary = formatter.render_summary(report, "2")
            annotation = formatter.render_annotation(report, "2", annotation_level="error")

            # Assert
            data_rows = [line for line in summary.splitlines() if line.startswith("| `Critical`")]
            self.assertEqual(len(data_rows), 1)
            row = data_rows[0]
            # Unescaped pipe separators should be exactly 7 for 6 columns.
            unescaped_pipes = len([i for i in range(len(row)) if row[i] == "|" and (i == 0 or row[i - 1] != "\\")])
            self.assertEqual(unescaped_pipes, 7)
            self.assertNotIn("\r", summary)
            # Annotation must stay single-line and percent-escape '%'.
            self.assertEqual(len(annotation.splitlines()), 1)
            self.assertTrue(annotation.startswith("::error title=Grype vulnerabilities found::"))
            self.assertIn("%250A", annotation)
            self.assertIn("100%25", annotation)

    def test_given_scanner_error_exit_code_when_rendering_then_reports_scan_error_distinct_from_findings(self) -> None:
        # Arrange
        missing = Path("/nonexistent/grype-results.json")

        # Act
        summary = formatter.render_summary(missing, "1", soft_fail=True)
        warning_ann = formatter.render_annotation(missing, "1", annotation_level="warning")
        error_ann = formatter.render_annotation(missing, "1", annotation_level="error")

        # Assert
        self.assertIn(":x: Grype: scan error (exit code `1`", summary)
        self.assertTrue(warning_ann.startswith("::warning title=Grype scan error::"))
        self.assertTrue(error_ann.startswith("::error title=Grype scan error::"))

    def test_given_missing_or_corrupt_or_unexpected_json_on_exit_2_when_running_cli_then_exits_zero_with_fallback(self) -> None:
        # Arrange
        with tempfile.TemporaryDirectory() as tmpdir:
            missing = Path(tmpdir) / "missing.json"
            corrupt = Path(tmpdir) / "corrupt.json"
            corrupt.write_text("{not valid json", encoding="utf-8")
            list_root = self._write_json(tmpdir, ["unexpected-list"], "list.json")
            weird_matches = self._write_json(
                tmpdir,
                {"matches": ["bad-item", None, {"vulnerability": None, "artifact": None}]},
                "weird.json",
            )

            for path in (missing, corrupt, list_root, weird_matches):
                for mode in ("summary", "annotation"):
                    stdout = io.StringIO()
                    stderr = io.StringIO()
                    # Act
                    with patch.object(sys, "stdout", stdout), patch.object(sys, "stderr", stderr):
                        rc = formatter.main(
                            [
                                "--mode",
                                mode,
                                "--input",
                                str(path),
                                "--exit-code",
                                "2",
                                "--annotation-level",
                                "warning",
                                "--soft-fail",
                            ]
                        )

                    # Assert
                    self.assertEqual(rc, 0)
                    self.assertTrue(stdout.getvalue().strip())
                    if mode == "annotation":
                        self.assertEqual(len(stdout.getvalue().strip().splitlines()), 1)

    def test_given_soft_fail_vs_hard_fail_when_rendering_annotation_then_aligns_level_and_message(self) -> None:
        # Arrange
        matches = [_make_match(package="requests", installed="2.31.0", pkg_type="python", vuln_id="GHSA-abcd", severity="High")]
        with tempfile.TemporaryDirectory() as tmpdir:
            report = self._write_json(tmpdir, _make_document(matches))

            # Act
            soft_summary = formatter.render_summary(report, "2", soft_fail=True)
            hard_summary = formatter.render_summary(report, "2", soft_fail=False)
            soft_ann = formatter.render_annotation(report, "2", annotation_level="warning", soft_fail=True)
            hard_ann = formatter.render_annotation(report, "2", annotation_level="error", soft_fail=False)

            # Assert
            self.assertTrue(soft_summary.startswith("- :warning: Grype: 1 vulnerability found"))
            self.assertIn("grype-soft-fail", soft_summary)
            self.assertTrue(hard_summary.startswith("- :x: Grype: 1 vulnerability found"))
            self.assertNotIn("grype-soft-fail", hard_summary)
            self.assertTrue(soft_ann.startswith("::warning title=Grype vulnerabilities found::"))
            self.assertIn("grype-soft-fail enabled", soft_ann)
            self.assertTrue(hard_ann.startswith("::error title=Grype vulnerabilities found::"))
            self.assertNotIn("grype-soft-fail enabled", hard_ann)

    def test_given_unexpected_runtime_error_when_running_cli_then_exits_zero_with_fallback(self) -> None:
        # Arrange
        for mode in ("summary", "annotation"):
            stdout = io.StringIO()
            stderr = io.StringIO()
            target = "render_summary" if mode == "summary" else "render_annotation"

            # Act
            with (
                patch.object(formatter, target, side_effect=RuntimeError("boom")),
                patch.object(sys, "stdout", stdout),
                patch.object(sys, "stderr", stderr),
            ):
                rc = formatter.main(
                    [
                        "--mode",
                        mode,
                        "--input",
                        "security-results/grype-results.json",
                        "--exit-code",
                        "2",
                        "--annotation-level",
                        "warning",
                    ]
                )

            # Assert
            self.assertEqual(rc, 0)
            self.assertIn("unexpected error: boom", stderr.getvalue())
            self.assertTrue(stdout.getvalue().strip())


if __name__ == "__main__":
    unittest.main()
