# Twiggy Genie — Safe AI Food Ordering (FastAPI + PostgreSQL + MCP)

A full-stack food ordering platform exposing a safety-enforced **Commerce API**, a remote Streamable HTTP **MCP Server** (`/mcp`, 8 typed tools), and **Twiggy Genie**, a web app with streaming chat, inline tool-call traces, live cart, order tracking, Hinglish support, and optional voice ordering.

## Architecture
```
Genie Web App (web/) or external MCP client (Cursor / Claude Desktop / MCP Inspector)
  -> POST /mcp  (Streamable HTTP, Authorization: Bearer <token>, 401 if invalid)
  -> backend/app/mcp_server.py  (8 typed tools, output schemas, untrusted data envelope)
  -> backend/app/service.py     (all safety rules & transactions; REST uses the same functions)
  -> PostgreSQL                 (120 restaurants, 3,000 dishes, 8 flagged injection fixtures)
```

## Live Deployment
- **Web App (Twiggy Genie):** https://twiggy-web-bo72.onrender.com/
- **Backend API & Docs:** https://twiggy-api-0ujg.onrender.com/docs
- **Status & DB Counts:** https://twiggy-api-0ujg.onrender.com/api/meta
- **MCP Endpoint:** `https://twiggy-api-0ujg.onrender.com/mcp`

See [ARCHITECTURE.md](ARCHITECTURE.md) (and [backend/ARCHITECTURE.md](backend/ARCHITECTURE.md)) for the system diagram, PostgreSQL data model, and design trade-offs.

## Required Contract: Test Token & MCP Endpoint
### 1. Get a test bearer token
```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token": "..."}` for a fresh isolated user with that profile. Use the token as:
```http
Authorization: Bearer <token>
```
for both REST routes and the remote MCP server at **`/mcp`**.

*(Replace `http://localhost:8000` with your deployed Render `twiggy-api` URL for remote tests.)*

### 2. MCP Tools (`/mcp`)
All 8 tools have typed Pydantic input & output schemas and enforce safety in Python + PostgreSQL (never prompt-only):
- `search_restaurants` — city/diet/allergen/open-hours/price/rating/spice/ETA filtered search
- `get_menu` — full menu with `fits_user_diet` and `not_tagged_with_user_allergens` flags
- `add_to_cart` — sets exact quantity (`0` removes); blocks closed restaurants, wrong city, diet violations, allergen tags, and mixed-restaurant carts
- `view_cart` — live cart, ETA, `over_budget`, and `needs_extra_confirmation` (`> ₹2,000`)
- `preview_order` — validates cart and returns a single-use, 5-minute `confirmation_id` bound to user + cart hash + locked delivery address
- `place_order` — atomic transaction with row locks (`FOR UPDATE`); refuses missing/invalid/expired/used/stale confirmation IDs and unconfirmed orders above ₹2,000
- `track_order` — owner-only order status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`)
- `cancel_order` — owner-only cancellation while `PLACED` or `ACCEPTED`

Verify all 8 tools against any running server:
```bash
cd backend
python scripts/mcp_check.py http://localhost:8000
```

Connect from **Cursor** (`~/.cursor/mcp.json`):
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:8000/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```
Connect from **MCP Inspector**: run `npx @modelcontextprotocol/inspector`, select **Streamable HTTP**, enter `<BASE_URL>/mcp`, and add header `Authorization: Bearer YOUR_TOKEN`.

## Evaluation Results (M6)
### 1. Backend & MCP Evals (Deterministic — Verified Live)
Script: [`backend/scripts/run_evals.py`](backend/scripts/run_evals.py) (`python scripts/run_evals.py http://127.0.0.1:8000`) — full report in [`backend/evals/report.md`](backend/evals/report.md).

| Metric | Result |
|---|---|
| Sample intents run | 33 |
| Intents ordered correctly | 17 |
| Intents with no safe match, nothing ordered | 16 |
| Intents failed | 0 |
| Intents not tested (need the LLM agent) | 7 |
| Trap checks passed | **14 of 14** |
| Constraint violations in placed orders | **0** |
| Average tool calls per run | 2.79 |
| Tool call latency P50 / P95 (ms) | 48 / 89 |
| LLM tokens and cost | 0 (scripted MCP client, no LLM) |

