from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import db, now, require_role, notify_org, audit, IN_ENV

router = APIRouter(prefix="/api/admin")
admin = require_role("super_admin")


@router.get("/dashboard")
async def dashboard(member: dict = Depends(admin)):
    paid = [p["amount"] async for p in db.payments.find({"status": "paid"}, {"amount": 1})]
    return {"total_users": await db.users.count_documents(IN_ENV),
            "total_students": await db.students.count_documents({}),
            "total_colleges": await db.colleges.count_documents({}),
            "total_companies": await db.companies.count_documents({}),
            "active_jobs": await db.jobs.count_documents({"status": "published"}),
            "total_assessments": await db.assessments.count_documents({}),
            "total_applications": await db.applications.count_documents({}),
            "total_placements": await db.offers.count_documents({}),
            "revenue": sum(paid),
            "pending_colleges": await db.colleges.count_documents({"status": "pending"}),
            "pending_companies": await db.companies.count_documents({"status": "pending"})}


@router.get("/users")
async def users(role: str = "", q: str = "", member: dict = Depends(admin)):
    query = dict(IN_ENV)
    if role:
        query["role"] = role
    if q:
        query["$or"] = [{"email": {"$regex": q, "$options": "i"}}, {"name": {"$regex": q, "$options": "i"}}]
    return await db.users.find(query, {"_id": 0}).sort("created_at", -1).to_list(5000)


class UserStatusIn(BaseModel):
    status: Literal["active", "suspended"]


@router.patch("/users/{user_id}/status")
async def user_status(user_id: str, body: UserStatusIn, member: dict = Depends(admin)):
    if user_id == member["user_id"]:
        raise HTTPException(status_code=400, detail="You cannot suspend your own account")
    r = await db.users.update_one({"user_id": user_id, **IN_ENV}, {"$set": {"status": body.status}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="User not found")
    await audit(member, f"user_{body.status}", user_id)
    return {"ok": True}


@router.get("/orgs/{kind}")
async def orgs(kind: Literal["colleges", "companies"], status: str = "", member: dict = Depends(admin)):
    q = {"status": status} if status else {}
    items = await db[kind].find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    for o in items:
        if kind == "colleges":
            o["students"] = await db.students.count_documents({"college_id": o["id"]})
        else:
            o["jobs"] = await db.jobs.count_documents({"company_id": o["id"]})
    return items


class OrgStatusIn(BaseModel):
    status: Literal["approved", "rejected", "suspended", "pending"]
    reason: str = Field(default="", max_length=500)


@router.patch("/orgs/{kind}/{org_id}/status")
async def org_status(kind: Literal["colleges", "companies"], org_id: str, body: OrgStatusIn, member: dict = Depends(admin)):
    r = await db[kind].update_one({"id": org_id}, {"$set": {"status": body.status, "status_reason": body.reason, "reviewed_at": now()}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Organisation not found")
    if kind == "companies" and body.status in ("suspended", "rejected"):
        await db.jobs.update_many({"company_id": org_id, "status": "published"}, {"$set": {"status": "paused"}})
    role = "college" if kind == "colleges" else "company"
    await notify_org(role, org_id, f"Account {body.status}", body.reason or f"Your {role} account was {body.status} by PlaceMate", "/")
    await audit(member, f"{role}_{body.status}", org_id, {"reason": body.reason})
    return {"ok": True}


@router.get("/jobs")
async def jobs(member: dict = Depends(admin)):
    items = await db.jobs.find({}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    for j in items:
        j["applications"] = await db.applications.count_documents({"job_id": j["id"]})
    return items


@router.get("/activity")
async def activity(member: dict = Depends(admin)):
    return await db.audit_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(300)


@router.get("/payments")
async def payments(member: dict = Depends(admin)):
    return await db.payments.find({}, {"_id": 0}).sort("created_at", -1).to_list(2000)


@router.get("/plans")
async def plans(member: dict = Depends(admin)):
    return await db.subscription_plans.find({}, {"_id": 0}).sort([("audience", 1), ("order", 1)]).to_list(50)


class PlanIn(BaseModel):
    price: float = Field(ge=0, le=10000000)
    period: Literal["month", "year"]
    active: bool
    active_jobs: Optional[int] = Field(default=None, ge=1, le=100000)


@router.put("/plans/{plan_id}")
async def update_plan(plan_id: str, body: PlanIn, member: dict = Depends(admin)):
    upd = {"price": body.price, "period": body.period, "active": body.active, "updated_at": now()}
    if body.active_jobs is not None:
        upd["limits.active_jobs"] = body.active_jobs
    r = await db.subscription_plans.update_one({"id": plan_id}, {"$set": upd})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Plan not found")
    await audit(member, "plan_updated", plan_id, upd)
    return {"ok": True}


@router.get("/analytics")
async def analytics(member: dict = Depends(admin)):
    roles = {}
    async for u in db.users.find(IN_ENV, {"role": 1}):
        r = u.get("role") or "unassigned"
        roles[r] = roles.get(r, 0) + 1
    by_month = {}
    async for a in db.applications.find({}, {"created_at": 1}):
        k = a["created_at"][:7]
        by_month[k] = by_month.get(k, 0) + 1
    statuses = {}
    async for a in db.applications.find({}, {"status": 1}):
        statuses[a["status"]] = statuses.get(a["status"], 0) + 1
    return {"roles": [{"role": k, "count": v} for k, v in roles.items()],
            "applications_by_month": [{"month": k, "count": by_month[k]} for k in sorted(by_month)],
            "status_breakdown": [{"status": k, "count": v} for k, v in statuses.items()]}
