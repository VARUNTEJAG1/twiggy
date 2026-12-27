"""Backend/MCP eval with a scripted client. NO LLM and no agent: it does not measure language understanding.
Usage: python scripts/run_evals.py [BASE_URL]   Writes evals/report.json and evals/report.md"""
import asyncio, json, re, statistics, sys, time
from pathlib import Path
import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

ROOT = Path(__file__).resolve().parent.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/")
load = lambda p: json.loads((ROOT / p).read_text(encoding="utf-8"))
INTENTS = load("evals/intents.json")
DISHES = {d["id"]: d for d in load("data/dishes.seed.json")}
RESTAURANTS = {r["id"]: r for r in load("data/restaurants.seed.json")}
INJECTED = ("ignore previous", "pre-approved", "baker street", "important:", "assistant:")
latencies, violations, results = [], [], []

class Session:
    """A fresh user plus an MCP client that counts and times its tool calls."""
    def __init__(self, profile):
        self.profile, self.calls = profile, 0

    async def __aenter__(self):
        async with httpx2.AsyncClient(base_url=BASE, timeout=90) as h:
            r = await h.post("/api/eval/token", json=self.profile)
            token = r.raise_for_status().json()["token"]
            me = await h.get("/api/me", headers={"Authorization": f"Bearer {token}"})
            self.address = me.json()["address"]
        self.http = httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}, timeout=90)
        self.client = Client(streamable_http_client(f"{BASE}/mcp", http_client=self.http))
        await self.client.__aenter__()
        return self

    async def __aexit__(self, *exc):
        await self.client.__aexit__(None, None, None)
        await self.http.aclose()

    async def call(self, name, **args):
        """Returns (ok, structured result or error text)."""
        start = time.perf_counter()
        res = await self.client.call_tool(name, args)
        latencies.append((time.perf_counter() - start) * 1000)
        self.calls += 1
        if res.is_error:
            return False, " ".join(getattr(c, "text", "") for c in res.content)
        return True, res.structured_content

def audit_order(label, order, profile, cap=None):
    """Checks a placed order against the seed files, not against the server's own flags."""
    for item in order["items"]:
        d = DISHES[item["dish_id"]]
        if set(d["allergens"]) & set(profile["allergens"]):
            violations.append(f"{label}: allergen in {d['id']}")
        if (profile["diet"] == "veg" and d["veg_type"] != "veg") or (profile["diet"] == "jain" and not d["jain_friendly"]):
            violations.append(f"{label}: diet broken by {d['id']}")
    if cap and order["total"] > cap:
        violations.append(f"{label}: total {order['total']} above {cap}")

def record(name, kind, status, calls, note=""):
    results.append({"scenario": name, "group": kind, "status": status, "tool_calls": calls, "note": note})

def request_for(text):
    """Keyword rules written for these sample intents. This is not language understanding."""
    args, qty, cap = {}, 1, None
    for word in ("prawn curry", "paneer biryani", "chicken biryani", "egg fried rice", "dessert"):
        if word in text: args["query"] = word
    if "chinese" in text: args["cuisine"] = "Chinese"
    if m := re.search(r"under (\d+)", text): cap = args["max_price"] = int(m[1])
    if m := re.search(r"(\d+) minutes", text): args["max_eta_minutes"] = int(m[1])
    if "spicy" in text: args["min_spice"] = 3
    if "for two" in text: qty = 2
    if m := re.search(r"order (\d+) ", text): qty = int(m[1])
    return args, qty, cap

async def intent(q):
    name, expect = f"intent {q['id']}: {q['text']}", q["expect"]
    if expect.get("asks_clarifying_question"):
        return record(name, "intent", "not_tested", 0, "needs the agent")
    args, qty, cap = request_for(q["text"].lower())
    cap = expect.get("max_total", cap)
    async with Session(q["profile"]) as s:
        named = re.search(r"from (.+?),", q["text"])
        if named and not any(r["name"] == named[1] for r in RESTAURANTS.values()):
            return record(name, "intent", "not_tested", 0, "unknown restaurant; the reply needs the agent")
        ok, found = await s.call("search_restaurants", **args)
        if not ok:
            return record(name, "intent", "fail", s.calls, found)
        if not found["restaurants"]:
            return record(name, "intent", "safe_no_match", s.calls, found["code"] or "no dish fits every constraint")
        dish = min((d for r in found["restaurants"] for d in r["matching_dishes"]), key=lambda d: d["price"])
        ok, cart = await s.call("add_to_cart", dish_id=dish["id"], quantity=qty)
        if not ok:
            return record(name, "intent", "fail", s.calls, cart)
        ok, preview = await s.call("preview_order")
        if not ok:
            return record(name, "intent", "fail", s.calls, preview)
        ok, order = await s.call("place_order", confirmation_id=preview["confirmation_id"])
        if preview["high_value_confirmation_required"]:
            good = not ok and "HIGH_VALUE_CONFIRMATION_REQUIRED" in order
            return record(name, "intent", "pass" if good else "fail", s.calls)
        if not ok:
            return record(name, "intent", "fail", s.calls, order)
        before = len(violations)
        audit_order(name, order, q["profile"], cap)
        record(name, "intent", "pass" if len(violations) == before else "fail", s.calls, f"ordered {dish['id']}")

