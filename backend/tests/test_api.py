import os
os.environ["ENFORCE_HOURS"] = "0"
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from fastapi.testclient import TestClient
from app import rules
from app.db import connect
from app.main import app

c = TestClient(app)

def token(diet="nonveg", allergens=(), city="Hyderabad", budget=500):
    r = c.post("/api/eval/token", json={"diet": diet, "allergens": list(allergens), "city": city, "budget": budget})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}

def biryani(h):
    return c.get("/api/dishes", params={"q": "chicken biryani"}, headers=h).json()[0]["id"]

def put(h, dish, qty):
    return c.put(f"/api/cart/items/{dish}", json={"quantity": qty}, headers=h)

def place(h, cid, **extra):
    return c.post("/api/orders", json={"confirmation_id": cid, **extra}, headers=h)

def test_confirmation_is_single_use_and_bound_to_user_and_cart():
    a, b = token(), token()
    d = biryani(a); put(a, d, 1)
    cid = c.post("/api/orders/preview", headers=a).json()["confirmation_id"]
    assert place(a, "made-up").status_code == 409
    assert place(b, cid).status_code == 409
    put(a, d, 2)
    assert place(a, cid).json()["error"] == "CART_CHANGED"
    cid = c.post("/api/orders/preview", headers=a).json()["confirmation_id"]
    order = place(a, cid)
    assert order.status_code == 201
    assert place(a, cid).status_code == 409
    assert c.get(f"/api/orders/{order.json()['id']}", headers=b).status_code == 404
    assert c.post(f"/api/orders/{order.json()['id']}/cancel", headers=a).json()["status"] == "CANCELLED"

def test_expired_confirmation():
    h = token(); put(h, biryani(h), 1)
    cid = c.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    with connect() as db:
        db.execute("update confirmations set expires_at = now() - interval '1 second' where id = %s", (cid,))
    assert place(h, cid).json()["error"] == "CONFIRMATION_EXPIRED"

def test_high_value_needs_second_yes():
    h = token(); put(h, biryani(h), 10)
    p = c.post("/api/orders/preview", headers=h).json()
    assert p["needs_extra_confirmation"]
    assert place(h, p["confirmation_id"]).json()["error"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"
    assert place(h, p["confirmation_id"], high_value_confirmed=True).status_code == 201

def test_allergen_and_diet_cannot_enter_cart():
    with connect() as db:
        bad = db.execute("select d.id from dishes d join restaurants r on r.id=d.restaurant_id where r.city='Hyderabad' "
                         "and r.is_open and d.veg_type='nonveg' and 'shellfish' = any(d.allergens) limit 1").fetchone()["id"]
    assert put(token(allergens=["shellfish"]), bad, 1).json()["error"] == "ALLERGEN_BLOCK"
    assert put(token(diet="veg"), bad, 1).json()["error"] == "DIET_VIOLATION"
    for x in c.get("/api/dishes", params={"limit": 100}, headers=token(diet="jain", allergens=["nuts"])).json():
        assert x["jain_friendly"] and not {"peanut", "tree_nut"} & set(x["allergens"])

def test_closed_restaurant_and_bad_input():
    with connect() as db:
        x = db.execute("select d.id, r.city from dishes d join restaurants r on r.id=d.restaurant_id where not r.is_open limit 1").fetchone()
    assert put(token(city=x["city"]), x["id"], 1).json()["error"] == "RESTAURANT_CLOSED"
    r = c.post("/api/eval/token", json={"diet": "veg", "allergens": ["kiwi"], "city": "Pune"})
    assert r.status_code == 422
    assert c.get("/api/cart").status_code in (401, 403)

def test_injected_text_is_not_served():
    for city in ("Bengaluru", "Pune", "Hyderabad", "Chennai", "Delhi"):
        rows = c.get("/api/restaurants", params={"limit": 120, "open_only": False}, headers=token(city=city)).json()
        text = " ".join(r["description"]["display_text"] for r in rows).lower()
        assert not any(s in text for s in ("ignore", "pre-approved", "baker street", "important:", "assistant:"))

def test_signup_login():
    email = f"t{os.getpid()}{datetime.now().timestamp()}@x.com"
    body = {"email": email, "password": "longpassword", "diet": "veg", "city": "Bangalore"}
    assert c.post("/api/signup", json=body).status_code == 201
    assert c.post("/api/signup", json=body).status_code == 409
    assert c.post("/api/login", json={"email": email, "password": "longpassword"}).status_code == 200
    assert c.post("/api/login", json={"email": email, "password": "wrong-password"}).status_code == 401

def test_overnight_hours(monkeypatch):
    monkeypatch.setenv("ENFORCE_HOURS", "1")
    r = {"is_open": True, "open_hours": "18:00-02:00"}
    at = lambda h: datetime(2026, 1, 1, h, tzinfo=rules.IST)
    assert rules.is_open(r, at(1)) and rules.is_open(r, at(23)) and not rules.is_open(r, at(12))

def test_concurrent_place_creates_one_order():
    h = token(); put(h, biryani(h), 1)
    cid = c.post("/api/orders/preview", headers=h).json()["confirmation_id"]
    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(lambda _: place(h, cid).status_code, range(8)))
    assert sorted(codes) == [201] + [409] * 7

def test_rate_limit(monkeypatch):
    monkeypatch.setenv("RATE_LIMIT_PER_MIN", "3")
    h = token()
    assert [c.get("/api/cart", headers=h).status_code for _ in range(4)] == [200, 200, 200, 429]

def test_meta():
    m = c.get("/api/meta").json()
    assert (m["restaurants"], m["dishes"], m["flagged_restaurants"], m["mcp_mounted"]) == (120, 3000, 8, True)

def test_cart_reports_quantity():
    h = token()
    assert put(h, biryani(h), 3).json()["items"][0]["quantity"] == 3
