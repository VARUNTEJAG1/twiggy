import hashlib, hmac, secrets
from . import rules

def hash_password(password):
    salt = secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}:{key.hex()}"

def check_password(password, stored):
    salt, key = stored.split(":")
    got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(got.hex(), key)

def _digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def issue_token(db, user_id):
    token = secrets.token_urlsafe(32)  # only the hash is stored
    db.execute("insert into tokens values (%s, %s, now() + interval '7 days')", (_digest(token), user_id))
    return token

def user_for_token(db, token):
    """Also used by the MCP server, so both surfaces authenticate the same way."""
    return db.execute("select u.* from users u join tokens t on t.user_id = u.id "
                      "where t.token_hash = %s and t.expires_at > now()", (_digest(token),)).fetchone()

def create_user(db, email, password, diet, allergens, city, budget=None, address=None):
    city = rules.normalise_city(city)
    centre = db.execute("select avg(lat) lat, avg(lng) lng from restaurants where city = %s", (city,)).fetchone()
    row = db.execute(
        "insert into users (email, password_hash, diet, allergens, city, address, lat, lng, budget) "
        "values (%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict (email) do nothing returning id",
        (email.lower(), hash_password(password) if password else None, diet, rules.normalise_allergens(allergens),
         city, address or f"Default address, {city}", centre["lat"], centre["lng"], budget)).fetchone()
    return row["id"] if row else None
