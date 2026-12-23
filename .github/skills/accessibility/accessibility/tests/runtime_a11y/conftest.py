# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT
"""Shared fixtures for the runtime accessibility tests."""

from __future__ import annotations

import secrets
import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest

import runtime_a11y.__main__ as cli


@pytest.fixture()
def output_root_at_tmp(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    """Treat the test's temporary directory as the harness output root.

    Command tests write their outputs beneath tmp_path. Containment itself is
    covered by test_output_containment.py against the real output root.
    """
    monkeypatch.setattr(cli, "_output_root", lambda: tmp_path.resolve())
    return tmp_path


@pytest.fixture()
def repository_output_dir() -> Iterator[Path]:
    """Yield a unique directory beneath the real harness output root.

    Subprocess tests run the CLI against the actual repository root, so their
    outputs must sit inside docs/docusaurus/a11y-output. The directory is
    removed afterwards.
    """
    directory = cli._output_root() / "pytest" / secrets.token_hex(8)
    directory.mkdir(parents=True)
    try:
        yield directory
    finally:
        shutil.rmtree(directory, ignore_errors=True)
