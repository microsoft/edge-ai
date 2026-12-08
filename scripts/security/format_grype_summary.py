#!/usr/bin/env python3
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

"""Format Grype JSON reports into GitHub Actions job summaries and annotations.

Reads a Grype JSON report (v0.109.1 document schema) alongside the Grype exit
code to emit either:
  - a bounded, sanitized Markdown job-summary section (``--mode summary``), or
  - a single enforcement-aligned workflow annotation (``--mode annotation``).

Usage:
    python3 scripts/security/format_grype_summary.py \
      --mode summary \
      --input security-results/grype-results.json \
      --exit-code 2 \
      --soft-fail
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import re
import sys
from typing import Any

EXIT_SUCCESS = 0
MAX_CELL_LEN = 120
MAX_FIX_LIST_LEN = 30
DEFAULT_TOP_N = 25
DEFAULT_THRESHOLD = "high"

SEVERITY_RANK: dict[str, int] = {
    "unknown": 0,
    "negligible": 1,
    "low": 2,
    "medium": 3,
    "high": 4,
    "critical": 5,
}

SEVERITY_DISPLAY_ORDER: tuple[str, ...] = (
    "Critical",
    "High",
    "Medium",
    "Low",
    "Negligible",
    "Unknown",
)

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]+")
_WHITESPACE_RE = re.compile(r"\s+")


@dataclass
class Finding:
    """Deduplicated Grype vulnerability finding ready for presentation."""

    severity: str
    severity_rank: int
    package: str
    installed: str
    fixed_in: str
    package_type: str
    vuln_id: str
    risk: float
    occurrences: int = 1


def _strip_control_chars(value: str) -> str:
    """Collapse control characters and runs of whitespace into single spaces."""
    cleaned = _CONTROL_CHAR_RE.sub(" ", value)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def _truncate(value: str, max_len: int = MAX_CELL_LEN) -> str:
    """Truncate a string to at most ``max_len`` characters."""
    if max_len < 4:
        return value[:max_len]
    if len(value) <= max_len:
        return value
    return f"{value[: max_len - 3]}..."


def _format_code_cell(value: str, max_len: int = MAX_CELL_LEN) -> str:
    """Sanitize untrusted metadata as a safe GFM inline code table cell."""
    cleaned = _strip_control_chars(value)
    if not cleaned:
        cleaned = "-"
    # Neutralize backticks before framing in a single-backtick code span, and
    # escape pipes so untrusted values cannot split Markdown table columns.
    cleaned = cleaned.replace("`", "'").replace("|", "\\|")
    if max_len >= 4 and len(cleaned) > max_len:
        prefix = cleaned[: max_len - 3]
        if prefix.endswith("\\"):
            prefix = prefix[:-1]
        cleaned = f"{prefix}..."
    elif len(cleaned) > max_len:
        cleaned = cleaned[:max_len]
    return f"`{cleaned}`"


def _escape_workflow_command_value(value: str) -> str:
    """Escape a GitHub Actions workflow command message to stay single-line and safe."""
    cleaned = _strip_control_chars(value)
    return cleaned.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def _parse_float(value: Any) -> float:
    """Parse a numeric risk score, defaulting to 0.0 when absent or invalid."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _normalize_severity(raw: Any) -> tuple[str, int]:
    """Normalize a Grype severity string into (display_name, rank)."""
    text = _strip_control_chars(str(raw or ""))
    key = text.lower()
    rank = SEVERITY_RANK.get(key, 0)
    for display in SEVERITY_DISPLAY_ORDER:
        if display.lower() == key:
            return display, rank
    return "Unknown", 0


