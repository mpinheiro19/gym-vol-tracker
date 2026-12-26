"""The classification rule on its own (RF-D5, ADR-0019)."""

from decimal import Decimal

import pytest

from gymvol.metrics.trend import INSUFFICIENT_DATA, WeekValue, classify


def _classify(*values: float | str, threshold: int = 5):
    """Values per week, oldest first, as in the spec."""
    weeks = [WeekValue(Decimal(str(v)), has_sets=Decimal(str(v)) > 0) for v in values]
    return classify(weeks[::-1], threshold)


# The table of the spec, without the deload row (test_metrics_trend.py): the window is built
# before this rule. Only the last 4 weeks of the last row are in the window.
SPEC_TABLE = [
    ([10], "insufficient_data", None),
    ([10, 9], "regressing", -10),
    ([10, 12, 10], "progressing", 10),
    ([10, 10, 11, 10.5], "progressing", 7.5),
    ([10, 10, 10, 11], "progressing", 5),
    ([10, 10, 10, 10.5], "stable", 2.5),
    ([10, 10, 10, 9], "regressing", -5),
    ([10, 10, 10, 10], "stable", 0),
    ([10, 10, 0, 0], "regressing", -100),
    ([10, 0, 0, 0], "insufficient_data", None),
    ([0, 0, 10, 10], "progressing", None),
]


@pytest.mark.parametrize(("values", "status", "percent"), SPEC_TABLE)
def test_table_of_the_spec(values: list[float], status: str, percent: float | None) -> None:
    trend = _classify(*values)

    assert trend.status == status
    assert trend.change_percent == (None if percent is None else Decimal(str(percent)))


def test_without_weeks() -> None:
    assert _classify() == INSUFFICIENT_DATA


def test_averages_of_each_half() -> None:
    assert [
        (t.previous_average, t.recent_average)
        for t in (_classify(10, 9), _classify(10, 12, 9), _classify(10, 11, 12, 13))
    ] == [(10, 9), (10, Decimal("10.5")), (Decimal("10.5"), Decimal("12.5"))]


def test_a_larger_threshold() -> None:
    assert _classify(10, 10, 11, 10.5, threshold=10).status == "stable"
    assert _classify(10, 11, threshold=10).status == "progressing"
    assert _classify(10, 9, threshold=10).status == "regressing"
    assert _classify(10, "9.01", threshold=10).status == "stable"


@pytest.mark.parametrize(
    ("recent", "status", "percent"),
    [
        ("104.96", "stable", "4.9"),
        ("95.04", "stable", "-4.9"),
        ("105", "progressing", "5"),
        ("95", "regressing", "-5"),
        ("104.99999", "stable", "4.9"),
    ],
)
def test_the_percent_never_rounds_past_the_threshold(
    recent: str, status: str, percent: str
) -> None:
    trend = _classify(100, recent)

    assert (trend.status, trend.change_percent) == (status, Decimal(percent))


def test_a_tiny_decrease_is_not_minus_zero() -> None:
    trend = _classify(100, "99.99")

    assert trend.status == "stable"
    assert str(float(trend.change_percent)) == "0.0"


def test_sets_without_load_are_data_with_a_zero_value() -> None:
    zero = WeekValue(Decimal(0), has_sets=True)
    some = WeekValue(Decimal(100), has_sets=True)
    none = WeekValue(Decimal(0), has_sets=False)

    assert classify([zero, zero], 5) == INSUFFICIENT_DATA
    assert (classify([some, zero], 5).status, classify([some, zero], 5).change) == (
        "progressing",
        None,
    )
    # Zero tonnage, but trained: not "no sets".
    assert classify([zero, some], 5).no_recent_sets is False
    assert classify([none, none, some, some], 5).no_recent_sets is True
