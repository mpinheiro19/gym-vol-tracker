from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from gymvol.api.errors import invalid_token
from gymvol.config import Settings, get_settings
from gymvol.db import get_session
from gymvol.models import User
from gymvol.security import InvalidAccessTokenError, decode_access_token

_bearer = HTTPBearer(auto_error=False)

DbSession = Annotated[Session, Depends(get_session)]
AppSettings = Annotated[Settings, Depends(get_settings)]


def jwt_secret(settings: Settings) -> str:
    if settings.jwt_secret is None:  # startup already refuses this; keep the type checker honest
        raise RuntimeError("JWT_SECRET is not configured")
    return settings.jwt_secret.get_secret_value()


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: DbSession,
    settings: AppSettings,
) -> User:
    if credentials is None:
        raise invalid_token()
    try:
        user_id = decode_access_token(credentials.credentials, secret=jwt_secret(settings))
    except InvalidAccessTokenError:
        raise invalid_token() from None
    user = session.get(User, user_id)
    if user is None:
        raise invalid_token()
    return user


# Every query of a protected route filters by this user's id.
CurrentUser = Annotated[User, Depends(get_current_user)]
