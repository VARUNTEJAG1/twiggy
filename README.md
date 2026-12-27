# Twiggy Genie — Safe AI Food Ordering (FastAPI + PostgreSQL + MCP)

A full-stack food ordering app with a safety-enforced Commerce API, a Streamable HTTP **MCP server** (`/mcp`, 8 tools), and a clean **Twiggy Genie** web interface (Browse Menu + AI Chat + optional Voice).

## Architecture
- **`backend/`** — FastAPI REST API + MCP server (`app/mcp_server.py`) + PostgreSQL (`seed.py` loads 120 restaurants & 3,000 dishes, including 8 flagged prompt-injection fixtures).
- **`web/`** — React + Vite + Tailwind v4 UI (`src/`) served by `server.js` (proxies auth/tools/MCP + holds the order confirmation yes-gate).
- **`data/` & `audit/`** — Original dataset and audit scripts/reports.

## Quick Start (Local)
```bash
cp .env.example .env
cp web/.env.example web/.env
# Optional: add GEMINI_API_KEY (AI Chat) and GNANI_API_KEY (Voice Mic) to web/.env
./start.sh
```
- Web app: http://localhost:3000
- Backend API docs: http://localhost:8000/docs
- Status & DB counts: http://localhost:8000/api/meta
- MCP endpoint: `http://localhost:8000/mcp` (requires `Authorization: Bearer <token>`)

See [RUN.md](RUN.md) for Docker & manual instructions, and [backend/README.md](backend/README.md) for MCP client setup (Cursor, Claude Desktop, MCP Inspector).

## Environment Variables
| Variable | Required? | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgresql://USER:PASSWORD@HOST:5432/DBNAME`) |
| `GEMINI_API_KEY` | For AI Chat | Google Gemini API key (`GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`) |
| `GNANI_API_KEY` | Optional | Gnani Vachana speech-to-text for the Voice Mic button |

## Deploy on Render
Use the included [`render.yaml`](render.yaml) Blueprint to deploy:
1. **`twiggy-db`** (PostgreSQL)
2. **`twiggy-api`** (FastAPI + MCP server, auto-seeds on start)
3. **`twiggy-web`** (Genie UI — set `BACKEND_URL` to your `twiggy-api` URL, plus `GEMINI_API_KEY` and optional `GNANI_API_KEY`)
