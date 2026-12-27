import contextlib, os, secrets
from typing import Literal
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, Field
from . import auth, service
from .db import connect
from .mcp_server import mcp

# Host checking is off because the server is public and every /mcp request needs a bearer token.
mcp_app = mcp.streamable_http_app(streamable_http_path="/mcp", stateless_http=True, json_response=True,
                                  transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))

@contextlib.asynccontextmanager
async def lifespan(_):
    async with mcp.session_manager.run():
        yield

app = FastAPI(title="Twiggy Commerce API", lifespan=lifespan)

def _token_is_valid(header):
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return False
    with connect() as db:
        return auth.user_for_token(db, token) is not None

class McpAuth:
    """Rejects bad tokens with 401 before the MCP layer sees the request."""
    def __init__(self, inner): self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"].rstrip("/") == "/mcp":
            header = dict(scope["headers"]).get(b"authorization", b"").decode("latin-1")
            if not await run_in_threadpool(_token_is_valid, header):
                reply = JSONResponse({"error": "unauthorized"}, 401, headers={"WWW-Authenticate": "Bearer"})
                return await reply(scope, receive, send)
        await self.inner(scope, receive, send)

app.add_middleware(McpAuth)  # added before CORS, so CORS stays outermost
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(","),
                   allow_methods=["*"], allow_headers=["*"])
Diet = Literal["veg", "jain", "eggetarian", "nonveg"]

@app.exception_handler(service.Refused)
def refused(_, e):
    return JSONResponse({"error": e.code, "message": e.message}, status_code=e.status)

@app.exception_handler(ValueError)
def bad_value(_, e):
    return JSONResponse({"error": "invalid", "message": str(e)}, status_code=422)

def get_db():
    with connect() as db:
        yield db

# scope="function" commits BEFORE the response is sent.
DB = Depends(get_db, scope="function")

def current_user(cred: HTTPAuthorizationCredentials = Depends(HTTPBearer()), db=DB):
    user = auth.user_for_token(db, cred.credentials)
    if not user: raise HTTPException(401, "Invalid or expired token")
    service.rate_limit(user["id"])
    return user

User = Depends(current_user, scope="function")

class Profile(BaseModel):
    diet: Diet
    allergens: list[str] = []
    city: str
    budget: int | None = Field(None, gt=0)

class Signup(Profile):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=8, max_length=128)
    address: str | None = Field(None, max_length=200)

class Login(BaseModel):
    email: str
    password: str = Field(max_length=128)

class Quantity(BaseModel):
    quantity: int = Field(ge=0, le=50)

class Place(BaseModel):
    confirmation_id: str
    high_value_confirmed: bool = False

@app.get("/health")
def health(): return {"ok": True}

@app.get("/api/meta")
def meta(db=DB):
    counts = db.execute("select (select count(*) from restaurants) restaurants, (select count(*) from dishes) dishes, "
                        "(select count(*) from restaurants where flagged) flagged_restaurants").fetchone()
    return {"database": "ok", **counts, "enforce_hours": os.getenv("ENFORCE_HOURS", "1") != "0",
            "mcp_mounted": any(getattr(r, "app", None) is mcp_app for r in app.routes)}

@app.post("/api/signup", status_code=201)
def signup(body: Signup, db=DB):
    uid = auth.create_user(db, **body.model_dump())
    if not uid: raise HTTPException(409, "Email already registered")
    return {"token": auth.issue_token(db, uid)}

@app.post("/api/login")
def login(body: Login, db=DB):
    u = db.execute("select id, password_hash from users where email = %s", (body.email.lower(),)).fetchone()
    if not u or not u["password_hash"] or not auth.check_password(body.password, u["password_hash"]):
        raise HTTPException(401, "Wrong email or password")
    return {"token": auth.issue_token(db, u["id"])}

@app.post("/api/eval/token")
def eval_token(body: Profile, db=DB):
    uid = auth.create_user(db, f"eval-{secrets.token_hex(8)}@eval.local", None, **body.model_dump())
    return {"token": auth.issue_token(db, uid)}

@app.get("/api/me")
def me(user=User):
    return {k: user[k] for k in ("email", "diet", "allergens", "city", "address", "budget")}

@app.get("/api/restaurants")
def restaurants(cuisine: str | None = None, min_rating: float = 0, open_only: bool = True,
                limit: int = Query(20, ge=1, le=120), user=User, db=DB):
    return service.search_restaurants(db, user, cuisine, min_rating, open_only, limit)

@app.get("/api/restaurants/{rid}/menu")
def menu(rid: str, user=User, db=DB): return service.get_menu(db, user, rid)

@app.get("/api/dishes")
def dishes(q: str | None = None, cuisine: str | None = None, veg: bool = False, jain: bool = False,
           max_price: int | None = None, min_rating: float = 0, min_spice: int | None = None,
           max_eta: int | None = None, limit: int = Query(20, ge=1, le=100), user=User, db=DB):
    return service.search_dishes(db, user, q, cuisine, veg, jain, max_price, min_rating, min_spice, max_eta, limit)

@app.get("/api/cart")
def cart(user=User, db=DB): return service.view_cart(db, user)

@app.put("/api/cart/items/{dish_id}")
def set_item(dish_id: str, body: Quantity, user=User, db=DB):
    return service.set_cart_item(db, user, dish_id, body.quantity)

@app.delete("/api/cart")
def clear(user=User, db=DB): return service.clear_cart(db, user)

@app.post("/api/orders/preview")
def preview(user=User, db=DB): return service.preview_order(db, user)

@app.post("/api/orders", status_code=201)
def place(body: Place, user=User, db=DB):
    return service.place_order(db, user, body.confirmation_id, body.high_value_confirmed)

@app.get("/api/orders/{order_id}")
def track(order_id: int, user=User, db=DB): return service.track_order(db, user, order_id)

@app.post("/api/orders/{order_id}/cancel")
def cancel(order_id: int, user=User, db=DB): return service.cancel_order(db, user, order_id)

app.mount("/", mcp_app)  # keep last: REST routes are matched first
