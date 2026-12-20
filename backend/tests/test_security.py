from datetime import UTC, datetime, timedelta

import jwt
import pytest

from gymvol.security import (
    InvalidAccessTokenError,
    burn_password_check,
    create_access_token,
    decode_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)

SECRET = "s" * 32
TTL = timedelta(minutes=15)


def test_password_hash_is_argon2id_and_verifies() -> None:
    password_hash = hash_password("correct horse battery")

    assert password_hash.startswith("$argon2id$")
    assert "correct horse battery" not in password_hash
    assert verify_password(password_hash, "correct horse battery")
    assert not verify_password(password_hash, "wrong password!!")
    assert not verify_password("not-a-hash", "correct horse battery")


def test_burn_password_check_does_not_raise() -> None:
    burn_password_check("anything")


def test_access_token_round_trip_and_lifetime() -> None:
    now = datetime.now(UTC)
    token = create_access_token(42, secret=SECRET, now=now, ttl=TTL)

    assert decode_access_token(token, secret=SECRET) == 42
    claims = jwt.decode(token, SECRET, algorithms=["HS256"])
    assert claims["exp"] - claims["iat"] == 900
    assert claims["type"] == "access"


def test_expired_access_token_is_rejected() -> None:
    past = datetime.now(UTC) - timedelta(hours=1)
    token = create_access_token(42, secret=SECRET, now=past, ttl=TTL)

    with pytest.raises(InvalidAccessTokenError):
        decode_access_token(token, secret=SECRET)


def test_access_token_with_another_secret_is_rejected() -> None:
    token = create_access_token(42, secret="o" * 32, now=datetime.now(UTC), ttl=TTL)

    with pytest.raises(InvalidAccessTokenError):
        decode_access_token(token, secret=SECRET)


@pytest.mark.parametrize(
    "claims",
    [
        {"sub": "42", "type": "refresh"},
        {"sub": "abc", "type": "access"},
        {"sub": "42"},
    ],
)
def test_access_token_with_wrong_claims_is_rejected(claims: dict[str, str]) -> None:
    now = datetime.now(UTC)
    full = {**claims, "iat": int(now.timestamp()), "exp": int((now + TTL).timestamp())}
    token = jwt.encode(full, SECRET, algorithm="HS256")

    with pytest.raises(InvalidAccessTokenError):
        decode_access_token(token, secret=SECRET)


def test_unsigned_or_malformed_tokens_are_rejected() -> None:
    now = datetime.now(UTC)
    claims = {"sub": "42", "type": "access", "iat": int(now.timestamp()), "exp": 2**40}
    unsigned = jwt.encode(claims, None, algorithm="none")

    for token in [unsigned, "not-a-jwt", ""]:
        with pytest.raises(InvalidAccessTokenError):
            decode_access_token(token, secret=SECRET)


def test_refresh_tokens_are_random_and_hashed() -> None:
    first, second = new_refresh_token(), new_refresh_token()

    assert first != second
    assert len(hash_refresh_token(first)) == 64
    assert hash_refresh_token(first) == hash_refresh_token(first)
    assert hash_refresh_token(first) != first
