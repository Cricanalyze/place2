"""Prints Clerk sign-in tickets (1h) for the 4 role test users, for UI testing."""
import json
import os
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
H = {"Authorization": "Bearer " + os.environ["CLERK_SECRET_KEY"], "User-Agent": "placemate-test"}
USERS = {"admin": "pm.admin+clerk_test@example.com", "college": "pm.tpo+clerk_test@example.com",
         "company": "pm.hr+clerk_test@example.com", "student": "pm.student+clerk_test@example.com"}
out = {}
for k, email in USERS.items():
    uid = requests.get("https://api.clerk.com/v1/users", params={"email_address": email}, headers=H, timeout=15).json()[0]["id"]
    r = requests.post("https://api.clerk.com/v1/sign_in_tokens", json={"user_id": uid, "expires_in_seconds": 3600}, headers=H, timeout=15)
    out[k] = r.json()["token"]
print(json.dumps(out))
