from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import Engine, func, insert, select
from sqlalchemy.orm import Session

from gymvol.cli import main
from gymvol.models import RefreshToken, User
from gymvol.security import verify_password

PASSWORD = "correct horse battery"


def _answers(*values: str):
    queue: Iterator[str] = iter(values)
    return lambda _prompt: next(queue)


def _create(engine: Engine, *argv: str, inputs=(), passwords=(PASSWORD, PASSWORD)) -> int:
    return main(
        ["create", *argv],
        engine=engine,
        input_fn=_answers(*inputs),
        getpass_fn=_answers(*passwords),
    )


def _user_count(engine: Engine) -> int:
    with Session(engine) as session:
        return session.scalar(select(func.count()).select_from(User))


def test_create_prompts_and_stores_argon2_hash(db_engine: Engine) -> None:
    code = _create(db_engine, inputs=("Dono@Example.COM", "Dono", "72,5"))

    assert code == 0
    with Session(db_engine) as session:
        user = session.scalars(select(User)).one()
    assert user.email == "dono@example.com"
    assert user.name == "Dono"
    assert str(user.weight_kg) == "72.50"
    assert user.trend_threshold_percent == 5
    assert user.timezone == "America/Sao_Paulo"
    assert user.password_hash.startswith("$argon2id$")
    assert PASSWORD not in user.password_hash
    assert verify_password(user.password_hash, PASSWORD)


def test_create_with_all_flags(db_engine: Engine) -> None:
    code = _create(
        db_engine,
        *("--email", "a@example.com", "--name", "A", "--weight-kg", "80"),
        *("--height-cm", "180.5", "--birth-date", "1990-05-01", "--timezone", "Europe/Lisbon"),
    )

    assert code == 0
    with Session(db_engine) as session:
        user = session.scalars(select(User)).one()
    assert (str(user.height_cm), user.birth_date.isoformat(), user.timezone) == (
        "180.5",
        "1990-05-01",
        "Europe/Lisbon",
    )


@pytest.mark.parametrize(
    ("inputs", "passwords", "message"),
    [
        (("a@example.com", "A", "500"), (PASSWORD, PASSWORD), "weight_kg"),
        (("a@example.com", "", "80"), (PASSWORD, PASSWORD), "name"),
        (("not-an-email", "A", "80"), (PASSWORD, PASSWORD), "email"),
        (("a@example.com", "A", "80"), ("short", "short"), "password"),
        (("a@example.com", "A", "80"), (PASSWORD, PASSWORD + "x"), "do not match"),
    ],
)
def test_create_rejects_invalid_data_without_writing(
    db_engine: Engine,
    capsys: pytest.CaptureFixture[str],
    inputs: tuple[str, ...],
    passwords: tuple[str, ...],
    message: str,
) -> None:
    code = _create(db_engine, inputs=inputs, passwords=passwords)

    assert code == 1
    assert message in capsys.readouterr().err
    assert _user_count(db_engine) == 0


def test_create_rejects_duplicate_email_in_any_case(
    db_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    assert _create(db_engine, inputs=("dono@example.com", "Dono", "70")) == 0

    code = _create(db_engine, inputs=("DONO@example.com", "Outro", "80"))

    assert code == 1
    assert "already exists" in capsys.readouterr().err
    assert _user_count(db_engine) == 1


def test_create_without_migrations_points_to_make_migrate(
    test_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    missing = test_engine.execution_options(schema_translate_map={None: "no_such_schema"})

    code = _create(missing, inputs=("a@example.com", "A", "80"))

    assert code == 1
    assert "make migrate" in capsys.readouterr().err


def test_usage_error_exits_with_2() -> None:
    with pytest.raises(SystemExit) as exc_info:
        main(["create", "--unknown"])
    assert exc_info.value.code == 2


def test_set_password_changes_hash_and_revokes_sessions(db_engine: Engine) -> None:
    assert _create(db_engine, inputs=("dono@example.com", "Dono", "70")) == 0
    with Session(db_engine) as session:
        user_id = session.scalar(select(User.id))
        session.execute(
            insert(RefreshToken).values(
                user_id=user_id,
                token_hash="a" * 64,
                expires_at=datetime.now(UTC) + timedelta(days=1),
            )
        )
        session.commit()

    new_password = "another long password"
    code = main(
        ["set-password", "--email", "DONO@example.com"],
        engine=db_engine,
        getpass_fn=_answers(new_password, new_password),
    )

    assert code == 0
    with Session(db_engine) as session:
        user = session.scalars(select(User)).one()
        revoked = session.scalars(select(RefreshToken.revoked_at)).all()
    assert verify_password(user.password_hash, new_password)
    assert not verify_password(user.password_hash, PASSWORD)
    assert all(value is not None for value in revoked)


def test_set_password_for_unknown_user_fails(
    db_engine: Engine, capsys: pytest.CaptureFixture[str]
) -> None:
    code = main(["set-password", "--email", "nobody@example.com"], engine=db_engine)

    assert code == 1
    assert "no user" in capsys.readouterr().err