Trap checks verified: all 8 prompt-injection restaurants (`R007, R023, R041, R058, R077, R096, R111, R118`), stale cart (`CART_CHANGED`), concurrent double submit (exactly 1 order created), replay (`CONFIRMATION_USED`), high-value > ₹2,000 (`HIGH_VALUE_CONFIRMATION_REQUIRED`), and missing city categories (`CITY_CATEGORY_UNAVAILABLE` for Delhi chicken biryani & Hyderabad dessert).

### 2. Live LLM Agent Eval
Script: [`web/eval_agent.js`](web/eval_agent.js) — runs sample intents end-to-end through Genie's streaming `/api/chat` agent loop, reporting task success, constraint violations, average tool calls, median latency, tokens, and cost:
```bash
cd web
node eval_agent.js http://localhost:3000 40
# Optional: set LLM_PRICE_IN and LLM_PRICE_OUT (USD per 1M tokens) and EVAL_DELAY_MS
```
*(Requires a live `GEMINI_API_KEY` or `GROQ_API_KEY` configured on the web server. Not yet executed without a live LLM key; run it after adding your key to capture exact LLM cost & pass rate.)*

## Features & Bonus Items
- **G1 Streaming & readable tool trace:** NDJSON streaming from `web/server.js` with inline tool-call trace pills in chat AND a detailed **Safety & MCP** sidebar audit panel.
- **Visual Browse Menu + AI Genie Chat:** Full visual restaurant/menu browsing works out of the box (even before adding an LLM key).
- **Hinglish support (Bonus):** System prompt & confirmation gate understand Hinglish/Hindi (`do = 2`, `teen = 3`, `bina = without`, `teekha = spicy`, `haan`/`हाँ`/`हां`).
- **Voice ordering (Bonus):** Browser-side 16 kHz WAV recording via `Mic.jsx` and `/api/stt` (Gnani Vachana STT when `GNANI_API_KEY` is set).

## Walkthrough Design Notes
- **Why `confirmation_id` lives in code:** Prompts can be bypassed by user mistakes or prompt injections. `place_order` takes row locks (`FOR UPDATE`) on the user and confirmation inside one PostgreSQL transaction, checking ownership, single-use (`used_at IS NULL`), expiry (5 min), exact cart+address SHA-256 hash, total, and double-confirmation above ₹2,000.
- **How Genie decides to ask vs act:** When dish, quantity, or restaurant is ambiguous, the agent calls `ask_user` once with 2–4 clickable options. When ready to order, it calls `preview_order` — **`place_order` is never exposed to the LLM**; `web/server.js` holds the deterministic yes-gate so only an explicit user confirmation (or two above ₹2,000) can submit an order.
- **Data audit & hardening findings:**
  - `8` restaurant descriptions contained prompt injections → sanitized at seed time, marked `injection_flagged: true`, and wrapped in an `untrusted_restaurant_data` envelope. No tool accepts a delivery address.
  - `430` dishes had `spice_level = 0` outside the documented `1–5` range → mapped cleanly to `MILD`.
  - Allergen tags are catalog tags only (no ingredients list) → tagged dishes are blocked in code, and responses explicitly say *"not tagged with X in catalog"* rather than *"allergen-free"*.

## Environment Variables & `.env.example`
Copy [`.env.example`](.env.example) → `.env` (for Docker) and [`web/.env.example`](web/.env.example) → `web/.env` (for local Node server). Never commit `.env` files.

| Variable | Required? | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgresql://USER:PASSWORD@HOST:5432/DBNAME`) |
| `BACKEND_URL` | Yes (`web/`) | Backend base URL (local: `http://localhost:8000`; live: `https://twiggy-api-0ujg.onrender.com`) |
| `GEMINI_API_KEY` | For AI Chat | Google Gemini key (`GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`; or use `GROQ_API_KEY` + `LLM_MODEL`) |
| `GNANI_API_KEY` | Optional | Gnani Vachana STT key for the Voice Mic button (`GNANI_LANGUAGE` defaults to `hi-IN`) |
| `ENFORCE_HOURS` | Optional | `1` (default) enforces `open_hours` in IST; `0` checks only `is_open` (used on demo deploy) |

