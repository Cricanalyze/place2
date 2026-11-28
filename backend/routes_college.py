import csv
import io
from typing import List, Literal, Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Response
from pydantic import BaseModel, EmailStr, Field

from core import db, now, new_id, require_role, audit, check_eligibility, PLACED_STATUSES

router = APIRouter(prefix="/api/college")
college = require_role("college")
college_any = require_role("college", approved=False)


class CollegeProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    contact_person: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^[0-9+\- ]{7,15}$")
    address: str = Field(min_length=3, max_length=300)
    website: str = Field(default="", max_length=200)


class DepartmentsIn(BaseModel):
    departments: List[str] = Field(max_length=100)


@router.get("/profile")
async def get_profile(member: dict = Depends(college_any)):
    return member["org"]


@router.put("/profile")
async def put_profile(body: CollegeProfileIn, member: dict = Depends(college_any)):
    await db.colleges.update_one({"id": member["org_id"]}, {"$set": {**body.model_dump(), "updated_at": now()}})
    return {"ok": True}


@router.put("/departments")
async def put_departments(body: DepartmentsIn, member: dict = Depends(college)):
    deps = sorted({d.strip().upper() for d in body.departments if d.strip()})
    await db.colleges.update_one({"id": member["org_id"]}, {"$set": {"departments": deps}})
    return {"departments": deps}


@router.get("/departments/stats")
async def department_stats(member: dict = Depends(college)):
    out = []
    for d in member["org"].get("departments", []):
        q = {"college_id": member["org_id"], "department": d}
        out.append({"department": d, "students": await db.students.count_documents(q),
                    "placed": await db.students.count_documents({**q, "placement_status": "placed"})})
    return out


async def _stats(cid: str) -> dict:
    students = await db.students.find({"college_id": cid}, {"_id": 0}).to_list(20000)
    jobs = await db.jobs.find({"status": "published"}, {"_id": 0}).to_list(2000)
    offers = await db.offers.find({"college_id": cid}, {"_id": 0}).to_list(20000)
    placed = sum(1 for s in students if s.get("placement_status") == "placed")
    best = {}
    for o in offers:
        best[o["student_id"]] = max(best.get(o["student_id"], 0), o["package_lpa"])
    return {"students": students, "jobs": jobs, "offers": offers, "total_students": len(students),
            "registered_students": sum(1 for s in students if s.get("user_id")),
            "eligible_students": sum(1 for s in students if any(not check_eligibility(s, j) for j in jobs)),
            "active_companies": len({j["company_id"] for j in jobs}), "available_jobs": len(jobs),
            "applications": await db.applications.count_documents({"college_id": cid}), "students_placed": placed,
            "placement_pct": round(placed / len(students) * 100, 1) if students else 0,
            "highest_package": max(best.values()) if best else 0,
            "average_package": round(sum(best.values()) / len(best), 2) if best else 0}


@router.get("/dashboard")
async def dashboard(member: dict = Depends(college)):
    st = await _stats(member["org_id"])
    recent = await db.applications.find({"college_id": member["org_id"]}, {"_id": 0}).sort("updated_at", -1).to_list(6)
    return {k: v for k, v in st.items() if k not in ("students", "jobs", "offers")} | {"recent_activity": recent}


class StudentIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    phone: str = Field(default="", max_length=15)
    department: str = Field(min_length=1, max_length=80)
    course: str = Field(min_length=1, max_length=80)
    graduation_year: int = Field(ge=2000, le=2100)
    cgpa: float = Field(ge=0, le=10)
    backlogs: int = Field(default=0, ge=0, le=50)
    placement_status: Literal["unplaced", "placed", "opted_out"] = "unplaced"


def _new_student(cid: str, data: dict) -> dict:
    ts = now()
    return {"id": new_id(), "college_id": cid, "user_id": None, "skills": [], "projects": "", "internships": "",
            "certifications": "", "linkedin": "", "github": "", "resume": None, "verified": False, "created_at": ts,
            "updated_at": ts, **data}


