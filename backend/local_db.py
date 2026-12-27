"""Starts a local PostgreSQL 18 database on 127.0.0.1:5432 using embedded-postgres binaries.
Usage:
    python local_db.py start   # init (first time), start on port 5432, create 'twiggy' DB
    python local_db.py stop    # stop the local PostgreSQL server
    python local_db.py status  # check status and print DATABASE_URL
"""
import sys
from pathlib import Path
import embedded_postgres as ep

ROOT = Path(__file__).resolve().parent.parent
PGDATA = ROOT / ".pgdata"
LOGFILE = PGDATA / "postgres.log"
PORT = 5432
USER = "postgres"
PASSWORD = "postgres"
DBNAME = "twiggy"
URI = f"postgresql://{USER}:{PASSWORD}@localhost:{PORT}/{DBNAME}"


def is_running():
    if not (PGDATA / "postmaster.pid").exists():
        return False
    try:
        ep.pg_isready(["-h", "127.0.0.1", "-p", str(PORT), "-U", USER])
        return True
    except Exception:
        return False


def ensure_started():
    PGDATA.mkdir(parents=True, exist_ok=True)
    first_init = not (PGDATA / "PG_VERSION").exists()
    if first_init:
        print(f"Initializing PostgreSQL cluster at {PGDATA} ...")
        ep.initdb(["--auth=trust", "--auth-local=trust", "--encoding=UTF8", "--no-locale", "-U", USER], pgdata=PGDATA)
        conf = PGDATA / "postgresql.conf"
        with conf.open("a", encoding="utf-8") as f:
            f.write(f"\nlisten_addresses = '127.0.0.1'\nport = {PORT}\n")
        hba = PGDATA / "pg_hba.conf"
        with hba.open("a", encoding="utf-8") as f:
            f.write("\nhost all all 127.0.0.1/32 trust\nhost all all ::1/128 trust\n")

    if not is_running():
        print(f"Starting PostgreSQL on 127.0.0.1:{PORT} ...")
        ep.pg_ctl(["-w", "-l", str(LOGFILE), "start"], pgdata=PGDATA, timeout=30)

    # Ensure password is set and twiggy database exists
    ep.psql(
        ["-h", "127.0.0.1", "-p", str(PORT), "-U", USER, "-d", "postgres", "-c", f"ALTER USER {USER} WITH PASSWORD '{PASSWORD}';"]
    )
    exists = ep.psql(
        ["-h", "127.0.0.1", "-p", str(PORT), "-U", USER, "-d", "postgres", "-tAc", f"SELECT 1 FROM pg_database WHERE datname='{DBNAME}';"]
    )
    if "1" not in str(exists):
        try:
            ep.createdb(["-h", "127.0.0.1", "-p", str(PORT), "-U", USER, DBNAME])
        except Exception:
            pass
    print(f"PostgreSQL is running.\nDATABASE_URL={URI}")


def stop():
    if (PGDATA / "postmaster.pid").exists():
        ep.pg_ctl(["-w", "stop"], pgdata=PGDATA, timeout=30)
        print("PostgreSQL stopped.")
    else:
        print("PostgreSQL is not running.")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "start"
    if cmd == "start":
        ensure_started()
    elif cmd == "stop":
        stop()
    elif cmd == "status":
        print(("RUNNING " if is_running() else "STOPPED ") + URI)
    else:
        sys.exit(f"Unknown command: {cmd}")
