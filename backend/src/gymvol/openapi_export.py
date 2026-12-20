import json
import sys
from pathlib import Path

from gymvol.main import app


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: gymvol-export-openapi <output-path>")
    output = Path(sys.argv[1])
    output.write_text(json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