def _format_fix(match: dict[str, Any]) -> str:
    """Extract a concise fix string matching Grype table presenter conventions."""
    vuln = match.get("vulnerability")
    fix = vuln.get("fix") if isinstance(vuln, dict) else None
    if not isinstance(fix, dict):
        fix = {}

    state = _strip_control_chars(str(fix.get("state") or "")).lower()
    if state == "wont-fix":
        return "(won't fix)"

    details = match.get("matchDetails")
    if isinstance(details, list):
        for detail in details:
            if not isinstance(detail, dict):
                continue
            detail_fix = detail.get("fix")
            if isinstance(detail_fix, dict):
                suggested = _strip_control_chars(
                    str(detail_fix.get("suggestedVersion") or "")
                )
                if suggested:
                    return suggested

    raw_versions = fix.get("versions")
    versions: list[str] = []
    if isinstance(raw_versions, list):
        seen: set[str] = set()
        for item in raw_versions:
            ver = _strip_control_chars(str(item or ""))
            if ver and ver not in seen:
                seen.add(ver)
                versions.append(ver)

    if not versions:
        return "-"

    joined = ", ".join(versions)
    if len(joined) <= MAX_FIX_LIST_LEN or len(versions) == 1:
        return joined

    packed: list[str] = []
    char_count = 0
    for ver in versions:
        added_len = len(ver) + (2 if packed else 0)
        if packed and char_count + added_len > MAX_FIX_LIST_LEN:
            break
        packed.append(ver)
        char_count += added_len
    return f"{', '.join(packed)}, ..."


def resolve_threshold(
    doc: dict[str, Any], default_threshold: str = DEFAULT_THRESHOLD
) -> tuple[str, bool]:
    """Resolve the active severity threshold from Grype JSON or fallback default.

    Args:
        doc: Parsed Grype JSON report dictionary.
        default_threshold: Fallback threshold when JSON config omits it.

    Returns:
        Tuple of ``(threshold_lowercase, used_fallback)``.
    """
    descriptor = doc.get("descriptor")
    config = descriptor.get("configuration") if isinstance(descriptor, dict) else None
    raw = config.get("fail-on-severity") if isinstance(config, dict) else None
    if isinstance(raw, str):
        candidate = raw.strip().lower()
        if candidate in SEVERITY_RANK and candidate != "unknown":
            return candidate, False

    fallback = default_threshold.strip().lower()
    if fallback not in SEVERITY_RANK or fallback == "unknown":
        fallback = DEFAULT_THRESHOLD
    return fallback, True


def extract_findings(
    doc: dict[str, Any], threshold: str
) -> tuple[list[Finding], int]:
    """Filter active matches to ``>= threshold``, deduplicate, and sort.

    Reads only ``doc["matches"]`` so ``ignoredMatches`` stay excluded.

    Args:
        doc: Parsed Grype JSON document.
        threshold: Lowercase severity threshold (for example, ``"high"``).

    Returns:
        Tuple of ``(sorted_unique_findings, raw_threshold_match_count)``.
    """
    matches = doc.get("matches")
    if not isinstance(matches, list):
        return [], 0

    threshold_rank = SEVERITY_RANK.get(threshold.lower(), SEVERITY_RANK["high"])
    deduped: dict[tuple[str, str, str, str], Finding] = {}
    raw_count = 0

    for item in matches:
        if not isinstance(item, dict):
            continue
        vuln = item.get("vulnerability")
        artifact = item.get("artifact")
        if not isinstance(vuln, dict) or not isinstance(artifact, dict):
            continue

        severity_display, severity_rank = _normalize_severity(vuln.get("severity"))
        if severity_rank < threshold_rank:
            continue

        raw_count += 1
        package = _strip_control_chars(str(artifact.get("name") or "")) or "unknown"
        installed = _strip_control_chars(str(artifact.get("version") or "")) or "-"
        pkg_type = _strip_control_chars(str(artifact.get("type") or "")) or "-"
        vuln_id = _strip_control_chars(str(vuln.get("id") or "")) or "unknown"
        fixed_in = _format_fix(item)
        risk = _parse_float(vuln.get("risk"))

        key = (package, installed, pkg_type, vuln_id)
        existing = deduped.get(key)
        if existing is None:
            deduped[key] = Finding(
                severity=severity_display,
                severity_rank=severity_rank,
                package=package,
                installed=installed,
                fixed_in=fixed_in,
                package_type=pkg_type,
                vuln_id=vuln_id,
                risk=risk,
                occurrences=1,
            )
        else:
            existing.occurrences += 1
            if severity_rank > existing.severity_rank:
                existing.severity = severity_display
                existing.severity_rank = severity_rank
            if risk > existing.risk:
                existing.risk = risk
            if existing.fixed_in == "-" and fixed_in != "-":
                existing.fixed_in = fixed_in

    ordered = sorted(
        deduped.values(),
        key=lambda f: (
            -f.severity_rank,
            -f.risk,
            f.package.lower(),
            f.installed,
            f.vuln_id,
        ),
    )
    return ordered, raw_count


