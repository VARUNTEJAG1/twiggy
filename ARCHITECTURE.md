# Architecture — Twiggy Genie

## System Diagram
```mermaid
flowchart LR
  User["User (Browser / Voice / Hinglish)"] --> Web["Twiggy Genie Web (web/server.js)\nReact + Vite + Tailwind + Yes-Gate"]
  Ext["External MCP Client\n(Cursor / Claude / Inspector)"] --> MCP["/mcp Streamable HTTP\n(Bearer Token Auth Middleware)"]
  Web --> MCP
  Web --> Rest["FastAPI REST API\n(/api/signup, /login, /eval/token, /me, /meta)"]
  MCP --> Svc["backend/app/service.py\n(All Guardrails & Transactions)"]
  Rest --> Svc
  Svc --> DB[("PostgreSQL\n120 restaurants · 3,000 dishes")]
  Web -.-> Gemini["Gemini API\n(gemini-3.5-flash-lite)"]
  Web -.-> Gnani["Gnani Vachana STT\n(optional voice)"]
```

## Components
- **`backend/app/main.py`** — FastAPI REST routes, `McpAuth` bearer middleware (returns `401` on missing/invalid token before MCP sees it), CORS, mounts the stateless Streamable HTTP MCP app at `/mcp`.
- **`backend/app/mcp_server.py`** — Thin translation layer exposing the 8 required tools with Pydantic input/output schemas and an `untrusted_restaurant_data` envelope + `_safety` audit block.
- **`backend/app/service.py` & `rules.py`** — Single source of truth for every business and safety rule (diet, allergen, city, open hours, ETA formula, single-restaurant cart, confirmation binding, high-value `> ₹2,000` check, order status simulator, rate limiting).
- **`backend/app/auth.py`** — `scrypt` password hashing, random URL-safe tokens stored only as SHA-256 digests (`tokens` table, 7-day expiry). Shared across REST and `/mcp`.
- **`web/server.js`** — Zero-dependency Node server serving the built React UI, proxying auth/read-only UI tools, handling `/api/stt`, running the Gemini tool-calling loop, and enforcing the deterministic **yes-gate** (`place_order` is never exposed to the LLM).
- **`web/src/`** — React UI with Welcome (`Quick Start` / `Sign In` / `Sign Up`), **Browse Menu** tab, **AI Genie Chat** tab with inline tool-call trace pills, live cart & order tracker, and **Safety & MCP** audit log.

## Data Model (PostgreSQL — [`backend/data/schema.sql`](backend/data/schema.sql))
| Table | Key Columns | Purpose |
|---|---|---|
| `restaurants` | `id`, `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`, `flagged` | 120 restaurants; 8 prompt-injection rows sanitized at seed time & marked `flagged = true` |
| `dishes` | `id`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level`, `spice_band`, `allergens text[]`, `price`, `prep_minutes`, `rating`, `search_text` | 3,000 dishes with GIN full-text index (`to_tsvector('simple', search_text)`) and check constraint `not jain_friendly or veg_type = 'veg'` |
| `users` | `id`, `email` (unique), `password_hash`, `diet`, `allergens text[]`, `city`, `address`, `lat`, `lng`, `budget`, `created_at` | User profile; delivery address & coordinates live strictly server-side |
| `tokens` | `token_hash` (PK), `user_id`, `expires_at` | Hashed bearer tokens shared by REST and `/mcp` |
| `cart_items` | `(user_id, dish_id)` (PK), `quantity` (1–50) | Per-user single-restaurant cart |
| `confirmations` | `id` (PK), `user_id`, `cart_hash`, `total`, `expires_at`, `used_at` | Single-use, 5-minute confirmation bound to user + SHA-256 hash of cart items & locked address |
| `orders` | `id`, `user_id`, `confirmation_id` (unique), `restaurant_id`, `items jsonb`, `total`, `address`, `eta_minutes`, `status`, `created_at` | Immutable snapshot of placed orders; status advances via elapsed-time simulator |

## Why `confirmation_id` Lives in Code
`place_order` locks the user row and confirmation row (`SELECT ... FOR UPDATE`) inside one PostgreSQL transaction and verifies:
1. Confirmation belongs to the calling user, is unused (`used_at IS NULL`), and is unexpired (5 min).
2. Recomputed SHA-256 hash of current cart items + prices + locked profile address matches `cart_hash`, and total matches.
3. If `total > 2000`, `high_value_confirmed` must be `true`.
4. Only then is the order inserted, `used_at` stamped, and cart cleared atomically. Concurrent double submits result in exactly one `201` and the rest `409`.

## Key Trade-offs & Limitations
- **In-memory chat sessions & rate limiter:** `web/server.js` holds conversation history and pending confirmation state in memory, and `service.py` tracks sliding-window rate limits in memory. Trade-off: zero Redis dependency and simpler free-tier deploy, assuming a single instance per service.
- **External MCP clients vs. Genie yes-gate:** On Genie, `place_order` is never passed to the LLM and requires an explicit user confirmation message. External MCP clients can technically invoke `place_order` directly after `preview_order` because the backend cannot inspect external chat transcripts.
- **Elapsed-time order simulator:** `track_order` derives status from `now() - created_at` (`ORDER_STEP_SECONDS`, default `30s`) rather than running a background worker — simple, reliable, and deterministic on free hosting.
- **Allergen tags only:** The dataset has no full ingredient lists, so dishes tagged with a user's allergen are hard-blocked in code, and responses explicitly state *"not tagged with X in catalog (not a guarantee)"* instead of *"allergen-free"*.
- **Demo hours override:** `ENFORCE_HOURS=0` is set on the Render demo deployment so time-of-day IST checks don't block automated tests run late at night (unit-tested overnight logic still lives in `rules.py`).
