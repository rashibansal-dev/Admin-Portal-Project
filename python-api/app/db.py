"""Database connection pool (psycopg2)."""
import os
from contextlib import contextmanager

import psycopg2
import psycopg2.extras
from psycopg2 import pool

_DSN = os.getenv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/endorsements_db",
)

_pool = pool.SimpleConnectionPool(minconn=1, maxconn=10, dsn=_DSN)


@contextmanager
def get_cursor(commit: bool = False):
    """Yield a RealDictCursor from a pooled connection."""
    conn = _pool.getconn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        yield cur
        if commit:
            conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()
        _pool.putconn(conn)
