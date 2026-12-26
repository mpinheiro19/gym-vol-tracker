from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, field_validator

from gymvol.api.deps import CurrentUser, DbSession
from gymvol.api.errors import error_responses
from gymvol.models import User
from gymvol.profile_rules import (
    BirthDate,
    HeightCm,
    Name,
    TimezoneName,
    TrendThresholdPercent,
    WeightKg,
)

# Mounted under the protected router (gymvol.api.routing).
router = APIRouter(prefix="/profile", tags=["profile"])


class Profile(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Read only. The app ties the data kept on the device to this user (slice 004).
    id: int
    email: str
    name: str
    weight_kg: WeightKg
    height_cm: HeightCm | None
    birth_date: date | None
    timezone: str
    # Same threshold for muscles and exercises (RF-D5, ADR-0019).
    trend_threshold_percent: TrendThresholdPercent


class ProfileUpdate(BaseModel):
    """Partial update: omitted fields keep their value; null clears height and birth date."""

    model_config = ConfigDict(extra="forbid")

    name: Name | None = None
    weight_kg: WeightKg | None = None
    height_cm: HeightCm | None = None
    birth_date: BirthDate | None = None
    timezone: TimezoneName | None = None
    trend_threshold_percent: TrendThresholdPercent | None = None

    @field_validator("name", "weight_kg", "timezone", "trend_threshold_percent")
    @classmethod
    def _not_null(cls, value: object) -> object:
        # Runs only for values that were sent: an explicit null is refused.
        if value is None:
            raise ValueError("cannot be null")
        return value


def _profile(user: User) -> Profile:
    return Profile.model_validate(user)


@router.get("", operation_id="getProfile", response_model=Profile, responses=error_responses(401))
def get_profile(user: CurrentUser) -> Profile:
    return _profile(user)


@router.patch(
    "", operation_id="updateProfile", response_model=Profile, responses=error_responses(401)
)
def update_profile(body: ProfileUpdate, user: CurrentUser, session: DbSession) -> Profile:
    # The body is fully validated before this runs, so nothing is written partially.
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    session.commit()
    session.refresh(user)
    return _profile(user)
