import os
import uuid
import logging
from datetime import datetime, timezone

import requests
from fastapi import Depends, HTTPException
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument

from clerk_auth import require_user

logger = logging.getLogger("placemate")
client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]

ROLES = ["super_admin", "college", "company", "student"]
ENV = "live" if os.environ.get("CLERK_PUBLISHABLE_KEY", "").startswith("pk_live_") else "preview"
IN_ENV = {"env": {"$in": [ENV, None]}}

APP_STATUSES = ["applied", "under_review", "shortlisted", "interview_scheduled", "interview_completed",
                "selected", "offered", "hired", "rejected"]
PLACED_STATUSES = ["offered", "hired"]
NOPROJ = {"_id": 0}


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


def _clerk_user(user_id: str) -> dict:
    r = requests.get(f"https://api.clerk.com/v1/users/{user_id}", timeout=10,
                     headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "placemate-app"})
    r.raise_for_status()
    return r.json()


async def current_member(user: dict = Depends(require_user)) -> dict:
    uid = user["user_id"]
    member = await db.users.find_one({"user_id": uid}, NOPROJ)
    if member is None:
        cu = _clerk_user(uid)
        admins = {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}
        emails = cu.get("email_addresses", [])
        primary = next((e for e in emails if e["id"] == cu.get("primary_email_address_id")), emails[0] if emails else {})
        email = (primary.get("email_address") or "").lower()
        is_admin = any(e["email_address"].lower() in admins and (e.get("verification") or {}).get("status") == "verified" for e in emails)
        name = " ".join(x for x in [cu.get("first_name"), cu.get("last_name")] if x) or email.split("@")[0]
        doc = {"id": new_id(), "user_id": uid, "email": email, "name": name, "role": "super_admin" if is_admin else "",
               "status": "active", "org_id": None, "env": ENV, "created_at": now()}
        member = await db.users.find_one_and_update({"user_id": uid}, {"$setOnInsert": doc}, upsert=True,
                                                    projection=NOPROJ, return_document=ReturnDocument.AFTER)
    if member.get("status") == "suspended":
        raise HTTPException(status_code=403, detail="Your account has been suspended")
    if member.get("env") != ENV:
        await db.users.update_one({"user_id": uid}, {"$set": {"env": ENV}})
    member["role"] = member.get("role") if member.get("role") in ROLES else ""
    return member


ORG_COLL = {"college": "colleges", "company": "companies", "student": "students"}


async def load_org(member: dict):
    coll = ORG_COLL.get(member["role"])
    if not coll or not member.get("org_id"):
        return None
    return await db[coll].find_one({"id": member["org_id"]}, NOPROJ)


def require_role(*roles: str, approved: bool = True):
    async def check(member: dict = Depends(current_member)) -> dict:
        if member["role"] not in roles:
            raise HTTPException(status_code=403, detail="Not allowed")
        if member["role"] != "super_admin":
            org = await load_org(member)
            if org is None:
                raise HTTPException(status_code=403, detail="Complete your registration first")
            if approved and member["role"] in ("college", "company") and org.get("status") != "approved":
                raise HTTPException(status_code=403, detail="Your account is awaiting Super Admin approval")
            member["org"] = org
        return member
    return check


async def notify(user_ids, title: str, body: str = "", link: str = ""):
    docs = [{"id": new_id(), "user_id": u, "title": title, "body": body, "link": link, "read": False, "created_at": now()}
            for u in {u for u in user_ids if u}]
    if docs:
        await db.notifications.insert_many(docs)


async def org_user_ids(role: str, org_id: str) -> list:
    return [u["user_id"] async for u in db.users.find({"role": role, "org_id": org_id}, {"user_id": 1})]


async def notify_org(role: str, org_id: str, title: str, body: str = "", link: str = ""):
    await notify(await org_user_ids(role, org_id), title, body, link)


async def audit(actor: dict, action: str, target: str = "", meta: dict | None = None):
    await db.audit_logs.insert_one({"id": new_id(), "actor_id": actor.get("user_id"), "actor_email": actor.get("email"),
                                    "actor_role": actor.get("role"), "action": action, "target": target,
                                    "meta": meta or {}, "created_at": now()})


def _norm(v) -> str:
    return str(v or "").strip().lower()


def check_eligibility(student: dict, job: dict) -> list:
    reasons = []
    if job.get("status") != "published":
        reasons.append("This job is not accepting applications right now")
    if job.get("deadline") and job["deadline"] < datetime.now(timezone.utc).date().isoformat():
        reasons.append("The application deadline has passed")
    courses = [_norm(c) for c in job.get("eligible_courses") or []]
    if courses and _norm(student.get("course")) not in courses:
        reasons.append(f"Course '{student.get('course') or '-'}' is not eligible")
    branches = [_norm(b) for b in job.get("eligible_branches") or []]
    if branches and _norm(student.get("department")) not in branches:
        reasons.append(f"Branch '{student.get('department') or '-'}' is not eligible")
    if job.get("min_cgpa") and float(student.get("cgpa") or 0) < float(job["min_cgpa"]):
        reasons.append(f"Minimum CGPA required is {job['min_cgpa']} (yours: {student.get('cgpa') or 0})")
    if job.get("max_backlogs") is not None and int(student.get("backlogs") or 0) > int(job["max_backlogs"]):
        reasons.append(f"Maximum {job['max_backlogs']} active backlogs allowed (yours: {student.get('backlogs') or 0})")
    years = [int(y) for y in job.get("graduation_years") or []]
    if years and int(student.get("graduation_year") or 0) not in years:
        reasons.append(f"Only graduation year(s) {', '.join(map(str, years))} are eligible")
    return reasons


def public_question(q: dict) -> dict:
    return {k: q.get(k) for k in ("id", "type", "category", "text", "options", "marks")}


def grade(assessment: dict, answers: dict) -> dict:
    score, total, neg = 0.0, 0.0, assessment.get("negative_marking") and float(assessment.get("negative_fraction") or 0.25)
    pending = 0
    for q in assessment.get("questions", []):
        marks = float(q.get("marks") or 1)
        if q["type"] == "coding":
            pending += 1
            continue
        total += marks
        a = answers.get(q["id"])
        if a in (None, "", []):
            continue
        if q["type"] == "short":
            ok = _norm(a) in [_norm(x) for x in q.get("accepted_answers") or []]
        elif q["type"] == "msq":
            ok = sorted(a if isinstance(a, list) else [a]) == sorted(q.get("correct") or [])
        else:
            ok = a in (q.get("correct") or [])
        score += marks if ok else (-marks * neg if neg else 0)
    score = max(score, 0.0)
    pct = round(score / total * 100, 2) if total else 0.0
    return {"score": round(score, 2), "total": total, "pct": pct,
            "passed": pct >= float(assessment.get("passing_pct") or 0), "pending_manual": pending}
