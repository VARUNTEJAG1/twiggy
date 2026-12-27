# Run Twiggy on your laptop

Add GEMINI_API_KEY. The model defaults to gemini-3.5-flash-lite (set GEMINI_MODEL to change it). Never commit .env.

## Easiest: Docker Desktop
1. Unzip and open a terminal in the `twiggy` folder.
2. Copy `.env.example` to `.env` and fill it in.
3. Run `docker compose up`
4. When the backend says it is running, open http://localhost:3000

## Without Docker
Needs Python 3.12, Node 22 and a Postgres database (local or hosted).

Terminal 1, Windows PowerShell:

    cd backend
    py -m venv .venv
    .venv\Scripts\python -m pip install -r requirements.txt
    $env:DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DBNAME"
    $env:ENFORCE_HOURS="0"
    .venv\Scripts\python seed.py
    .venv\Scripts\python -m uvicorn app.main:app --port 8000

Mac or Linux: use `python3`, `.venv/bin/python` and `export NAME="value"`.

Terminal 2: copy `web/.env.example` to `web/.env`, set BACKEND_URL and GEMINI_API_KEY, then:

    cd web
    npm install
    npm run build
    node --env-file=.env server.js

## Check it
- http://localhost:8000/api/meta shows 120 restaurants and 3000 dishes.
- From `backend`: `.venv\Scripts\python scripts/mcp_check.py http://localhost:8000`

## Folders
backend (API and MCP), web (Genie), data (original dataset), audit (audit script and reports).
The database is seeded from backend/data.

## Voice and agent eval
Set GNANI_API_KEY to enable the Mic button. It needs localhost or HTTPS. The transcript goes into the box; review it, then Send.

With Genie running, from `web`: `node eval_agent.js http://localhost:3000` (set EVAL_DELAY_MS if rate limited).
