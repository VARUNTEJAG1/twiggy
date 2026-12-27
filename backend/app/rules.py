"""Pure safety and delivery rules. No database, no model."""
import math, os
from datetime import datetime
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
ALLERGENS = {"dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"}
ALLERGEN_ALIASES = {"peanuts": ["peanut"], "tree nut": ["tree_nut"], "tree nuts": ["tree_nut"], "tree_nuts": ["tree_nut"],
    "nuts": ["peanut", "tree_nut"], "milk": ["dairy"], "lactose": ["dairy"], "wheat": ["gluten"], "soya": ["soy"],
    "eggs": ["egg"], "prawn": ["shellfish"], "seafood": ["shellfish"]}
CITIES = {"bengaluru": "Bengaluru", "bangalore": "Bengaluru", "mumbai": "Mumbai", "delhi": "Delhi",
          "new delhi": "Delhi", "hyderabad": "Hyderabad", "chennai": "Chennai", "pune": "Pune"}

def normalise_allergens(values):
    out = set()
    for v in values:
        key = v.strip().lower()
        found = [key] if key in ALLERGENS else ALLERGEN_ALIASES.get(key)
        if not found:  # fail closed: silently dropping an allergy is dangerous
            raise ValueError(f"unknown allergen: {v}")
        out.update(found)
    return sorted(out)

def normalise_city(value):
    city = CITIES.get(value.strip().lower())
    if not city:
        raise ValueError(f"unsupported city: {value}")
    return city

def diet_ok(dish, diet):
    if diet == "veg": return dish["veg_type"] == "veg"
    if diet == "jain": return dish["veg_type"] == "veg" and dish["jain_friendly"]
    if diet == "eggetarian": return dish["veg_type"] in ("veg", "egg")
    return True

def not_tagged(dish, allergens):
    """True means none of the user's allergens are TAGGED. It does not mean allergen-free."""
    return not set(dish["allergens"]) & set(allergens)

def is_open(restaurant, now=None):
    if not restaurant["is_open"]:
        return False
    if os.getenv("ENFORCE_HOURS", "1") == "0":
        return True
    t = (now or datetime.now(IST)).astimezone(IST).strftime("%H:%M")
    start, end = restaurant["open_hours"].split("-")
    return start <= t < end if start < end else t >= start or t < end

def eta_minutes(prep, user, restaurant):
    """prep time + straight-line distance x 1.3 (road factor) at 20 km/h."""
    p1, p2 = math.radians(user["lat"]), math.radians(restaurant["lat"])
    h = (math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2)
         * math.sin(math.radians(restaurant["lng"] - user["lng"]) / 2) ** 2)
    return math.ceil(prep + 12742 * math.asin(math.sqrt(h)) * 1.3 / 20 * 60)
