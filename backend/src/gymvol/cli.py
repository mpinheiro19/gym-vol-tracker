"""`gymvol-user`: create the single user and reset its password (there is no sign-up route)."""

import argparse
import getpass
import sys
from collections.abc import Callable, Sequence

from pydantic import BaseModel, ValidationError
from sqlalchemy import Engine, func, select, update
from sqlalchemy.exc import IntegrityError, OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from gymvol.db import get_engine
from gymvol.models import DEFAULT_TIMEZONE, RefreshToken, User
from gymvol.profile_rules import (
    BirthDate,
    Email,
    HeightCm,
    Name,
    Password,
    TimezoneName,
    WeightKg,
)
from gymvol.security import hash_password

EXIT_OK = 0
EXIT_DATA_ERROR = 1

InputFn = Callable[[str], str]


class CliError(Exception):
    pass


class NewUser(BaseModel):
    email: Email
    name: Name
    weight_kg: WeightKg
    height_cm: HeightCm | None = None
    birth_date: BirthDate | None = None
    timezone: TimezoneName = DEFAULT_TIMEZONE


class NewPassword(BaseModel):
    password: Password


def _describe(exc: ValidationError) -> str:
    lines = []
    for err in exc.errors():
        field = ".".join(str(part) for part in err["loc"]) or "value"
        lines.append(f"  {field}: {err['msg']}")
    return "invalid data:\n" + "\n".join(lines)


def _read_password(getpass_fn: InputFn) -> str:
    password = getpass_fn("Password: ")
    try:
        NewPassword(password=password)
    except ValidationError as exc:
        raise CliError(_describe(exc)) from exc
    if getpass_fn("Confirm password: ") != password:
        raise CliError("passwords do not match")
    return password


def _decimal_text(value: str | None) -> str | None:
    # Accept the Brazilian decimal comma ("72,5").
    return value.strip().replace(",", ".") if value is not None else None


def _find_user(session: Session, email: str) -> User | None:
    return session.scalars(select(User).where(User.email == email.strip().lower())).one_or_none()


def _create(
    args: argparse.Namespace, engine: Engine, input_fn: InputFn, getpass_fn: InputFn
) -> None:
    raw = {
        "email": args.email if args.email is not None else input_fn("E-mail: "),
        "name": args.name if args.name is not None else input_fn("Name: "),
        "weight_kg": _decimal_text(
            args.weight_kg if args.weight_kg is not None else input_fn("Weight (kg): ")
        ),
        "height_cm": _decimal_text(args.height_cm),
        "birth_date": args.birth_date,
    }
    if args.timezone is not None:
        raw["timezone"] = args.timezone
    try:
        new_user = NewUser.model_validate({k: v for k, v in raw.items() if v is not None})
    except ValidationError as exc:
        raise CliError(_describe(exc)) from exc

    with Session(engine) as session:
        if _find_user(session, new_user.email) is not None:
            raise CliError(f"a user with e-mail {new_user.email} already exists")
        password = _read_password(getpass_fn)
        session.add(User(**new_user.model_dump(), password_hash=hash_password(password)))
        try:
            session.commit()
        except IntegrityError as exc:
            raise CliError(f"a user with e-mail {new_user.email} already exists") from exc
    print(f"User {new_user.email} created.")


def _set_password(
    args: argparse.Namespace, engine: Engine, _: InputFn, getpass_fn: InputFn
) -> None:
    with Session(engine) as session:
        user = _find_user(session, args.email)
        if user is None:
            raise CliError(f"no user with e-mail {args.email.strip().lower()}")
        password = _read_password(getpass_fn)
        user.password_hash = hash_password(password)
        # A new password ends every existing session.
        session.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=func.now())
        )
        session.commit()
        print(f"Password updated for {user.email}; all sessions were signed out.")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="gymvol-user", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    create = commands.add_parser("create", help="create the user (asks for missing fields)")
    create.add_argument("--email")
    create.add_argument("--name")
    create.add_argument("--weight-kg")
    create.add_argument("--height-cm")
    create.add_argument("--birth-date", help="YYYY-MM-DD")
    create.add_argument("--timezone", help=f"IANA name (default: {DEFAULT_TIMEZONE})")
    create.set_defaults(handler=_create)

    set_password = commands.add_parser("set-password", help="reset the password of a user")
    set_password.add_argument("--email", required=True)
    set_password.set_defaults(handler=_set_password)
    return parser


def main(
    argv: Sequence[str] | None = None,
    *,
    engine: Engine | None = None,
    input_fn: InputFn = input,
    getpass_fn: InputFn = getpass.getpass,
) -> int:
    # argparse exits with code 2 on usage errors.
    args = _parser().parse_args(argv)
    try:
        args.handler(args, engine or get_engine(), input_fn, getpass_fn)
    except CliError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return EXIT_DATA_ERROR
    except ProgrammingError as exc:
        print(f"error: database not ready ({exc.orig}); run `make migrate`.", file=sys.stderr)
        return EXIT_DATA_ERROR
    except OperationalError as exc:
        print(f"error: cannot reach the database ({exc.orig}); run `make db-up`.", file=sys.stderr)
        return EXIT_DATA_ERROR
    return EXIT_OK


def run() -> None:
    sys.exit(main())
