"""Password hashing and token primitives. Pure functions: no I/O, no settings."""

import hashlib
import secrets
from datetime import datetime, timedelta
from functools import lru_cache

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

ACCESS_TOKEN_TYPE = "access"
_JWT_ALGORITHM = "HS256"

_hasher = PasswordHasher()  # Argon2id with the library defaults (ADR-0011)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


@lru_cache
def _dummy_hash() -> str:
    return _hasher.hash(secrets.token_urlsafe(32))


def burn_password_check(password: str) -> None:
    """Spend the same time as a real check, so login timing does not reveal unknown e-mails."""
    verify_password(_dummy_hash(), password)


class InvalidAccessTokenError(Exception):
    pass


def create_access_token(user_id: int, *, secret: str, now: datetime, ttl: timedelta) -> str:
    claims = {
        "sub": str(user_id),
        "type": ACCESS_TOKEN_TYPE,
        "iat": int(now.timestamp()),
        "exp": int((now + ttl).timestamp()),
    }
    return jwt.encode(claims, secret, algorithm=_JWT_ALGORITHM)


def decode_access_token(token: str, *, secret: str) -> int:
    """Return the user id of a valid access token, or raise InvalidAccessTokenError."""
    try:
        claims = jwt.decode(
            token,
            secret,
            algorithms=[_JWT_ALGORITHM],
            options={"require": ["sub", "iat", "exp", "type"]},
        )
    except jwt.InvalidTokenError as exc:
        raise InvalidAccessTokenError(str(exc)) from exc
    if claims["type"] != ACCESS_TOKEN_TYPE:
        raise InvalidAccessTokenError("not an access token")
    try:
        return int(claims["sub"])
    except ValueError as exc:
        raise InvalidAccessTokenError("invalid subject") from exc


def new_refresh_token() -> str:
    """Opaque refresh token (not a JWT); only its hash is stored."""
    return secrets.token_urlsafe(32)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
