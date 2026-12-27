# Architecture

    Genie (web/, holds the yes-gate) or external MCP client
        -> /mcp (bearer token checked, 401 if bad)
        -> app/mcp_server.py (typed tools, no rules of its own)
        -> app/service.py (all guardrails)  <- REST API uses the same functions
        -> Postgres

## Why the confirmation id lives in code
- place_order takes a row lock on the user, then on the confirmation, inside one transaction.
- The id must belong to the user, be unused and unexpired, and match a hash of the cart and address, and the total.
- A replay, a double submit or a changed cart is refused. Totals are whole rupees.

## What the data audit found, and the defence
- 8 restaurants with injected text: stripped at seed time, marked injection_flagged, served in an untrusted-data envelope. No tool accepts an address.
- 430 dishes with spice level 0 (README says 1 to 5): mapped to MILD.
- Allergen tags may be incomplete: tagged dishes are blocked, and responses say this is not a guarantee.
- Some foods are missing from some cities: search returns CITY_CATEGORY_UNAVAILABLE.

## Limitations
- An external MCP client can preview and place without asking the user, or set high_value_confirmed=true itself. The server cannot see the user's "yes". Genie has a yes-gate in web/server.js.
- The rate limit is in memory, so it assumes one server process.
- Dish and restaurant names are plain fields; the whole response is labelled as untrusted restaurant data.
- The _safety block reports which checks ran. It is a log aid, not proof.
