import os
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path


@contextmanager
def connect():
    database_url = os.getenv('TARAM_DATABASE_URL')
    if database_url:
        import psycopg

        with psycopg.connect(database_url, connect_timeout=5) as db:
            yield db, '%s'
        return

    sqlite_path = os.getenv('TARAM_SQLITE_PATH', str(Path(__file__).with_name('progress.sqlite3')))
    with closing(sqlite3.connect(sqlite_path, timeout=5)) as db, db:
        db.execute('PRAGMA foreign_keys = ON')
        yield db, '?'


def query(db, placeholder, statement, parameters=()):
    return db.execute(statement.replace('?', placeholder), parameters)
