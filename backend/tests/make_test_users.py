"""Creates Clerk test users and maps them to demo orgs. Usage: python make_test_users.py"""
import os
import json
import urllib.request
import urllib.error
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
SK = os.environ["CLERK_SECRET_KEY"]
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, data=json.dumps(body).encode() if body else None, method=method,
                                 headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json", "User-Agent": "placemate-test"})
    return json.load(urllib.request.urlopen(req))


def get_or_create(email):
    found = bapi(f"/users?email_address={email}", method="GET")
    if found:
        return found[0]["id"]
    return bapi("/users", {"email_address": [email], "password": "PlaceMate-Test-2026!", "skip_password_checks": True})["id"]


USERS = [("pm.admin+clerk_test@example.com", "super_admin", None, "Test Admin"),
         ("pm.tpo+clerk_test@example.com", "college", "demo-college", "Test TPO"),
         ("pm.hr+clerk_test@example.com", "company", "demo-company", "Test HR"),
         ("pm.student+clerk_test@example.com", "student", "test-student-1", "Test Student")]

out = {}
for email, role, org, name in USERS:
    uid = get_or_create(email)
    if role == "student":
        db.students.update_one({"id": org}, {"$setOnInsert": {
            "id": org, "college_id": "demo-college", "user_id": uid, "name": name, "email": email, "phone": "9000000099",
            "department": "CSE", "course": "B.Tech", "graduation_year": 2027, "cgpa": 8.2, "backlogs": 0, "skills": ["Python"],
            "projects": "", "internships": "", "certifications": "", "linkedin": "", "github": "", "resume": None, "verified": False,
            "placement_status": "unplaced", "created_at": "2026-01-01T00:00:00+00:00", "updated_at": "2026-01-01T00:00:00+00:00"}}, upsert=True)
    db.users.update_one({"user_id": uid}, {"$set": {"user_id": uid, "email": email, "name": name, "role": role, "org_id": org,
                                                    "status": "active", "env": "preview"}, "$setOnInsert": {"id": uid, "created_at": "2026-01-01T00:00:00+00:00"}}, upsert=True)
    out[role] = uid
print(json.dumps(out))
