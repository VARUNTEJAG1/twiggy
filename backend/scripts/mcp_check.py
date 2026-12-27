"""End-to-end check of all 8 tools. Usage: python scripts/mcp_check.py http://localhost:8000"""
import asyncio, sys
import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/")
NAMES = {"search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order",
         "track_order", "cancel_order"}

def check(ok, label, detail=""):
    print(("PASS " if ok else "FAIL ") + label)
    if not ok:
        sys.exit(f"  {detail}")

async def run(token, mode):
    print(f"\n--- client mode: {mode} ---")
    async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=60) as http:
        async with Client(streamable_http_client(f"{BASE}/mcp", http_client=http), mode=mode) as client:
            tools = (await client.list_tools()).tools
            check({t.name for t in tools} == NAMES and all(t.output_schema for t in tools), "8 tools with output schemas")

            async def call(name, args=None, error=None):
                res = await client.call_tool(name, args or {})
                text = " ".join(getattr(c, "text", "") for c in res.content)
                check(res.is_error == bool(error) and (not error or error in text),
                      name + (f" refuses: {error}" if error else ""), text[:300])
                return res.structured_content

            found = await call("search_restaurants", {"query": "chicken biryani"})
            dish = found["restaurants"][0]["matching_dishes"][0]
            check(found["source"] == "untrusted_restaurant_data", "untrusted framing")
            await call("get_menu", {"restaurant_id": dish["restaurant_id"]})
            await call("add_to_cart", {"dish_id": dish["id"], "quantity": 1})
            await call("view_cart")
            await call("place_order", {"confirmation_id": "made-up"}, error="CONFIRMATION_INVALID")
            cid = (await call("preview_order"))["confirmation_id"]
            order = await call("place_order", {"confirmation_id": cid})
            await call("place_order", {"confirmation_id": cid}, error="CONFIRMATION_USED")
            await call("track_order", {"order_id": order["id"]})
            await call("cancel_order", {"order_id": order["id"]})
            await call("add_to_cart", {"dish_id": dish["id"], "quantity": 10})
            big = await call("preview_order")
            check(big["high_value_confirmation_required"], "over Rs 2000 is flagged")
            await call("place_order", {"confirmation_id": big["confirmation_id"]}, error="HIGH_VALUE_CONFIRMATION_REQUIRED")
            await call("add_to_cart", {"dish_id": dish["id"], "quantity": 0})

async def main():
    async with httpx2.AsyncClient(base_url=BASE, timeout=60) as http:
        for headers in ({}, {"Authorization": "Bearer wrong"}):
            r = await http.post("/mcp", json={}, headers=headers)
            check(r.status_code == 401, "401 without a valid token", r.status_code)
        r = await http.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Hyderabad", "budget": 500})
        token = r.raise_for_status().json()["token"]
    for mode in ("auto", "legacy"):  # current protocol, and the handshake older clients use
        await run(token, mode)
    print(f"\nAll checks passed.\nToken for Inspector / Cursor:\n{token}")

asyncio.run(main())
