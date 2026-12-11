import os
import datetime as dt

import bcrypt
import jwt
from fastapi import FastAPI, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from supabase import create_client

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_SERVICE_KEY = os.environ["SUPABASE_SERVICE_KEY"]  # backend only, never expose to frontend
JWT_SECRET = os.environ["JWT_SECRET"]                      # long random string
JWT_ALG = "HS256"
TOKEN_EXPIRE_HOURS = 24 * 7

db = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)
app = FastAPI(title="Notes API")
bearer = HTTPBearer()


# ---------- Models ----------

class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_]+$")
    password: str = Field(min_length=8, max_length=128)


class NoteIn(BaseModel):
    title: str = Field(default="Untitled", max_length=200)
    content: str = Field(default="", max_length=100_000)


# ---------- Auth helpers ----------

def make_token(user_id: str, username: str) -> str:
    payload = {
        "sub": user_id,
        "username": username,
        "exp": dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=TOKEN_EXPIRE_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def current_user_id(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> str:
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALG])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return payload["sub"]


def utcnow_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


# ---------- Auth endpoints ----------

@app.post("/api/register", status_code=201)
def register(body: Credentials):
    username = body.username.lower()
    existing = db.table("users").select("id").eq("username", username).execute().data
    if existing:
        raise HTTPException(status_code=409, detail="Username already taken")

    password_hash = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode()
    user = db.table("users").insert({"username": username, "password_hash": password_hash}).execute().data[0]
    return {"token": make_token(user["id"], username), "username": username}


@app.post("/api/login")
def login(body: Credentials):
    username = body.username.lower()
    rows = db.table("users").select("*").eq("username", username).execute().data
    # Same error for unknown user and wrong password, so usernames are not leaked.
    if not rows or not bcrypt.checkpw(body.password.encode(), rows[0]["password_hash"].encode()):
        raise HTTPException(status_code=401, detail="Invalid username or password")

    user = rows[0]
    return {"token": make_token(user["id"], username), "username": username}


@app.get("/api/me")
def me(user_id: str = Depends(current_user_id)):
    rows = db.table("users").select("username").eq("id", user_id).execute().data
    if not rows:
        raise HTTPException(status_code=401, detail="User no longer exists")
    return {"username": rows[0]["username"]}


# ---------- Notes endpoints ----------

def get_owned_note(note_id: str, user_id: str) -> dict:
    rows = (
        db.table("notes").select("*")
        .eq("id", note_id).eq("user_id", user_id)
        .execute().data
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Note not found")
    return rows[0]


@app.get("/api/notes")
def list_notes(user_id: str = Depends(current_user_id)):
    return (
        db.table("notes").select("id, title, updated_at")
        .eq("user_id", user_id)
        .order("updated_at", desc=True)
        .execute().data
    )


@app.post("/api/notes", status_code=201)
def create_note(body: NoteIn, user_id: str = Depends(current_user_id)):
    row = {"user_id": user_id, "title": body.title or "Untitled", "content": body.content}
    return db.table("notes").insert(row).execute().data[0]


@app.get("/api/notes/{note_id}")
def read_note(note_id: str, user_id: str = Depends(current_user_id)):
    return get_owned_note(note_id, user_id)


@app.put("/api/notes/{note_id}")
def update_note(note_id: str, body: NoteIn, user_id: str = Depends(current_user_id)):
    get_owned_note(note_id, user_id)  # ownership check
    changes = {
        "title": body.title or "Untitled",
        "content": body.content,
        "updated_at": utcnow_iso(),
    }
    return db.table("notes").update(changes).eq("id", note_id).execute().data[0]


@app.delete("/api/notes/{note_id}", status_code=204)
def delete_note(note_id: str, user_id: str = Depends(current_user_id)):
    get_owned_note(note_id, user_id)
    db.table("notes").delete().eq("id", note_id).execute()


# ---------- Local development only ----------
# On Vercel, the public/ folder is served directly, so this mount is skipped.
if not os.environ.get("VERCEL") and os.path.isdir("public"):
    app.mount("/", StaticFiles(directory="public", html=True), name="static")
