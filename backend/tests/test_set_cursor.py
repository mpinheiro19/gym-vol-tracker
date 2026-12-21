import base64
from datetime import UTC, datetime, timedelta, timezone

import pytest

from gymvol.sets.cursor import Cursor, InvalidCursorError, decode_cursor, encode_cursor


def test_round_trip_keeps_microseconds_and_moves_to_utc() -> None:
    local = datetime(2026, 12, 20, 9, 30, 1, 123456, tzinfo=timezone(timedelta(hours=-3)))

    decoded = decode_cursor(encode_cursor(Cursor(local, 42)))

    assert decoded == Cursor(datetime(2026, 12, 20, 12, 30, 1, 123456, tzinfo=UTC), 42)
    assert decoded.server_updated_at.tzinfo == UTC


def test_cursor_is_url_safe() -> None:
    value = encode_cursor(Cursor(datetime(2026, 1, 1, tzinfo=UTC), 1))

    assert all(c.isalnum() or c in "-_" for c in value)


def _b64(raw: str) -> str:
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


@pytest.mark.parametrize(
    "value",
    [
        "",
        "xyz",
        "%%%",
        _b64("something else"),
        _b64("v2|2026-01-01T00:00:00+00:00|1"),
        _b64("v1|not a date|1"),
        _b64("v1|2026-01-01T00:00:00|1"),
        _b64("v1|2026-01-01T00:00:00+00:00|one"),
        _b64("v1|2026-01-01T00:00:00+00:00|1|2"),
        _b64("v1|2026-01-01T00:00:00+00:00|0"),
        _b64("v1|2026-01-01T00:00:00+00:00|-1"),
        _b64(f"v1|2026-01-01T00:00:00+00:00|{2**63}"),
        _b64("v1|2026-01-01T00:00:00+00:00|99999999999999999999"),
        base64.urlsafe_b64encode(b"\xff\xfe").decode(),
    ],
)
def test_invalid_cursors(value: str) -> None:
    with pytest.raises(InvalidCursorError):
        decode_cursor(value)


def test_largest_bigint_id_is_accepted() -> None:
    value = encode_cursor(Cursor(datetime(2026, 1, 1, tzinfo=UTC), 2**63 - 1))

    assert decode_cursor(value).id == 2**63 - 1