def _format_severity_breakdown(findings: list[Finding]) -> str:
    """Format a compact severity count breakdown (e.g., ``1 Critical, 3 High``)."""
    counts: dict[str, int] = {}
    for finding in findings:
        counts[finding.severity] = counts.get(finding.severity, 0) + 1
    parts = [
        f"{counts[level]} {level}"
        for level in SEVERITY_DISPLAY_ORDER
        if counts.get(level, 0) > 0
    ]
    return ", ".join(parts)


def _load_grype_json(input_path: Path) -> dict[str, Any]:
    """Load and validate a Grype JSON report root object."""
    raw_text = input_path.read_text(encoding="utf-8")
    if not raw_text.strip():
        raise ValueError("Grype JSON report is empty")
    parsed = json.loads(raw_text)
    if not isinstance(parsed, dict):
        raise ValueError("Grype JSON report root must be a JSON object")
    return parsed


def render_summary(
    input_path: Path,
    exit_code_raw: str,
    *,
    top_n: int = DEFAULT_TOP_N,
    default_threshold: str = DEFAULT_THRESHOLD,
    soft_fail: bool = False,
) -> str:
    """Render the Markdown Grype section for ``$GITHUB_STEP_SUMMARY``."""
    stripped_code = exit_code_raw.strip()
    if not stripped_code:
        return "- :warning: Grype: skipped (did not run)"

    try:
        exit_code = int(stripped_code)
    except ValueError:
        safe_code = _format_code_cell(stripped_code)
        return (
            f"- :x: Grype: scan error (exit code {safe_code}; "
            "see workflow logs and `security-results/grype-results.txt`)"
        )

    if exit_code == 0:
        return "- :white_check_mark: Grype: passed"

    if exit_code != 2:
        return (
            f"- :x: Grype: scan error (exit code `{exit_code}`; "
            "see workflow logs and `security-results/grype-results.txt`)"
        )

    icon = ":warning:" if soft_fail else ":x:"
    soft_note = "; grype-soft-fail" if soft_fail else ""

    try:
        doc = _load_grype_json(input_path)
    except Exception as exc:  # noqa: BLE001 - intentional fail-safe boundary
        print(
            f"format_grype_summary: unable to read {input_path}: {exc}",
            file=sys.stderr,
        )
        return (
            f"- {icon} Grype: vulnerabilities found (unable to parse JSON report"
            f"{soft_note}; see `security-results/grype-results.txt` in the "
            "`security-scan-results` artifact)"
        )

    threshold, used_fallback = resolve_threshold(doc, default_threshold)
    threshold_label = (
        f"{threshold} (default fallback)" if used_fallback else threshold
    )
    findings, raw_count = extract_findings(doc, threshold)

    if not findings:
        return (
            f"- {icon} Grype: vulnerabilities found (threshold: `{threshold_label}`"
            f"{soft_note}; no threshold-matching entries found in JSON report — "
            "see `security-results/grype-results.txt` in the "
            "`security-scan-results` artifact)"
        )

    total_unique = len(findings)
    breakdown = _format_severity_breakdown(findings)
    noun = "vulnerability" if total_unique == 1 else "vulnerabilities"
    lines: list[str] = [
        (
            f"- {icon} Grype: {total_unique} {noun} found "
            f"({breakdown}; threshold: `{threshold_label}`{soft_note})"
        ),
        "",
        f"#### Grype Findings (`>= {threshold_label}`)",
        "",
        "| Severity | Package | Installed | Fixed In | Type | Vulnerability |",
        "| --- | --- | --- | --- | --- | --- |",
    ]

    display_limit = max(1, top_n)
    for finding in findings[:display_limit]:
        pkg_cell = _format_code_cell(finding.package)
        if finding.occurrences > 1:
            pkg_cell = f"{pkg_cell} (x{finding.occurrences})"
        lines.append(
            "| "
            f"{_format_code_cell(finding.severity)} | "
            f"{pkg_cell} | "
            f"{_format_code_cell(finding.installed)} | "
            f"{_format_code_cell(finding.fixed_in)} | "
            f"{_format_code_cell(finding.package_type)} | "
            f"{_format_code_cell(finding.vuln_id)} |"
        )

    lines.append("")
    if total_unique > display_limit:
        remaining = total_unique - display_limit
        match_note = (
            f" ({raw_count} raw matches across lockfiles)"
            if raw_count != total_unique
            else ""
        )
        lines.append(
            f"Showing top {display_limit} of {total_unique} unique findings "
            f"({remaining} more omitted){match_note}. Full results are in the "
            "`security-scan-results` artifact (`security-results/grype-results.txt`, "
            "`security-results/grype-results.json`)."
        )
    else:
        match_note = (
            f" ({raw_count} raw matches across lockfiles)"
            if raw_count != total_unique
            else ""
        )
        lines.append(
            f"Showing all {total_unique} unique findings{match_note}. Full output "
            "is in the `security-scan-results` artifact "
            "(`security-results/grype-results.txt`, "
            "`security-results/grype-results.json`)."
        )

    return "\n".join(lines)


