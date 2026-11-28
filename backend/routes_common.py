import os
import hmac
import hashlib
import uuid
from typing import Literal, Optional

import razorpay
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Response
from pydantic import BaseModel, EmailStr, Field
from starlette.concurrency import run_in_threadpool

from core import db, NOPROJ, now, new_id, current_member, require_role, load_org, notify, notify_org, audit, check_eligibility
from storage import put_object, get_object, APP_NAME

router = APIRouter(prefix="/api")


class StudentReg(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^[0-9+\- ]{7,15}$")
    college_id: str
    department: str = Field(min_length=1, max_length=80)
    course: str = Field(min_length=1, max_length=80)
    graduation_year: int = Field(ge=2000, le=2100)
    cgpa: float = Field(ge=0, le=10)


class CollegeReg(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    official_email: EmailStr
    contact_person: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^[0-9+\- ]{7,15}$")
    address: str = Field(min_length=3, max_length=300)
    website: str = Field(default="", max_length=200)


class CompanyReg(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    official_email: EmailStr
    industry: str = Field(min_length=2, max_length=80)
    website: str = Field(default="", max_length=200)
    contact_person: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^[0-9+\- ]{7,15}$")


class Onboarding(BaseModel):
    role: Literal["student", "college", "company"]
    student: Optional[StudentReg] = None
    college: Optional[CollegeReg] = None
    company: Optional[CompanyReg] = None


@router.get("/me")
async def me(member: dict = Depends(current_member)):
    org = await load_org(member)
    unread = await db.notifications.count_documents({"user_id": member["user_id"], "read": False})
    return {"user": member, "org": org, "unread": unread}


@router.get("/colleges/options")
async def college_options(member: dict = Depends(current_member)):
    return await db.colleges.find({"status": "approved"}, {"_id": 0, "id": 1, "name": 1, "departments": 1}).sort("name", 1).to_list(500)


@router.post("/onboarding")
async def onboarding(body: Onboarding, member: dict = Depends(current_member)):
    if member["role"]:
        raise HTTPException(status_code=409, detail="Registration already completed")
    ts = now()
    if body.role == "student":
        s = body.student
        if not s:
            raise HTTPException(status_code=422, detail="Student details are required")
        college = await db.colleges.find_one({"id": s.college_id, "status": "approved"}, {"_id": 0})
        if not college:
            raise HTTPException(status_code=400, detail="Select a valid college")
        fields = {"name": s.full_name, "phone": s.phone, "department": s.department, "course": s.course,
                  "graduation_year": s.graduation_year, "cgpa": s.cgpa, "user_id": member["user_id"], "updated_at": ts}
        existing = await db.students.find_one({"college_id": college["id"], "email": member["email"], "user_id": None})
        if existing:
            await db.students.update_one({"id": existing["id"]}, {"$set": fields})
            org_id = existing["id"]
        else:
            org_id = new_id()
            await db.students.insert_one({"id": org_id, "college_id": college["id"], "email": member["email"], "backlogs": 0,
                                          "skills": [], "projects": "", "internships": "", "certifications": "",
                                          "linkedin": "", "github": "", "resume": None, "verified": False,
                                          "placement_status": "unplaced", "created_at": ts, **fields})
        await notify_org("college", college["id"], "New student registered", f"{s.full_name} ({s.department}) joined PlaceMate", "/college/students")
    else:
        data = body.college if body.role == "college" else body.company
        if not data:
            raise HTTPException(status_code=422, detail="Organisation details are required")
        org_id = new_id()
        doc = {"id": org_id, **data.model_dump(), "status": "pending", "owner_user_id": member["user_id"],
               "created_at": ts, "updated_at": ts}
        if body.role == "college":
            doc.update(departments=["CSE", "IT", "ECE", "EEE", "MECH", "CIVIL"], plan_id="college_starter")
            await db.colleges.insert_one(doc)
        else:
            doc.update(description="", location="", size="", logo=None, plan_id="company_free")
            await db.companies.insert_one(doc)
        admins = [u["user_id"] async for u in db.users.find({"role": "super_admin"}, {"user_id": 1})]
        await notify(admins, f"New {body.role} registration", f"{data.name} is awaiting approval", "/admin/approvals")
    await db.users.update_one({"user_id": member["user_id"], "role": ""}, {"$set": {"role": body.role, "org_id": org_id,
                              "name": (body.student.full_name if body.role == "student" else member["name"])}})
    await audit(member, f"registered_{body.role}", org_id)
    return {"ok": True, "role": body.role}


# Notifications
@router.get("/notifications")
async def list_notifications(member: dict = Depends(current_member)):
    items = await db.notifications.find({"user_id": member["user_id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"items": items, "unread": sum(1 for i in items if not i["read"])}


@router.post("/notifications/{nid}/read")
async def read_notification(nid: str, member: dict = Depends(current_member)):
    await db.notifications.update_one({"id": nid, "user_id": member["user_id"]}, {"$set": {"read": True}})
    return {"ok": True}


@router.post("/notifications/read-all")
async def read_all(member: dict = Depends(current_member)):
    await db.notifications.update_many({"user_id": member["user_id"]}, {"$set": {"read": True}})
    return {"ok": True}


# Files
ALLOWED_RESUME = {"pdf": "application/pdf", "doc": "application/msword",
                  "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
ALLOWED_IMG = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}


async def store_upload(file: UploadFile, allowed: dict, folder: str, max_mb: int) -> dict:
    ext = (file.filename or "").rsplit(".", 1)[-1].lower()
    if ext not in allowed:
        raise HTTPException(status_code=400, detail=f"Allowed file types: {', '.join(allowed)}")
    data = await file.read()
    if len(data) > max_mb * 1024 * 1024:
        raise HTTPException(status_code=400, detail=f"File must be under {max_mb} MB")
    res = await run_in_threadpool(put_object, f"{APP_NAME}/{folder}/{uuid.uuid4()}.{ext}", data, allowed[ext])
    return {"path": res["path"], "filename": file.filename, "content_type": allowed[ext], "size": len(data), "uploaded_at": now()}


@router.post("/student/resume")
async def upload_resume(file: UploadFile = File(...), member: dict = Depends(require_role("student"))):
    meta = await store_upload(file, ALLOWED_RESUME, f"resumes/{member['org_id']}", 5)
    await db.students.update_one({"id": member["org_id"]}, {"$set": {"resume": meta, "updated_at": now()}})
    return meta


@router.get("/files/resume/{student_id}")
async def download_resume(student_id: str, member: dict = Depends(current_member)):
    student = await db.students.find_one({"id": student_id}, {"_id": 0})
    if not student or not student.get("resume"):
        raise HTTPException(status_code=404, detail="Resume not found")
    role, allowed = member["role"], False
    if role == "super_admin" or (role == "student" and member["org_id"] == student_id):
        allowed = True
    elif role == "college":
        allowed = member["org_id"] == student["college_id"]
    elif role == "company":
        allowed = bool(await db.applications.find_one({"company_id": member["org_id"], "student_id": student_id}))
    if not allowed:
        raise HTTPException(status_code=404, detail="Resume not found")
    data, _ = await run_in_threadpool(get_object, student["resume"]["path"])
    return Response(content=data, media_type=student["resume"]["content_type"],
                    headers={"Content-Disposition": f'inline; filename="{student["resume"]["filename"]}"'})


@router.post("/company/logo")
async def upload_logo(file: UploadFile = File(...), member: dict = Depends(require_role("company", approved=False))):
    meta = await store_upload(file, ALLOWED_IMG, f"logos/{member['org_id']}", 2)
    await db.companies.update_one({"id": member["org_id"]}, {"$set": {"logo": meta, "updated_at": now()}})
    return meta


@router.get("/files/logo/{company_id}")
async def get_logo(company_id: str):
    c = await db.companies.find_one({"id": company_id}, {"_id": 0})
    if not c or not c.get("logo"):
        raise HTTPException(status_code=404, detail="Logo not found")
    data, _ = await run_in_threadpool(get_object, c["logo"]["path"])
    return Response(content=data, media_type=c["logo"]["content_type"], headers={"Cache-Control": "public, max-age=300"})


# Billing
def rzp_keys():
    return os.environ.get("RAZORPAY_KEY_ID", ""), os.environ.get("RAZORPAY_KEY_SECRET", "")


@router.get("/billing/plans")
async def plans(audience: Optional[str] = None):
    q = {"active": True}
    if audience:
        q["audience"] = audience
    return await db.subscription_plans.find(q, {"_id": 0}).sort("order", 1).to_list(50)


@router.get("/billing/status")
async def billing_status(member: dict = Depends(require_role("college", "company", approved=False))):
    org = member["org"]
    plan = await db.subscription_plans.find_one({"id": org.get("plan_id")}, {"_id": 0})
    sub = await db.subscriptions.find_one({"org_id": org["id"], "status": "active"}, {"_id": 0}, sort=[("created_at", -1)])
    pays = await db.payments.find({"org_id": org["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    kid, ksec = rzp_keys()
    return {"plan": plan, "subscription": sub, "payments": pays, "razorpay_enabled": bool(kid and ksec), "key_id": kid}


class OrderIn(BaseModel):
    plan_id: str


@router.post("/billing/order")
async def create_order(body: OrderIn, member: dict = Depends(require_role("college", "company"))):
    plan = await db.subscription_plans.find_one({"id": body.plan_id, "active": True, "audience": member["role"]}, {"_id": 0})
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    if plan["price"] <= 0:
        raise HTTPException(status_code=400, detail="This plan is free and needs no payment")
    kid, ksec = rzp_keys()
    if not (kid and ksec):
        raise HTTPException(status_code=503, detail="Payment integration required: Razorpay keys are not configured")
    rz = razorpay.Client(auth=(kid, ksec))
    order = await run_in_threadpool(rz.order.create, {"amount": int(plan["price"] * 100), "currency": "INR",
                                                      "receipt": f"pm_{uuid.uuid4().hex[:20]}", "payment_capture": 1})
    await db.payments.insert_one({"id": new_id(), "org_id": member["org_id"], "org_type": member["role"],
                                  "org_name": member["org"]["name"], "plan_id": plan["id"], "plan_name": plan["name"],
                                  "amount": plan["price"], "currency": "INR", "order_id": order["id"], "payment_id": None,
                                  "status": "created", "created_at": now()})
    return {"order_id": order["id"], "amount": order["amount"], "currency": "INR", "key_id": kid, "plan": plan}


class VerifyIn(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


@router.post("/billing/verify")
async def verify_payment(body: VerifyIn, member: dict = Depends(require_role("college", "company"))):
    pay = await db.payments.find_one({"order_id": body.razorpay_order_id, "org_id": member["org_id"]}, {"_id": 0})
    if not pay:
        raise HTTPException(status_code=404, detail="Order not found")
    _, ksec = rzp_keys()
    expected = hmac.new(ksec.encode(), f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, body.razorpay_signature):
        await db.payments.update_one({"id": pay["id"]}, {"$set": {"status": "failed"}})
        raise HTTPException(status_code=400, detail="Payment verification failed")
    ts = now()
    await db.payments.update_one({"id": pay["id"]}, {"$set": {"status": "paid", "payment_id": body.razorpay_payment_id, "paid_at": ts}})
    await db.subscriptions.update_many({"org_id": member["org_id"], "status": "active"}, {"$set": {"status": "replaced"}})
    await db.subscriptions.insert_one({"id": new_id(), "org_id": member["org_id"], "org_type": member["role"],
                                       "plan_id": pay["plan_id"], "status": "active", "payment_id": pay["id"], "created_at": ts})
    coll = "colleges" if member["role"] == "college" else "companies"
    await db[coll].update_one({"id": member["org_id"]}, {"$set": {"plan_id": pay["plan_id"]}})
    await audit(member, "subscription_paid", pay["plan_id"], {"amount": pay["amount"]})
    return {"ok": True}


@router.post("/billing/downgrade-free")
async def downgrade_free(member: dict = Depends(require_role("company"))):
    await db.companies.update_one({"id": member["org_id"]}, {"$set": {"plan_id": "company_free"}})
    return {"ok": True}
