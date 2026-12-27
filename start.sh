#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@localhost:5432/twiggy}"
export ENFORCE_HOURS="${ENFORCE_HOURS:-0}"

echo "1) Starting local PostgreSQL..."
"$ROOT/backend/.venv/bin/python" "$ROOT/backend/local_db.py" start

echo "2) Seeding database (idempotent)..."
(cd "$ROOT/backend" && .venv/bin/python seed.py)

echo "3) Starting FastAPI backend on http://localhost:8000 ..."
(cd "$ROOT/backend" && .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000) &
BACK_PID=$!
trap "kill $BACK_PID 2>/dev/null || true" EXIT

sleep 2

echo "4) Building & starting Twiggy Genie web app on http://localhost:3000 ..."
(cd "$ROOT/web" && npm run build && node --env-file=.env server.js)
