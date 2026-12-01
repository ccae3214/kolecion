import sqlite3
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from backup_sqlite import backup_sqlite
from db import SHARED_LEDGER, Store


def test_backup_reads_committed_wal_and_refuses_existing_target(tmp_path):
    src = tmp_path / 'live.sqlite3'
    dest = tmp_path / 'backup.sqlite3'
    ledger = Store(str(src))
    with closing(sqlite3.connect(src)) as conn:
        conn.execute('PRAGMA journal_mode=WAL')
        ledger.add_expense(SHARED_LEDGER, 123, 'fixture', date(2026, 1, 1))
        backup_sqlite(src, dest)
    with closing(sqlite3.connect(dest)) as copy:
        assert copy.execute('SELECT note, amount FROM expenses').fetchall() == [('fixture',123)]
        assert copy.execute('PRAGMA integrity_check').fetchone() == ('ok',)
    old = dest.read_bytes()
    with pytest.raises(FileExistsError):
        backup_sqlite(src, dest)
    assert dest.read_bytes() == old


def test_backup_failure_does_not_publish_file(tmp_path):
    src = tmp_path / 'invalid.sqlite3'
    src.write_bytes(b'not sqlite')
    target = tmp_path / 'copy.sqlite3'
    with pytest.raises(sqlite3.DatabaseError):
        backup_sqlite(src, target)
    assert not target.exists()


def test_parallel_text_deliveries_only_commit_one_expense(tmp_path):
    path = str(tmp_path / 'ledger.sqlite3')
    a, b = Store(path), Store(path)
    today = date(2026,1,1)
    def deliver(store):
        return store.handle_text_event('message:same-fixture', lambda: store.add_expense(SHARED_LEDGER,123,'fixture',today))
    with ThreadPoolExecutor(max_workers=2) as threads:
        results = list(threads.map(deliver, [a,b]))
    assert sum(result is not None for result in results) == 1
    assert len(a.expenses_between(SHARED_LEDGER,today,today)) == 1