@router.get("/students")
async def list_students(department: str = "", graduation_year: int = 0, min_cgpa: float = 0, placement_status: str = "",
                        q: str = "", member: dict = Depends(college)):
    query = {"college_id": member["org_id"]}
    if department:
        query["department"] = department
    if graduation_year:
        query["graduation_year"] = graduation_year
    if min_cgpa:
        query["cgpa"] = {"$gte": min_cgpa}
    if placement_status:
        query["placement_status"] = placement_status
    if q:
        query["$or"] = [{"name": {"$regex": q, "$options": "i"}}, {"email": {"$regex": q, "$options": "i"}}]
    return await db.students.find(query, {"_id": 0}).sort("name", 1).to_list(5000)


@router.post("/students")
async def add_student(body: StudentIn, member: dict = Depends(college)):
    data = body.model_dump()
    data["email"] = data["email"].lower()
    if await db.students.find_one({"college_id": member["org_id"], "email": data["email"]}):
        raise HTTPException(status_code=409, detail="A student with this email already exists")
    doc = _new_student(member["org_id"], data)
    await db.students.insert_one({**doc})
    await audit(member, "student_added", doc["id"])
    return doc


async def own_student(sid: str, member: dict) -> dict:
    s = await db.students.find_one({"id": sid, "college_id": member["org_id"]}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Student not found")
    return s


@router.put("/students/{sid}")
async def edit_student(sid: str, body: StudentIn, member: dict = Depends(college)):
    s = await own_student(sid, member)
    data = body.model_dump()
    data["email"] = data["email"].lower()
    if s.get("user_id"):
        data["email"] = s["email"]
    await db.students.update_one({"id": sid}, {"$set": {**data, "updated_at": now()}})
    return {"ok": True}


class VerifyIn(BaseModel):
    verified: bool


@router.post("/students/{sid}/verify")
async def verify_student(sid: str, body: VerifyIn, member: dict = Depends(college)):
    await own_student(sid, member)
    await db.students.update_one({"id": sid}, {"$set": {"verified": body.verified, "verified_at": now()}})
    await audit(member, "student_verified" if body.verified else "student_unverified", sid)
    return {"ok": True}


@router.get("/students/{sid}")
async def student_history(sid: str, member: dict = Depends(college)):
    s = await own_student(sid, member)
    return {"student": s,
            "applications": await db.applications.find({"student_id": sid}, {"_id": 0}).sort("created_at", -1).to_list(200),
            "attempts": await db.attempts.find({"student_id": sid, "status": "submitted"}, {"_id": 0, "answers": 0}).to_list(200),
            "interviews": await db.interviews.find({"student_id": sid}, {"_id": 0}).to_list(200),
            "offers": await db.offers.find({"student_id": sid}, {"_id": 0}).to_list(50)}


REQUIRED_COLS = ["name", "email", "department", "course", "graduation_year", "cgpa"]


@router.post("/students/bulk")
async def bulk_upload(file: UploadFile = File(...), member: dict = Depends(college)):
    raw = await file.read()
    name = (file.filename or "").lower()
    try:
        df = pd.read_excel(io.BytesIO(raw)) if name.endswith((".xlsx", ".xls")) else pd.read_csv(io.BytesIO(raw))
    except Exception:
        raise HTTPException(status_code=400, detail="Could not read the file. Upload a CSV or Excel (.xlsx) file")
    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]
    missing = [c for c in REQUIRED_COLS if c not in df.columns]
    if missing:
        raise HTTPException(status_code=400, detail=f"Missing columns: {', '.join(missing)}")
    created, updated, errors = 0, 0, []
    for i, row in enumerate(df.fillna("").to_dict("records"), start=2):
        try:
            data = StudentIn(name=str(row["name"]).strip(), email=str(row["email"]).strip(), phone=str(row.get("phone", "")).strip()[:15],
                             department=str(row["department"]).strip().upper(), course=str(row["course"]).strip(),
                             graduation_year=int(float(row["graduation_year"])), cgpa=float(row["cgpa"]),
                             backlogs=int(float(row.get("backlogs") or 0))).model_dump()
        except Exception as e:
            errors.append({"row": i, "error": str(e).split("\n")[0][:200]})
            continue
        data["email"] = data["email"].lower()
        existing = await db.students.find_one({"college_id": member["org_id"], "email": data["email"]}, {"id": 1})
        if existing:
            data.pop("placement_status")
            await db.students.update_one({"id": existing["id"]}, {"$set": {**data, "updated_at": now()}})
            updated += 1
        else:
            await db.students.insert_one(_new_student(member["org_id"], data))
            created += 1
    await audit(member, "students_bulk_upload", "", {"created": created, "updated": updated, "errors": len(errors)})
    return {"created": created, "updated": updated, "errors": errors}


