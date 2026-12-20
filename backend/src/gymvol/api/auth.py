from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, insert, select, update
from sqlalchemy.orm import Session

from gymvol.api.deps import AppSettings, CurrentUser, DbSession, jwt_secret
from gymvol.api.errors import (
    INVALID_CREDENTIALS,
    TOO_MANY_ATTEMPTS,
    error_responses,
    invalid_token,
)
from gymvol.config import Settings
from gymvol.models import RefreshToken, User
from gymvol.profile_rules import PASSWORD_MAX_LENGTH
from gymvol.rate_limit import LoginRateLimiter, get_login_limiter
from gymvol.security import (
    burn_password_check,
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    password_needs_rehash,
    verify_password,
)

# No auth: the only ways to obtain tokens.
public_router = APIRouter(prefix="/auth", tags=["auth"])
# Mounted under the protected router (gymvol.api.routing), which requires an access token.
protected_router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str = Field(max_length=320)
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(max_length=256)


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int = Field(description="Access token lifetime in seconds")
    refresh_expires_in: int = Field(description="Refresh token lifetime in seconds")


def _issue_tokens(session: Session, user_id: int, settings: Settings, now: datetime) -> TokenPair:
    access_ttl = timedelta(minutes=settings.access_token_ttl_minutes)
    refresh_ttl = timedelta(days=settings.refresh_token_ttl_days)
    refresh_token = new_refresh_token()
    session.execute(
        insert(RefreshToken).values(
            user_id=user_id,
            token_hash=hash_refresh_token(refresh_token),
            expires_at=now + refresh_ttl,
        )
    )
    return TokenPair(
        access_token=create_access_token(
            user_id, secret=jwt_secret(settings), now=now, ttl=access_ttl
        ),
        refresh_token=refresh_token,
        expires_in=int(access_ttl.total_seconds()),
        refresh_expires_in=int(refresh_ttl.total_seconds()),
    )


def _invalid_credentials() -> HTTPException:
    # Same body for an unknown e-mail and a wrong password.
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=INVALID_CREDENTIALS)


@public_router.post(
    "/login",
    operation_id="login",
    response_model=TokenPair,
    responses=error_responses(401, 429),
)
def login(
    body: LoginRequest,
    session: DbSession,
    settings: AppSettings,
    limiter: Annotated[LoginRateLimiter, Depends(get_login_limiter)],
) -> TokenPair:
    email = body.email.strip().lower()
    # Counted before the password is checked: a blocked e-mail gets 429 even with the right
    # password, and concurrent attempts cannot slip past the limit.
    retry_after = limiter.begin_attempt(email)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=TOO_MANY_ATTEMPTS,
            headers={"Retry-After": str(retry_after)},
        )

    try:
        user = session.scalars(select(User).where(User.email == email)).one_or_none()
        if user is None:
            burn_password_check(body.password)
            password_ok = False
        else:
            password_ok = verify_password(user.password_hash, body.password)
    except Exception:
        # No verdict on the password (e.g. database down): do not count it towards the block.
        limiter.cancel_attempt(email)
        raise
    if user is None or not password_ok:
        raise _invalid_credentials()

    limiter.reset(email)
    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    now = datetime.now(UTC)
    # Housekeeping: every rotation leaves a revoked row behind.
    session.execute(
        delete(RefreshToken).where(RefreshToken.user_id == user.id, RefreshToken.expires_at < now)
    )
    tokens = _issue_tokens(session, user.id, settings, now)
    session.commit()
    return tokens


@public_router.post(
    "/refresh",
    operation_id="refreshTokens",
    response_model=TokenPair,
    responses=error_responses(401),
)
def refresh_tokens(body: RefreshRequest, session: DbSession, settings: AppSettings) -> TokenPair:
    now = datetime.now(UTC)
    # Atomic rotation: of two concurrent requests with the same token, only one gets a new pair.
    user_id = session.scalar(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(body.refresh_token),
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .values(revoked_at=now)
        .returning(RefreshToken.user_id)
    )
    if user_id is None:
        session.rollback()
        raise invalid_token()
    tokens = _issue_tokens(session, user_id, settings, now)
    session.commit()
    return tokens


@protected_router.post(
    "/logout",
    operation_id="logout",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=error_responses(401),
)
def logout(body: RefreshRequest, user: CurrentUser, session: DbSession) -> Response:
    # Idempotent: an unknown or already revoked token is not an error. Other sessions stay.
    session.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(body.refresh_token),
            RefreshToken.user_id == user.id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
    )
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