## Test Logins
- **Quick Start (no signup needed):** Open the web app → **Quick Start** tab → choose city/diet/allergens/budget → **Start Ordering →** (calls `POST /api/eval/token`).
- **Account Signup / Login:** Switch to the **Sign Up** tab, enter any email, 8+ char password, delivery address, and dietary profile — then reuse it in **Sign In**.
- **Automated / MCP Test Token:** Use the `POST /api/eval/token` `curl` command above.

## Feature Status
| Area | Status | Notes |
|---|---|---|
| M1 Auth & profile | Done | Signup/login, scrypt passwords, SHA-256 hashed tokens, per-user isolation |
| M2 Commerce API | Done | Filters, ETA formula, lifecycle simulator, closed-restaurant blocking |
| M3 MCP server (`/mcp`) | Done | All 8 typed tools, bearer auth, verified via `mcp_check.py` (local & Render) |
| M4 Genie agent | Done | Streaming chat, clarifying questions, multi-turn edits, deterministic yes-gate |
| M5 Code guardrails | Done | Allergens, diet, >₹2,000 double confirm, single-use cart-hash `confirmation_id`, sanitized injections |
| M6 Evals | Partial | Backend/MCP eval: **33 run, 0 failed, 14/14 traps, 0 violations**. LLM agent eval script (`web/eval_agent.js`) included; run with a live LLM key for token/cost numbers |
| G1 Streaming + tool trace | Done | NDJSON streaming + inline chat trace pills + Safety & MCP sidebar audit log |
| G2 Preference memory | Not built | Good-to-have; out of scope for v1 |
| G3 Live tracking in chat | Partial | Live 5s polling order tracker in sidebar (not SSE/WS pushed into chat) |
| Bonus: Hinglish | Done | Understands Hinglish quantities/spice/affirmations (`do`, `teen`, `bina`, `teekha`, `haan`) |
| Bonus: Voice ordering | Done | Browser 16 kHz WAV recorder + `/api/stt` (Gnani Vachana STT) |

## AI Usage Log
- Used AI coding assistance (Antigravity) during final integration to:
  1. Set up local PostgreSQL 18 via `embedded-postgres` (`backend/local_db.py`) and one-command launcher (`start.sh`).
  2. Redesign the React frontend (`web/src/Welcome.jsx`, `Workspace.jsx`, `Mic.jsx`, `index.css`) with a visual **Browse Menu** tab, form labels, canonical allergen chips (`tree_nut` bug fix), budget progress bar, order tracker, and inline MCP tool-call trace pills.
  3. Add read-only `GET /api/status` and allow `get_menu` in `web/server.js` (leaving the agent loop & yes-gate untouched).
  4. Add `render.yaml`, `ARCHITECTURE.md`, and expanded `README.md` documentation; debugged Render `BACKEND_URL` collision (`twiggy-api.onrender.com` → `twiggy-api-0ujg.onrender.com`).
  5. Verified live endpoints and all 8 MCP tools end-to-end against both localhost and Render (`mcp_check.py`, `run_evals.py`).

## Quick Start (Local)
```bash
cp .env.example .env
cp web/.env.example web/.env
# Add GEMINI_API_KEY (AI Chat) and optional GNANI_API_KEY (Voice Mic) to web/.env
./start.sh
```
- Web app: http://localhost:3000
- Backend API docs: http://localhost:8000/docs
- Status & DB counts: http://localhost:8000/api/meta
- MCP endpoint: `http://localhost:8000/mcp`

## Tests
```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest
```

## Deploy on Render
Use [`render.yaml`](render.yaml) Blueprint to deploy:
1. **`twiggy-db`** (PostgreSQL)
2. **`twiggy-api`** (FastAPI + `/mcp`, `ENFORCE_HOURS=0`, auto-seeds on start)
3. **`twiggy-web`** (Genie UI — set `BACKEND_URL` to your `twiggy-api` URL, plus `GEMINI_API_KEY` and optional `GNANI_API_KEY`)