@router.get("/jobs")
async def jobs(member: dict = Depends(college)):
    students = await db.students.find({"college_id": member["org_id"]}, {"_id": 0}).to_list(20000)
    items = await db.jobs.find({"status": {"$in": ["published", "paused", "closed"]}}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    for j in items:
        j["eligible_students"] = sum(1 for s in students if not check_eligibility(s, {**j, "status": "published"}))
        j["applications"] = await db.applications.count_documents({"job_id": j["id"], "college_id": member["org_id"]})
    return items


class DriveIn(BaseModel):
    title: str = Field(min_length=2, max_length=150)
    description: str = Field(default="", max_length=3000)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    departments: List[str] = Field(default_factory=list)
    graduation_year: Optional[int] = Field(default=None, ge=2000, le=2100)
    min_cgpa: float = Field(default=0, ge=0, le=10)
    max_backlogs: int = Field(default=0, ge=0, le=50)
    job_ids: List[str] = Field(default_factory=list)
    status: Literal["upcoming", "ongoing", "completed", "cancelled"] = "upcoming"


async def _drive_stats(d: dict, cid: str) -> dict:
    q = {"college_id": cid, "cgpa": {"$gte": d.get("min_cgpa") or 0}, "backlogs": {"$lte": d.get("max_backlogs") or 0}}
    if d.get("departments"):
        q["department"] = {"$in": d["departments"]}
    if d.get("graduation_year"):
        q["graduation_year"] = d["graduation_year"]
    d["eligible_students"] = await db.students.count_documents(q)
    d["registered"] = await db.students.count_documents({**q, "user_id": {"$ne": None}})
    d["applications"] = await db.applications.count_documents({"college_id": cid, "job_id": {"$in": d.get("job_ids", [])}})
    d["jobs"] = await db.jobs.find({"id": {"$in": d.get("job_ids", [])}}, {"_id": 0, "id": 1, "title": 1, "company_name": 1}).to_list(50)
    return d


@router.get("/drives")
async def list_drives(member: dict = Depends(college)):
    drives = await db.drives.find({"college_id": member["org_id"]}, {"_id": 0}).sort("date", -1).to_list(500)
    return [await _drive_stats(d, member["org_id"]) for d in drives]


async def _valid_jobs(ids):
    return [j["id"] async for j in db.jobs.find({"id": {"$in": ids}, "status": {"$ne": "draft"}}, {"id": 1})]


@router.post("/drives")
async def create_drive(body: DriveIn, member: dict = Depends(college)):
    d = {"id": new_id(), "college_id": member["org_id"], **body.model_dump(), "created_at": now()}
    d["job_ids"] = await _valid_jobs(d["job_ids"])
    await db.drives.insert_one({**d})
    await audit(member, "drive_created", d["id"])
    return d


@router.put("/drives/{did}")
async def update_drive(did: str, body: DriveIn, member: dict = Depends(college)):
    data = body.model_dump()
    data["job_ids"] = await _valid_jobs(data["job_ids"])
    r = await db.drives.update_one({"id": did, "college_id": member["org_id"]}, {"$set": {**data, "updated_at": now()}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Drive not found")
    return {"ok": True}


@router.delete("/drives/{did}")
async def delete_drive(did: str, member: dict = Depends(college)):
    r = await db.drives.delete_one({"id": did, "college_id": member["org_id"]})
    if not r.deleted_count:
        raise HTTPException(status_code=404, detail="Drive not found")
    return {"ok": True}


@router.get("/applications")
async def applications(status: str = "", department: str = "", member: dict = Depends(college)):
    q = {"college_id": member["org_id"]}
    if status:
        q["status"] = status
    if department:
        q["department"] = department
    return await db.applications.find(q, {"_id": 0}).sort("updated_at", -1).to_list(5000)


@router.get("/interviews")
async def interviews(member: dict = Depends(college)):
    return await db.interviews.find({"college_id": member["org_id"]}, {"_id": 0, "feedback": 0, "rating": 0}).sort("date", 1).to_list(5000)


@router.get("/placements")
async def placements(member: dict = Depends(college)):
    return await db.offers.find({"college_id": member["org_id"]}, {"_id": 0}).sort("created_at", -1).to_list(5000)


@router.get("/analytics")
async def analytics(member: dict = Depends(college)):
    cid = member["org_id"]
    st = await _stats(cid)
    deps = {}
    for s in st["students"]:
        d = deps.setdefault(s["department"], {"department": s["department"], "students": 0, "placed": 0})
        d["students"] += 1
        d["placed"] += s.get("placement_status") == "placed"
    companies = {}
    for o in st["offers"]:
        c = companies.setdefault(o["company_name"], {"company": o["company_name"], "offers": 0, "total_lpa": 0})
        c["offers"] += 1
        c["total_lpa"] += o["package_lpa"]
    apps = await db.applications.find({"college_id": cid}, {"status": 1, "history": 1}).to_list(20000)
    reached = lambda keys: sum(1 for a in apps if any(h["status"] in keys for h in a.get("history", [])))
    attempts = await db.attempts.count_documents({"college_id": cid, "status": "submitted"})
    passed = await db.attempts.count_documents({"college_id": cid, "status": "submitted", "passed": True})
    iv_students = len(await db.interviews.distinct("student_id", {"college_id": cid}))
    return {"summary": {k: st[k] for k in ("total_students", "registered_students", "eligible_students", "students_placed",
                                           "placement_pct", "highest_package", "average_package", "applications")},
            "departments": [{**d, "pct": round(d["placed"] / d["students"] * 100, 1)} for d in deps.values()],
            "companies": [{**c, "avg_lpa": round(c["total_lpa"] / c["offers"], 2)} for c in companies.values()],
            "assessment": {"attempts": attempts, "passed": passed, "pass_pct": round(passed / attempts * 100, 1) if attempts else 0},
            "funnel": [{"stage": "Applied", "count": len(apps)},
                       {"stage": "Shortlisted", "count": reached(["shortlisted"])},
                       {"stage": "Interviewed", "count": reached(["interview_scheduled"])},
                       {"stage": "Offered", "count": reached(PLACED_STATUSES)}],
            "interview_to_offer_pct": round(len({o["student_id"] for o in st["offers"]}) / iv_students * 100, 1) if iv_students else 0}


@router.get("/export/{kind}")
async def export(kind: Literal["students", "applications", "placements", "departments"], member: dict = Depends(college)):
    cid = member["org_id"]
    if kind == "students":
        cols = ["name", "email", "phone", "department", "course", "graduation_year", "cgpa", "backlogs", "verified", "placement_status"]
        rows = await db.students.find({"college_id": cid}, {"_id": 0}).to_list(20000)
    elif kind == "applications":
        cols = ["student_name", "student_email", "department", "job_title", "company_name", "score_pct", "status", "created_at"]
        rows = await db.applications.find({"college_id": cid}, {"_id": 0}).to_list(20000)
    elif kind == "placements":
        cols = ["student_name", "department", "company_name", "job_title", "package_lpa", "joining_date", "created_at"]
        rows = await db.offers.find({"college_id": cid}, {"_id": 0}).to_list(20000)
    else:
        cols = ["department", "students", "placed", "pct"]
        rows = (await analytics(member))["departments"]
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
    w.writeheader()
    w.writerows(rows)
    return Response(content=buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="placemate_{kind}.csv"'})
