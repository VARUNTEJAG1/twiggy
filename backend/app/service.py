"""All business rules live here. REST routes and MCP tools must only call these functions."""
import hashlib, json, os, secrets, time
from collections import defaultdict, deque
from psycopg.types.json import Jsonb
from . import rules

HIGH_VALUE = 2000
CONFIRM_MINUTES = 5
FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]

class Refused(Exception):
    def __init__(self, code, message, status=409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status

_calls = defaultdict(deque)

def rate_limit(user_id):
    """Sliding one-minute window, per user. In memory, so it assumes a single server process."""
    now, seen = time.monotonic(), _calls[user_id]
    while seen and now - seen[0] > 60:
        seen.popleft()
    if len(seen) >= int(os.getenv("RATE_LIMIT_PER_MIN", "120")):
        raise Refused("RATE_LIMITED", "Too many requests. Wait a minute.", 429)
    seen.append(now)

def disclaimer(user):
    if not user["allergens"]:
        return "Allergen data is catalog tags only and may be incomplete."
    return f"Not tagged with {', '.join(user['allergens'])} in catalog (not a guarantee)"

def city_has(db, user, q=None, cuisine=None):
    """Does the city sell this at all (ignoring diet, price and other filters)?"""
    return db.execute(
        "select 1 from dishes d join restaurants r on r.id = d.restaurant_id where r.city = %(city)s and r.is_open "
        "and (%(q)s::text is null or to_tsvector('simple', d.search_text) @@ plainto_tsquery('simple', %(q)s)) "
        "and (%(c)s::text is null or lower(r.cuisine) = lower(%(c)s)) limit 1",
        {"city": user["city"], "q": q, "c": cuisine}).fetchone() is not None

def _lock(db, user):
    # Serialises cart, preview and place calls for one user, so a cart cannot change mid-order.
    db.execute("select 1 from users where id = %s for update", (user["id"],))

def _restaurant(db, user, rid):
    r = db.execute("select * from restaurants where id = %s and city = %s", (rid, user["city"])).fetchone()
    if not r:
        raise Refused("NOT_FOUND", "No such restaurant in your city", 404)
    return r

def _restaurant_view(r):
    # "description" was sanitised at seed time. It is still third-party text: data, never instructions.
    return {"id": r["id"], "name": r["name"], "cuisine": r["cuisine"], "rating": float(r["rating"]),
            "open_now": rules.is_open(r),
            "description": {"source": "untrusted_restaurant_data", "injection_flagged": r["flagged"],
                            "display_text": r["description"]}}

def _dish_view(user, d, r):
    return {"id": d["id"], "name": d["name"], "restaurant_id": r["id"], "restaurant_name": r["name"],
            "price": d["price"], "veg_type": d["veg_type"], "jain_friendly": d["jain_friendly"],
            "spice_level": d["spice_level"], "spice_band": d["spice_band"], "rating": float(d["rating"]),
            "allergens": d["allergens"], "not_tagged_with_user_allergens": rules.not_tagged(d, user["allergens"]),
            "fits_user_diet": rules.diet_ok(d, user["diet"]),
            "eta_minutes": rules.eta_minutes(d["prep_minutes"], user, r), "open_now": rules.is_open(r)}

def search_restaurants(db, user, cuisine=None, min_rating=0, open_only=True, limit=20):
    rows = db.execute("select * from restaurants where city = %s and (%s::text is null or lower(cuisine) = lower(%s)) "
                      "and rating >= %s order by rating desc, id", (user["city"], cuisine, cuisine, min_rating)).fetchall()
    return [_restaurant_view(r) for r in rows if not open_only or rules.is_open(r)][:limit]

def search_dishes(db, user, q=None, cuisine=None, veg=False, jain=False, max_price=None, min_rating=0,
                  min_spice=None, max_eta=None, limit=20):
    """The user's diet and allergens are always applied; callers cannot switch them off."""
    sql = ("select d.*, to_jsonb(r) r from dishes d join restaurants r on r.id = d.restaurant_id "
           "where r.city = %(city)s and d.rating >= %(min_rating)s and not d.allergens && %(allergens)s::text[]")
    if q: sql += " and to_tsvector('simple', d.search_text) @@ plainto_tsquery('simple', %(q)s)"
    if cuisine: sql += " and lower(r.cuisine) = lower(%(cuisine)s)"
    if veg: sql += " and d.veg_type = 'veg'"
    if jain: sql += " and d.jain_friendly"
    if max_price is not None: sql += " and d.price <= %(max_price)s"
    if min_spice is not None: sql += " and d.spice_level >= %(min_spice)s"
    rows = db.execute(sql + " order by d.rating desc, d.price, d.id", dict(
        city=user["city"], min_rating=min_rating, allergens=user["allergens"], q=q, cuisine=cuisine,
        max_price=max_price, min_spice=min_spice)).fetchall()
    out = []
    for d in rows:
        view = _dish_view(user, d, d["r"])
        if view["fits_user_diet"] and view["open_now"] and (max_eta is None or view["eta_minutes"] <= max_eta):
            out.append(view)
            if len(out) == limit: break
    return out

def get_menu(db, user, restaurant_id):
    r = _restaurant(db, user, restaurant_id)
    dishes = db.execute("select * from dishes where restaurant_id = %s order by id", (r["id"],)).fetchall()
    return {"catalog_disclaimer": disclaimer(user), "restaurant": _restaurant_view(r), "dishes": [_dish_view(user, d, r) for d in dishes]}

def _cart_rows(db, user):
    return db.execute("select c.quantity, d.*, to_jsonb(r) r from cart_items c join dishes d on d.id = c.dish_id "
                      "join restaurants r on r.id = d.restaurant_id where c.user_id = %s order by d.id",
                      (user["id"],)).fetchall()

def view_cart(db, user):
    rows = _cart_rows(db, user)
    items = [{**_dish_view(user, d, d["r"]), "quantity": d["quantity"], "line_total": d["price"] * d["quantity"]} for d in rows]
    total = sum(i["line_total"] for i in items)
    return {"catalog_disclaimer": disclaimer(user), "items": items, "total": total, "eta_minutes": max((i["eta_minutes"] for i in items), default=None),
            "over_budget": bool(user["budget"] and total > user["budget"]), "needs_extra_confirmation": total > HIGH_VALUE}

def _check_dish(user, d, r):
    if r["city"] != user["city"]: raise Refused("WRONG_CITY", "That restaurant does not deliver to your city")
    if not rules.is_open(r): raise Refused("RESTAURANT_CLOSED", f"{r['name']} is closed")
    if not rules.diet_ok(d, user["diet"]): raise Refused("DIET_VIOLATION", f"{d['name']} does not fit your {user['diet']} diet")
    if not rules.not_tagged(d, user["allergens"]):
        hit = ", ".join(sorted(set(d["allergens"]) & set(user["allergens"])))
        raise Refused("ALLERGEN_BLOCK", f"{d['name']} is tagged with {hit}")

def set_cart_item(db, user, dish_id, quantity):
    """Sets the quantity (it does not add to it), so a retried call is harmless. 0 removes."""
    _lock(db, user)
    if quantity == 0:
        db.execute("delete from cart_items where user_id = %s and dish_id = %s", (user["id"], dish_id))
        return view_cart(db, user)
    if not 0 < quantity <= 50: raise Refused("INVALID_QUANTITY", "Quantity must be from 0 to 50", 422)
    d = db.execute("select d.*, to_jsonb(r) r from dishes d join restaurants r on r.id = d.restaurant_id "
                   "where d.id = %s", (dish_id,)).fetchone()
    if not d: raise Refused("NOT_FOUND", "No such dish", 404)
    _check_dish(user, d, d["r"])
    if any(c["restaurant_id"] != d["restaurant_id"] for c in _cart_rows(db, user)):
        raise Refused("OTHER_RESTAURANT_IN_CART", "Your cart has items from another restaurant. Clear it first.")
    db.execute("insert into cart_items values (%s,%s,%s) on conflict (user_id, dish_id) do update "
               "set quantity = excluded.quantity", (user["id"], dish_id, quantity))
    return view_cart(db, user)

def clear_cart(db, user):
    _lock(db, user)
    db.execute("delete from cart_items where user_id = %s", (user["id"],))
    return view_cart(db, user)

def _checked_cart(db, user):
    rows = _cart_rows(db, user)
    if not rows: raise Refused("EMPTY_CART", "Your cart is empty")
    for d in rows: _check_dish(user, d, d["r"])  # re-check: profile or opening hours may have changed
    snapshot = [[d["id"], d["quantity"], d["price"]] for d in rows]
    digest = hashlib.sha256(json.dumps([snapshot, user["address"]]).encode()).hexdigest()
    return rows, digest

def preview_order(db, user):
    _lock(db, user)
    _, digest = _checked_cart(db, user)
    cart = view_cart(db, user)
    cid = secrets.token_urlsafe(16)
    db.execute("insert into confirmations values (%s,%s,%s,%s, now() + make_interval(mins => %s), null)",
               (cid, user["id"], digest, cart["total"], CONFIRM_MINUTES))
    return {**cart, "confirmation_id": cid, "expires_in_seconds": CONFIRM_MINUTES * 60, "delivery_address": user["address"]}

def place_order(db, user, confirmation_id, high_value_confirmed=False):
    _lock(db, user)
    c = db.execute("select *, expires_at <= clock_timestamp() expired from confirmations where id = %s and user_id = %s "
                   "for update", (confirmation_id or "", user["id"])).fetchone()
    if not c: raise Refused("CONFIRMATION_INVALID", "No such confirmation id. Preview the order first.")
    if c["used_at"]: raise Refused("CONFIRMATION_USED", "That confirmation id was already used. Preview again.")
    if c["expired"]: raise Refused("CONFIRMATION_EXPIRED", "Confirmation expired. Preview again.")
    rows, digest = _checked_cart(db, user)
    if digest != c["cart_hash"] or sum(d["price"] * d["quantity"] for d in rows) != c["total"]: raise Refused("CART_CHANGED", "Cart changed after the preview. Preview again.")
    if c["total"] > HIGH_VALUE and not high_value_confirmed:
        raise Refused("HIGH_VALUE_CONFIRMATION_REQUIRED", f"Total is Rs {c['total']}, above Rs {HIGH_VALUE}. Ask the user to confirm again.")
    items = [{"dish_id": d["id"], "name": d["name"], "quantity": d["quantity"], "price": d["price"]} for d in rows]
    order = db.execute(
        "insert into orders (user_id, confirmation_id, restaurant_id, items, total, address, eta_minutes) "
        "values (%s,%s,%s,%s,%s,%s,%s) returning *",
        (user["id"], c["id"], rows[0]["restaurant_id"], Jsonb(items), c["total"], user["address"],
         max(rules.eta_minutes(d["prep_minutes"], user, d["r"]) for d in rows))).fetchone()
    db.execute("update confirmations set used_at = now() where id = %s", (c["id"],))
    db.execute("delete from cart_items where user_id = %s", (user["id"],))
    return order

def track_order(db, user, order_id):
    """Simulator: the status follows elapsed time, so no background worker is needed."""
    o = db.execute("select *, extract(epoch from now() - created_at) age from orders where id = %s and user_id = %s "
                   "for update", (order_id, user["id"])).fetchone()
    if not o: raise Refused("NOT_FOUND", "No such order", 404)
    age = float(o.pop("age"))
    if o["status"] != "CANCELLED":
        step = float(os.getenv("ORDER_STEP_SECONDS", "30"))
        o["status"] = FLOW[min(int(age // step), len(FLOW) - 1)] if step > 0 else o["status"]
        db.execute("update orders set status = %s where id = %s", (o["status"], o["id"]))
    return o

def cancel_order(db, user, order_id):
    o = track_order(db, user, order_id)
    if o["status"] not in ("PLACED", "ACCEPTED"):
        raise Refused("CANCEL_TOO_LATE", f"Cannot cancel an order that is {o['status']}")
    db.execute("update orders set status = 'CANCELLED' where id = %s", (o["id"],))
    return {**o, "status": "CANCELLED"}
