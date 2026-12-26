"""ISO weeks as calendar dates: the Monday stands for the week."""

from datetime import date, timedelta

WEEK = timedelta(days=7)


def week_start(day: date) -> date:
    """Monday of the ISO week of `day`."""
    return day - timedelta(days=day.weekday())


def week_end(start: date) -> date:
    """Sunday of the week that starts on `start`."""
    return start + timedelta(days=6)
