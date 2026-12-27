import os
import psycopg
from psycopg.rows import dict_row

URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/twiggy")

def connect():
    """One connection per unit of work. Commits on success, rolls back on any exception."""
    return psycopg.connect(URL, row_factory=dict_row)