def render_annotation(
    input_path: Path,
    exit_code_raw: str,
    *,
    annotation_level: str = "warning",
    default_threshold: str = DEFAULT_THRESHOLD,
    soft_fail: bool = False,
) -> str:
    """Render a single sanitized GitHub Actions workflow annotation, or empty string."""
    stripped_code = exit_code_raw.strip()
    if not stripped_code:
        return ""

    level = "error" if annotation_level == "error" else "warning"

    try:
        exit_code = int(stripped_code)
    except ValueError:
        msg = _escape_workflow_command_value(
            f"Grype failed with exit code {stripped_code} "
            "(scanner/DB/config error, not vulnerability threshold). See workflow logs."
        )
        return f"::{level} title=Grype scan error::{msg}"

    if exit_code == 0:
        return ""

    if exit_code != 2:
        msg = _escape_workflow_command_value(
            f"Grype failed with exit code {exit_code} "
            "(scanner/DB/config error, not vulnerability threshold). See workflow logs."
        )
        return f"::{level} title=Grype scan error::{msg}"

    soft_suffix = (
        " (grype-soft-fail enabled, Gitleaks/Secretlint remain enforced)"
        if soft_fail
        else ""
    )

    try:
        doc = _load_grype_json(input_path)
    except Exception as exc:  # noqa: BLE001 - intentional fail-safe boundary
        print(
            f"format_grype_summary: unable to read {input_path}: {exc}",
            file=sys.stderr,
        )
        msg = _escape_workflow_command_value(
            "Grype vulnerabilities found (unable to parse JSON report; "
            f"see security-results/grype-results.txt in security-scan-results){soft_suffix}"
        )
        return f"::{level} title=Grype vulnerabilities found::{msg}"

    threshold, used_fallback = resolve_threshold(doc, default_threshold)
    threshold_label = (
        f"{threshold} (default fallback)" if used_fallback else threshold
    )
    findings, _ = extract_findings(doc, threshold)

    if not findings:
        msg = _escape_workflow_command_value(
            f"Grype vulnerabilities found (>= {threshold_label}; "
            f"see security-results/grype-results.txt){soft_suffix}"
        )
        return f"::{level} title=Grype vulnerabilities found::{msg}"

    top = findings[0]
    breakdown = _format_severity_breakdown(findings)
    noun = "vulnerability" if len(findings) == 1 else "vulnerabilities"
    top_pkg = _truncate(top.package, max_len=60)
    top_ver = _truncate(top.installed, max_len=40)
    top_fix = _truncate(top.fixed_in, max_len=40)
    top_id = _truncate(top.vuln_id, max_len=40)
    msg = _escape_workflow_command_value(
        f"{len(findings)} {noun} >= {threshold_label} ({breakdown}); "
        f"top: {top_pkg}@{top_ver} ({top_id}, {top.severity}, fix: {top_fix}). "
        f"See Job Summary for full table.{soft_suffix}"
    )
    return f"::{level} title=Grype vulnerabilities found::{msg}"


