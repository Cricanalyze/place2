# Shared fixtures: Clerk-backed API clients per role, new-user factory, cleanup
import os
import time
import uuid
import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = BASE_URL + "/api"
SK = os.environ["CLERK_SECRET_KEY"]
CH = {"Authorization": "Bearer " + SK, "User-Agent": "placemate-test", "Content-Type": "application/json"}
CLERK = "https://api.clerk.com/v1"

USERS = {"admin": "pm.admin+clerk_test@example.com", "college": "pm.tpo+clerk_test@example.com",
         "company": "pm.hr+clerk_test@example.com", "student": "pm.student+clerk_test@example.com"}


def clerk_uid(email):
    r = requests.get(f"{CLERK}/users", params={"email_address": email}, headers=CH, timeout=15)
    r.raise_for_status()
    return r.json()[0]["id"]


class Client:
    """requests wrapper that refreshes Clerk session JWT (60s lifetime)."""

    def __init__(self, user_id):
        self.user_id = user_id
        r = requests.post(f"{CLERK}/sessions", json={"user_id": user_id}, headers=CH, timeout=15)
        r.raise_for_status()
        self.sid = r.json()["id"]
        self._tok, self._at = None, 0

    def token(self):
        if time.time() - self._at > 40:
            r = requests.post(f"{CLERK}/sessions/{self.sid}/tokens", headers=CH, timeout=15)
            r.raise_for_status()
            self._tok, self._at = r.json()["jwt"], time.time()
        return self._tok

    def req(self, method, path, **kw):
        h = kw.pop("headers", {})
        h["Authorization"] = "Bearer " + self.token()
        return requests.request(method, API + path, headers=h, timeout=60, **kw)

    def get(self, p, **kw): return self.req("GET", p, **kw)
    def post(self, p, **kw): return self.req("POST", p, **kw)
    def put(self, p, **kw): return self.req("PUT", p, **kw)
    def patch(self, p, **kw): return self.req("PATCH", p, **kw)
    def delete(self, p, **kw): return self.req("DELETE", p, **kw)


@pytest.fixture(scope="session")
def clients():
    return {k: Client(clerk_uid(v)) for k, v in USERS.items()}


@pytest.fixture(scope="session")
def admin(clients): return clients["admin"]


@pytest.fixture(scope="session")
def college(clients): return clients["college"]


@pytest.fixture(scope="session")
def company(clients): return clients["company"]


@pytest.fixture(scope="session")
def student(clients): return clients["student"]


@pytest.fixture(scope="session")
def new_user():
    """Factory: creates a fresh Clerk test user; deleted at session end."""
    created = []

    def make(prefix="test"):
        email = f"test_{prefix}_{uuid.uuid4().hex[:8]}+clerk_test@example.com"
        r = requests.post(f"{CLERK}/users", json={"email_address": [email], "password": "PlaceMate-Test-2026!",
                                                  "skip_password_checks": True, "first_name": "TEST_" + prefix}, headers=CH, timeout=15)
        r.raise_for_status()
        uid = r.json()["id"]
        created.append(uid)
        return Client(uid)

    yield make
    for uid in created:
        requests.delete(f"{CLERK}/users/{uid}", headers=CH, timeout=15)


@pytest.fixture(scope="session")
def mongo():
    from pymongo import MongoClient
    return MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
