from typing import Any

from fastapi import HTTPException, status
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
