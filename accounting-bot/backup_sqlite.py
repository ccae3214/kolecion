"""Create a consistent local snapshot of the accounting SQLite ledger."""
import argparse
import os
from pathlib import Path
import sqlite3
import tempfile


def backup_sqlite(source: Path, target: Path) -> None:
    source, target = source.resolve(strict=True), target.absolute()
    if not source.is_file():
        raise ValueError("the source is not a file")
    if target.exists() or target.is_symlink():
        raise FileExistsError(f"destination already exists: {target}")
    with tempfile.TemporaryDirectory(prefix=".ledger-backup-", dir=target.parent) as scratch:
        stage = Path(scratch) / "ledger.sqlite3"
        stage.touch(mode=0o600, exist_ok=False)
        from contextlib import closing
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro")) as live, closing(sqlite3.connect(stage)) as copy:
            required = {"expenses", "bills", "bill_payments"}
            tables = {row[0] for row in live.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not required <= tables:
                raise ValueError("source is not an accounting ledger")
            live.backup(copy, pages=128, sleep=0.1)
            if copy.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("SQLite backup failed integrity_check")
        with stage.open("rb") as fh:
            os.fsync(fh.fileno())
        # Atomic publication without replacing an existing file, even if two backups race.
        os.link(stage, target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    backup_sqlite(args.source, args.destination)
    print(f"SQLite backup verified: {args.destination}")
