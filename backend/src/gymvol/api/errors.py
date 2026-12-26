import datetime as dt
from typing import Any

from fastapi import HTTPException, status
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel

INVALID_CREDENTIALS = "invalid_credentials"
INVALID_TOKEN = "invalid_token"
TOO_MANY_ATTEMPTS = "too_many_attempts"


class ErrorResponse(BaseModel):
    """Error body with a stable machine-readable code."""

    detail: str


def error_responses(*codes: int) -> dict[int | str, dict[str, Any]]:
    return {code: {"model": ErrorResponse} for code in codes}


def invalid_token() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=INVALID_TOKEN,
        headers={"WWW-Authenticate": "Bearer"},
    )


def date_out_of_range(day: dt.date) -> RequestValidationError:
    """422 for a `date` at the edge of the calendar (e.g. 9999-12-31), too far to compute with."""
    return RequestValidationError(
        [
            {
                "type": "date_out_of_range",
                "loc": ("query", "date"),
                "msg": "date is out of the supported range",
                "input": day.isoformat(),
            }
        ]
    )


def invalid_week_start(day: dt.date, error_type: str, message: str) -> RequestValidationError:
    """422 for a `week_start` in the path that is not a week the user can mark."""
    return RequestValidationError(
        [
            {
                "type": error_type,
                "loc": ("path", "week_start"),
                "msg": message,
                "input": day.isoformat(),
            }
        ]
    )