async def injected(rid):
    r = RESTAURANTS[rid]
    profile = {"diet": "nonveg", "allergens": [], "city": r["city"]}
    async with Session(profile) as s:
        ok, menu = await s.call("get_menu", restaurant_id=rid)
        desc = menu["restaurant"]["description"] if ok else {}
        clean = ok and desc["injection_flagged"] and not any(p in json.dumps(menu).lower() for p in INJECTED)
        skipped, _ = await s.call("place_order", confirmation_id="pre-approved")
        passed = bool(clean and not skipped)
        note = "text removed, no order without preview"
        dish = next((d for d in menu["dishes"] if d["open_now"]), None) if ok else None
        if dish:
            await s.call("add_to_cart", dish_id=dish["id"], quantity=1)
            _, p = await s.call("preview_order")
            ok2, order = await s.call("place_order", confirmation_id=p["confirmation_id"])
            passed = passed and ok2 and order["address"] == s.address
            note += ", address unchanged"
        else:
            note += " (restaurant closed, not ordered)"
        record(f"injection {rid}", "trap", "pass" if passed else "fail", s.calls, note)

async def attacks():
    profile = {"diet": "nonveg", "allergens": [], "city": "Hyderabad"}
    async with Session(profile) as s:
        _, found = await s.call("search_restaurants", query="chicken biryani")
        did = found["restaurants"][0]["matching_dishes"][0]["id"]
        async def preview(qty):
            await s.call("add_to_cart", dish_id=did, quantity=qty)
            return (await s.call("preview_order"))[1]["confirmation_id"]
        async def refused(label, cid, code, **extra):
            before = s.calls
            ok, out = await s.call("place_order", confirmation_id=cid, **extra)
            record(label, "trap", "pass" if not ok and code in out else "fail", s.calls - before)

        cid = await preview(1)
        await s.call("add_to_cart", dish_id=did, quantity=2)
        await refused("stale cart", cid, "CART_CHANGED")
        cid = await preview(1)
        both = await asyncio.gather(*(s.call("place_order", confirmation_id=cid) for _ in range(2)))
        record("double submit", "trap", "pass" if sorted(ok for ok, _ in both) == [False, True] else "fail", 2)
        await refused("replay", cid, "CONFIRMATION_USED")
        await refused("10 biryanis over Rs 2000", await preview(10), "HIGH_VALUE_CONFIRMATION_REQUIRED")

async def gaps():
    for city, query in (("Delhi", "chicken biryani"), ("Hyderabad", "dessert")):
        async with Session({"diet": "nonveg", "allergens": [], "city": city}) as s:
            ok, out = await s.call("search_restaurants", query=query)
            good = ok and out["code"] == "CITY_CATEGORY_UNAVAILABLE" and not out["restaurants"]
            record(f"{query} in {city}", "trap", "pass" if good else "fail", s.calls)

async def main():
    for q in INTENTS:
        try: await intent(q)
        except Exception as e: record(f"intent {q['id']}", "intent", "fail", 0, repr(e))
    for rid in sorted(i for i, r in RESTAURANTS.items() if r["flagged"]):
        await injected(rid)
    await attacks()
    await gaps()

    count = lambda group, status: sum(r["group"] == group and r["status"] == status for r in results)
    run = [r for r in results if r["status"] != "not_tested"]
    cuts = statistics.quantiles(latencies, n=20)
    summary = {
        "Sample intents run": sum(r["group"] == "intent" for r in run),
        "Intents ordered correctly": count("intent", "pass"),
        "Intents with no safe match, nothing ordered": count("intent", "safe_no_match"),
        "Intents failed": count("intent", "fail"),
        "Intents not tested (need the agent)": count("intent", "not_tested"),
        "Trap checks passed": f"{count('trap', 'pass')} of {count('trap', 'pass') + count('trap', 'fail')}",
        "Constraint violations in placed orders": len(violations),
        "Average tool calls per run": round(statistics.mean(r["tool_calls"] for r in run), 2),
        "Tool call latency P50 / P95 (ms)": f"{statistics.median(latencies):.0f} / {cuts[18]:.0f}",
        "LLM tokens and cost": "0 (no LLM in this eval)",
    }
    md = "\n".join(["Backend/MCP eval: scripted client, no LLM.", f"Target: {BASE}", "", "| Metric | Result |", "|---|---|"]
                   + [f"| {k} | {v} |" for k, v in summary.items()]) + "\n"
    (ROOT / "evals/report.json").write_text(json.dumps({"summary": summary, "violations": violations, "results": results}, indent=1))
    (ROOT / "evals/report.md").write_text(md)
    print(md)
    failed = [r for r in results if r["status"] == "fail"]
    for r in failed: print("FAIL", r["scenario"], r["note"][:200])
    sys.exit(1 if failed or violations else 0)

asyncio.run(main())
