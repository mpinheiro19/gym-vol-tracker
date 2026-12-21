"""Opaque cursor of the pull (GET /sets/changes, ADR-0006).

A position in the order (server_updated_at, id). The id breaks ties, so no set is lost or
repeated when two of them share a server_updated_at at a page boundary. The app never reads
the cursor: it only sends back what the previous page returned.
"""

import base64
import binascii
from dataclasses import dataclass
from datetime import UTC, datetime

_VERSION = "v1"
# Range of the bigint primary key: an id outside it would fail in the query with a 500.
_MAX_ID = 2**63 - 1


class InvalidCursorError(ValueError):
    pass


@dataclass(frozen=True)
class Cursor:
    server_updated_at: datetime
    id: int


def encode_cursor(cursor: Cursor) -> str:
    stamp = cursor.server_updated_at.astimezone(UTC).isoformat(timespec="microseconds")
    raw = f"{_VERSION}|{stamp}|{cursor.id}".encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(value: str) -> Cursor:
    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode()
        version, stamp, set_id = raw.split("|")
        if version != _VERSION:
            raise InvalidCursorError(value)
        server_updated_at = datetime.fromisoformat(stamp)
        if server_updated_at.tzinfo is None:
            raise InvalidCursorError(value)
        cursor_id = int(set_id)
        if not 1 <= cursor_id <= _MAX_ID:
            raise InvalidCursorError(value)
        return Cursor(server_updated_at, cursor_id)
    except (binascii.Error, UnicodeDecodeError, ValueError) as exc:
        raise InvalidCursorError(value) from exc
