# Twiggy Commerce API

## Run
    pip install -r requirements.txt
    export DATABASE_URL=postgresql://user:pass@host:5432/twiggy
    python seed.py
    uvicorn app.main:app --port 8000

API docs: http://localhost:8000/docs

## Get a test token
    curl -X POST localhost:8000/api/eval/token -H 'content-type: application/json' \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

## Settings
- ALLOWED_ORIGINS: comma-separated web app URLs
- ENFORCE_HOURS: 1 (default) applies open_hours in IST; 0 applies only is_open
- ORDER_STEP_SECONDS: seconds per order status (default 30)

## Tests
Use a throwaway database: tests create users and orders.
    pip install -r requirements-dev.txt
    python -m pytest

## Assumptions
- Users get the centre of their city's restaurants as their location.
- ETA: prep time + 1.3 x straight-line distance at 20 km/h.
- One restaurant per cart. Totals exclude fees.
- Allergen data is tags only, so nothing is described as allergen-free.

## MCP server
Streamable HTTP at `/mcp`, with `Authorization: Bearer <token>` from login or `/api/eval/token`.

Check all 8 tools against a running server (start it with ENFORCE_HOURS=0 at night):

    python scripts/mcp_check.py http://localhost:8000

MCP Inspector: run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the /mcp URL and add the Authorization header.

Cursor (`~/.cursor/mcp.json`):

    {"mcpServers": {"twiggy": {"url": "https://YOUR-HOST/mcp", "headers": {"Authorization": "Bearer TOKEN"}}}}

Claude Desktop (`claude_desktop_config.json`, through the third-party mcp-remote bridge):

    {"mcpServers": {"twiggy": {"command": "npx", "args": ["-y", "mcp-remote", "https://YOUR-HOST/mcp", "--header", "Authorization:${AUTH}"], "env": {"AUTH": "Bearer TOKEN"}}}}

## Evals
    python scripts/run_evals.py https://YOUR-HOST
Scripted client, no LLM: it tests the backend and MCP server, not an agent. Results go to evals/report.md.

## Status endpoint
GET /api/meta shows database status, row counts, enforce_hours and whether /mcp is mounted.
Set ENFORCE_HOURS=0 on the demo deployment so restaurants are not closed by time of day.
RATE_LIMIT_PER_MIN (default 120) limits each user.
