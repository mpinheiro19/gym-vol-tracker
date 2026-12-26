"""Trend classification of a muscle or an exercise (RF-D5, ADR-0019). Pure: no database."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

# Complete, non-deload weeks compared: the 2 most recent against the 2 before them.
WINDOW_WEEKS = 4
# Weeks of the window that need at least one valid set.
MIN_WEEKS_WITH_SETS = 2

TrendStatus = Literal["progressing", "stable", "regressing", "insufficient_data"]


@dataclass(frozen=True)
class WeekValue:
    # Fractional sets for a muscle, tonnage for an exercise (ADR-0004).
    value: Decimal
    # Not the same as value > 0: sets with no load have zero tonnage.
    has_sets: bool


@dataclass(frozen=True)
class Trend:
    status: TrendStatus
    # Exact change (0.05 is +5%); None without data or when the previous average is zero.
    change: Decimal | None = None
    # Averages per week of the two halves; None without data.
    previous_average: Decimal | None = None
    recent_average: Decimal | None = None
    # No valid set in the recent half. Always False without data.
    no_recent_sets: bool = False

    @property
    def change_percent(self) -> Decimal | None:
        """With one decimal place, cut toward zero: 4.96% shows as 4.9, never as the 5% it is
        below (plan P2)."""
        if self.change is None:
            return None
        # "+ 0" turns the -0 of a tiny decrease into 0.
        return Decimal(int(self.change * 1000)) / 10 + 0


INSUFFICIENT_DATA = Trend(status="insufficient_data")


def _average(weeks: Sequence[WeekValue]) -> Decimal:
    # Always 1 or 2 weeks, so the division is exact.
    return sum((week.value for week in weeks), Decimal(0)) / len(weeks)


def classify(weeks: Sequence[WeekValue], threshold_percent: int) -> Trend:
    """`weeks`: the window of the item, most recent first, already without deload weeks and
    without the weeks before its first valid set; weeks without sets are there, as zero."""
    if sum(week.has_sets for week in weeks) < MIN_WEEKS_WITH_SETS:
        return INSUFFICIENT_DATA
    # 1 + 1, 2 + 1 or 2 + 2 weeks.
    split = (len(weeks) + 1) // 2
    recent, previous = _average(weeks[:split]), _average(weeks[split:])
    if recent == previous == 0:
        return INSUFFICIENT_DATA

    difference = recent - previous
    # Compared without dividing, so the limit itself (exactly 5%) always counts.
    if difference * 100 >= threshold_percent * previous:
        status: TrendStatus = "progressing"
    elif difference * 100 <= -threshold_percent * previous:
        status = "regressing"
    else:
        status = "stable"
    return Trend(
        status=status,
        change=difference / previous if previous else None,
        previous_average=previous,
        recent_average=recent,
        no_recent_sets=not any(week.has_sets for week in weeks[:split]),
    )
