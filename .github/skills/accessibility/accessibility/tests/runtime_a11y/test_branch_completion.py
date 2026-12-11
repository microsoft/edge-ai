# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

from __future__ import annotations

from typing import Any

import pytest

from runtime_a11y._config import assert_target_allowed
from runtime_a11y._errors import ScriptError
from runtime_a11y.matrix._merge import merge_updates
from runtime_a11y.matrix._model import CandidateUpdate, Cell, Criterion, Matrix, Surface


def _cell(**kwargs: Any) -> Cell:
    base = dict(criterionId="1.1.1", surfaceId="web", state="default")
    base.update(kwargs)
    return Cell(**base)


def _matrix(cell: Cell) -> Matrix:
    return Matrix(
        criteria=[Criterion(id="1.1.1", framework="wcag-22", title="Name")],
        surfaces=[Surface(id="web", name="Web", platform="web", states=["default"])],
        cells=[cell],
    )


# --- merge normalization / no-op path --------------------------------------


def test_merge_unknown_status_and_missing_dates_do_not_replace() -> None:
    matrix = _matrix(_cell(status="bogus", verifiedByMethod="static-source"))

    merged = merge_updates(
        matrix,
        [
            CandidateUpdate(
                criterionId="1.1.1",
                surfaceId="web",
                state="default",
                status="bogus",
                method="static-source",
            )
        ],
    )

    assert merged.cells[0].status == "bogus"
    assert merged.cells[0].verifiedByMethod == "static-source"


# --- model serialization ---------------------------------------------------


def test_model_to_dict_serializes_matrix() -> None:
    matrix = Matrix(
        criteria=[
            Criterion(
                id="1.1.1",
                framework="wcag-22",
                title="Name",
                adequateMethods={"axe-auto"},
            )
        ],
        surfaces=[Surface(id="web", name="Web", platform="web", states=["default"])],
        cells=[
            _cell(
                status="pass",
                requiredMethods={"axe-auto"},
                adequateMethods={"axe-auto"},
            )
        ],
    )

    payload = matrix.to_dict()

    assert payload["criteria"][0]["adequateMethods"] == ["axe-auto"]
    assert payload["surfaces"][0]["states"] == ["default"]
    assert payload["cells"][0]["requiredMethods"] == ["axe-auto"]


# --- config route-glob allowlist entries -----------------------------------


def test_assert_target_allowed_ignores_route_glob_allowlist_entries() -> None:
    # A "/path" allowlist entry authorizes a route, not a host, so it is skipped.
    with pytest.raises(ScriptError):
        assert_target_allowed(
            {"baseUrl": "https://evil.example.net", "allowlist": ["/docs/*"]}
        )