def create_parser() -> argparse.ArgumentParser:
    """Create and configure the CLI argument parser."""
    parser = argparse.ArgumentParser(
        description="Format Grype JSON output for GitHub Actions summaries and annotations."
    )
    parser.add_argument(
        "--mode",
        choices=("summary", "annotation"),
        required=True,
        help="Output mode: Markdown step summary or single workflow annotation.",
    )
    parser.add_argument(
        "--input",
        type=Path,
        required=True,
        help="Path to the Grype JSON report file.",
    )
    parser.add_argument(
        "--exit-code",
        default="",
        help="Grype process exit code string (empty when step did not run).",
    )
    parser.add_argument(
        "--top-n",
        type=int,
        default=DEFAULT_TOP_N,
        help="Maximum number of deduplicated rows to display in the summary table.",
    )
    parser.add_argument(
        "--default-threshold",
        default=DEFAULT_THRESHOLD,
        help="Fallback severity threshold when JSON configuration omits fail-on-severity.",
    )
    parser.add_argument(
        "--annotation-level",
        choices=("warning", "error"),
        default="warning",
        help="GitHub Actions workflow command level for --mode annotation.",
    )
    parser.add_argument(
        "--soft-fail",
        action="store_true",
        help="Indicate soft-fail enforcement in rendered summary/annotation text.",
    )
    return parser


def run(args: argparse.Namespace) -> int:
    """Execute formatting with top-level error containment so CI summaries stay safe."""
    try:
        if args.mode == "summary":
            output = render_summary(
                args.input,
                args.exit_code,
                top_n=args.top_n,
                default_threshold=args.default_threshold,
                soft_fail=args.soft_fail,
            )
        else:
            output = render_annotation(
                args.input,
                args.exit_code,
                annotation_level=args.annotation_level,
                default_threshold=args.default_threshold,
                soft_fail=args.soft_fail,
            )
    except Exception as exc:  # noqa: BLE001 - intentional fail-safe boundary
        print(f"format_grype_summary: unexpected error: {exc}", file=sys.stderr)
        if args.mode == "summary":
            output = (
                "- :warning: Grype: unable to format summary "
                "(see workflow logs and `security-results/grype-results.txt`)"
            )
        else:
            level = "error" if args.annotation_level == "error" else "warning"
            output = (
                f"::{level} title=Grype summary formatting error::"
                "Unable to format Grype findings; see workflow logs and "
                "security-results/grype-results.txt."
            )

    if output:
        print(output)
    return EXIT_SUCCESS


def main(argv: list[str] | None = None) -> int:
    """CLI entry point."""
    parser = create_parser()
    args = parser.parse_args(argv)
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
