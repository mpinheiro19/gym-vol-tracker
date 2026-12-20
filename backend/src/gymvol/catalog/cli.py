"""`gymvol-catalog`: apply the exercise catalog seed file to the database (ADR-0017)."""

import argparse
import sys
from collections.abc import Sequence
from importlib.resources import files
from pathlib import Path

from sqlalchemy import Engine
from sqlalchemy.exc import IntegrityError, OperationalError, ProgrammingError

from gymvol.catalog.seed import seed_catalog
from gymvol.catalog.seed_file import CatalogError
from gymvol.db import get_engine

EXIT_OK = 0
EXIT_DATA_ERROR = 1

DEFAULT_FILE = files("gymvol.catalog") / "exercises.toml"


def _seed(args: argparse.Namespace, engine: Engine) -> None:
    source = Path(args.file) if args.file else DEFAULT_FILE
    result = seed_catalog(engine, source.read_text(encoding="utf-8"))
    print(
        f"Catalog seeded from {source}: {result.created} created, {result.updated} updated,"
        f" {result.unchanged} unchanged."
    )


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="gymvol-catalog", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    seed = commands.add_parser("seed", help="create or update the catalog from the seed file")
    seed.add_argument("--file", help="seed file (default: the one shipped with the package)")
    seed.set_defaults(handler=_seed)
    return parser


def _error(message: str) -> None:
    print(f"error: {message}", file=sys.stderr)


def main(argv: Sequence[str] | None = None, *, engine: Engine | None = None) -> int:
    # argparse exits with code 2 on usage errors.
    args = _parser().parse_args(argv)
    try:
        args.handler(args, engine or get_engine())
    except CatalogError as exc:
        _error("the catalog was not changed:")
        for problem in exc.problems:
            print(f"  {problem}", file=sys.stderr)
        return EXIT_DATA_ERROR
    except OSError as exc:
        _error(f"cannot read the seed file ({exc})")
        return EXIT_DATA_ERROR
    except IntegrityError as exc:
        _error(
            f"the database rejected the catalog ({exc.orig}); nothing was changed. Swapping names"
            " between two exercises needs two runs (rename one to a temporary name first)."
        )
        return EXIT_DATA_ERROR
    except ProgrammingError as exc:
        _error(f"database not ready ({exc.orig}); run `make migrate`.")
        return EXIT_DATA_ERROR
    except OperationalError as exc:
        _error(f"cannot reach the database ({exc.orig}); run `make db-up`.")
        return EXIT_DATA_ERROR
    return EXIT_OK


def run() -> None:
    sys.exit(main())
