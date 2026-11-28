import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import face
from core import db, now, new_id, require_role, notify, notify_org, check_eligibility, public_question, grade, audit
from storage import put_object, get_object, APP_NAME

logger = logging.getLogger("placemate")
router = APIRouter(prefix="/api/student")
student_only = require_role("student")
GRACE = timedelta(seconds=30)
MAX_PHOTO_BYTES = 2 * 1024 * 1024
MALPRACTICE = {"multiple_faces": "Another person was detected on camera", "no_face": "Moved out of the camera view",
               "looking_away": "Looked away from the screen", "voice": "A voice was detected by the microphone",
               "camera_off": "The camera was turned off", "mic_off": "The microphone was turned off",
               "phone": "A mobile phone was detected on camera", "tab_switch": "Switched to another tab or window",
               "fullscreen_exit": "Left full screen"}


def _dt(s):
    return datetime.fromisoformat(s) if s else None


class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^[0-9+\- ]{7,15}$")
    dob: str = Field(default="", max_length=20)
    address: str = Field(default="", max_length=300)
    department: str = Field(min_length=1, max_length=80)
    course: str = Field(min_length=1, max_length=80)
    graduation_year: int = Field(ge=2000, le=2100)
    cgpa: float = Field(ge=0, le=10)
    backlogs: int = Field(ge=0, le=50)
    tenth_pct: Optional[float] = Field(default=None, ge=0, le=100)
    twelfth_pct: Optional[float] = Field(default=None, ge=0, le=100)
    skills: List[str] = Field(default_factory=list, max_length=50)
    projects: str = Field(default="", max_length=3000)
    internships: str = Field(default="", max_length=3000)
    certifications: str = Field(default="", max_length=2000)
    linkedin: str = Field(default="", max_length=200)
    github: str = Field(default="", max_length=200)


def completion(s: dict) -> int:
    keys = ["name", "phone", "department", "course", "graduation_year", "cgpa", "skills", "projects",
            "internships", "certifications", "linkedin", "github", "resume", "dob", "address"]
    return round(sum(1 for k in keys if s.get(k) not in (None, "", [])) / len(keys) * 100)


@router.get("/profile")
async def get_profile(member: dict = Depends(student_only)):
    s = member["org"]
    college = await db.colleges.find_one({"id": s["college_id"]}, {"_id": 0, "id": 1, "name": 1, "departments": 1})
    return {**s, "college": college, "completion": completion(s)}


@router.put("/profile")
async def update_profile(body: ProfileIn, member: dict = Depends(student_only)):
    data = body.model_dump()
    data["skills"] = [x.strip() for x in data["skills"] if x.strip()]
    s = member["org"]
    if any(str(s.get(k)) != str(data[k]) for k in ("cgpa", "backlogs", "department", "graduation_year")):
        data["verified"] = False
    await db.students.update_one({"id": s["id"]}, {"$set": {**data, "updated_at": now()}})
    await db.users.update_one({"user_id": member["user_id"]}, {"$set": {"name": data["name"]}})
    return {"ok": True}


@router.post("/profile/photo")
async def set_photo(photo: UploadFile = File(...), member: dict = Depends(student_only)):
    sid = member["org_id"]
    data = await photo.read(5 * 1024 * 1024 + 1)
    if len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="The photo must be under 5 MB")
    try:
        jpeg, vec = await run_in_threadpool(face.prepare, data)
    except face.FaceError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    ref = await db.student_faces.find_one({"student_id": sid}, {"_id": 0, "embedding": 1})
    if ref and not face.same_person(vec, ref["embedding"]):
        await audit(member, "profile_photo_rejected", sid)
        raise HTTPException(status_code=422, detail="This photo does not look like the same person as your current profile photo, so it was not changed.")
    path = (await run_in_threadpool(put_object, f"{APP_NAME}/faces/{sid}/{uuid.uuid4()}.jpg", jpeg, "image/jpeg"))["path"]
    ts = now()
    await db.student_faces.update_one({"student_id": sid}, {"$set": {"embedding": vec, "path": path, "updated_at": ts},
                                                            "$setOnInsert": {"created_at": ts}}, upsert=True)
    await db.students.update_one({"id": sid}, {"$set": {"photo_at": ts}})
    await audit(member, "profile_photo_changed" if ref else "profile_photo_added", sid)
    return {"photo_at": ts}


@router.get("/profile/photo")
async def get_photo(member: dict = Depends(student_only)):
    ref = await db.student_faces.find_one({"student_id": member["org_id"]}, {"_id": 0, "path": 1})
    if not ref:
        raise HTTPException(status_code=404, detail="No profile photo yet")
    data, _ = await run_in_threadpool(get_object, ref["path"])
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


async def verify_identity(member: dict, photo: Optional[UploadFile]):
    ref = await db.student_faces.find_one({"student_id": member["org_id"]}, {"_id": 0, "embedding": 1})
    if not ref:
        raise HTTPException(status_code=403, detail="Add a profile photo before taking a test. It is used to check that it is really you.")
    if photo is None:
        raise HTTPException(status_code=422, detail="A camera photo is required for the identity check")
    try:
        _, vec = await run_in_threadpool(face.prepare, await photo.read(MAX_PHOTO_BYTES + 1))
    except face.FaceError as e:
        raise HTTPException(status_code=422, detail=f"Identity check failed: {e}") from e
    if not face.same_person(vec, ref["embedding"]):
        await audit(member, "assessment_identity_failed", member["org_id"])
        raise HTTPException(status_code=403, detail="Identity check failed: your face does not match your profile photo, so the test was not started.")


async def _companies(ids):
    return {c["id"]: c async for c in db.companies.find({"id": {"$in": list(ids)}}, {"_id": 0, "id": 1, "name": 1, "industry": 1, "website": 1, "logo": 1, "location": 1})}


@router.get("/dashboard")
async def dashboard(member: dict = Depends(student_only)):
    s = member["org"]
    jobs = await db.jobs.find({"status": "published"}, {"_id": 0}).to_list(1000)
    eligible = sum(1 for j in jobs if not check_eligibility(s, j))
    apps = await db.applications.find({"student_id": s["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    attempts = await db.attempts.count_documents({"student_id": s["id"], "status": "submitted"})
    upcoming = await db.interviews.find({"student_id": s["id"], "status": "scheduled"}, {"_id": 0}).sort("date", 1).to_list(5)
    offers = await db.offers.count_documents({"student_id": s["id"]})
    return {"profile_completion": completion(s), "available_jobs": len(jobs), "eligible_jobs": eligible,
            "assessments_completed": attempts, "applications": len(apps), "interviews": len(upcoming), "offers": offers,
            "recent_applications": apps[:5], "upcoming_interviews": upcoming}


@router.get("/jobs")
async def list_jobs(q: str = "", eligible_only: bool = False, member: dict = Depends(student_only)):
    s = member["org"]
    query = {"status": "published"}
    if q:
        query["$or"] = [{"title": {"$regex": q, "$options": "i"}}, {"skills": {"$regex": q, "$options": "i"}}]
    jobs = await db.jobs.find(query, {"_id": 0}).sort("created_at", -1).to_list(500)
    comps = await _companies({j["company_id"] for j in jobs})
    applied = {a["job_id"] async for a in db.applications.find({"student_id": s["id"]}, {"job_id": 1})}
    out = []
    for j in jobs:
        reasons = check_eligibility(s, j)
        if eligible_only and reasons:
            continue
        out.append({**j, "company": comps.get(j["company_id"]), "eligible": not reasons, "applied": j["id"] in applied})
    return out


async def expire_if_needed(attempt: dict, assessment: dict, user_id: str) -> dict:
    if attempt["status"] == "in_progress" and datetime.now(timezone.utc) > _dt(attempt["deadline_at"]) + GRACE:
        return await finalize(attempt, assessment, attempt.get("answers") or {}, True, user_id)
    return attempt


async def finalize(attempt, assessment, answers, auto, user_id, flag: Optional[dict] = None):
    res = grade(assessment, answers)
    upd = {"answers": answers, "status": "submitted", "submitted_at": now(), "auto_submitted": auto, **res}
    if flag:
        upd.update(flag, passed=False, malpractice=True, malpractice_at=upd["submitted_at"])
    r = await db.attempts.update_one({"id": attempt["id"], "status": "in_progress"}, {"$set": upd})
    if r.modified_count and flag:
        why = flag["malpractice_reason"]
        await notify([user_id], "Assessment stopped for malpractice", f"'{assessment['title']}' was stopped: {why}", f"/student/jobs/{assessment['job_id']}")
        await notify_org("company", assessment["company_id"], "Malpractice flagged on your assessment",
                         f"{attempt['student_name']} was stopped on '{assessment['title']}': {why}", "/company/assessments")
        return {**attempt, **upd}
    if r.modified_count:
        verdict = "PASSED" if res["passed"] else "did not pass"
        await notify([user_id], "Assessment result ready", f"You {verdict} '{assessment['title']}' with {res['pct']}%", f"/student/jobs/{assessment['job_id']}")
        if res["passed"]:
            await notify_org("company", assessment["company_id"], "A student passed your assessment",
                             f"{attempt['student_name']} scored {res['pct']}% on '{assessment['title']}'", "/company/assessments")
        return {**attempt, **upd}
    return await db.attempts.find_one({"id": attempt["id"]}, {"_id": 0})


def attempt_public(a: dict) -> dict:
    return {k: a.get(k) for k in ("id", "assessment_id", "job_id", "status", "started_at", "deadline_at", "submitted_at",
                                  "score", "total", "pct", "passed", "auto_submitted", "pending_manual", "attempt_no",
                                  "malpractice", "malpractice_reason", "malpractice_at", "malpractice_cleared")}


def assessment_available(a: dict) -> Optional[str]:
    if not a or a.get("status") != "published":
        return "Assessment is not published yet"
    t = datetime.now(timezone.utc)
    if a.get("start_at") and t < _dt(a["start_at"]):
        return "Assessment window has not opened yet"
    if a.get("end_at") and t > _dt(a["end_at"]):
        return "Assessment window has closed"
    return None


async def job_state(s: dict, job: dict, user_id: str) -> dict:
    reasons = check_eligibility(s, job)
    assessment = await db.assessments.find_one({"job_id": job["id"]}, {"_id": 0}) if job.get("assessment_required") else None
    attempts = []
    if assessment:
        raw = await db.attempts.find({"assessment_id": assessment["id"], "student_id": s["id"]}, {"_id": 0}).sort("started_at", 1).to_list(50)
        attempts = [await expire_if_needed(a, assessment, user_id) for a in raw]
    passed = any(a.get("passed") for a in attempts)
    app = await db.applications.find_one({"job_id": job["id"], "student_id": s["id"]}, {"_id": 0})
    summary = None
    if assessment:
        qs = assessment.get("questions", [])
        summary = {k: assessment.get(k) for k in ("id", "title", "instructions", "duration_min", "passing_pct", "negative_marking",
                                                  "negative_fraction", "start_at", "end_at", "attempt_limit", "status")}
        summary.update(num_questions=len(qs), total_marks=sum(float(q.get("marks") or 1) for q in qs),
                       unavailable_reason=assessment_available(assessment))
    used = sum(1 for a in attempts if not a.get("voided"))
    limit = int(assessment.get("attempt_limit") or 1) if assessment else 0
    in_progress = next((a["id"] for a in attempts if a["status"] == "in_progress"), None)
    can_apply = not reasons and not app and (not job.get("assessment_required") or passed)
    return {"eligibility": {"eligible": not reasons, "reasons": reasons}, "assessment": summary,
            "attempts": [attempt_public(a) for a in attempts], "attempts_left": max(limit - used, 0), "passed": passed,
            "in_progress_attempt": in_progress, "application": app, "can_apply": can_apply}


@router.get("/jobs/{job_id}")
async def job_detail(job_id: str, member: dict = Depends(student_only)):
    job = await db.jobs.find_one({"id": job_id, "status": {"$in": ["published", "paused", "closed"]}}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    comps = await _companies([job["company_id"]])
    state = await job_state(member["org"], job, member["user_id"])
    return {"job": {**job, "company": comps.get(job["company_id"])}, **state}


@router.post("/assessments/{assessment_id}/start")
async def start_assessment(assessment_id: str, photo: Optional[UploadFile] = File(None), member: dict = Depends(student_only)):
    s = member["org"]
    a = await db.assessments.find_one({"id": assessment_id}, {"_id": 0})
    job = await db.jobs.find_one({"id": a["job_id"]}, {"_id": 0}) if a else None
    if not a or not job:
        raise HTTPException(status_code=404, detail="Assessment not found")
    reasons = check_eligibility(s, job)
    if reasons:
        raise HTTPException(status_code=403, detail="Not eligible: " + "; ".join(reasons))
    why = assessment_available(a)
    if why:
        raise HTTPException(status_code=400, detail=why)
    state = await job_state(s, job, member["user_id"])
    if not state["in_progress_attempt"]:
        if state["passed"]:
            raise HTTPException(status_code=400, detail="You have already passed this assessment")
        if state["attempts_left"] <= 0:
            raise HTTPException(status_code=403, detail="No attempts left for this assessment")
    await verify_identity(member, photo)
    if state["in_progress_attempt"]:
        attempt = await db.attempts.find_one({"id": state["in_progress_attempt"]}, {"_id": 0})
    else:
        t = datetime.now(timezone.utc)
        deadline = t + timedelta(minutes=int(a["duration_min"]))
        if a.get("end_at"):
            deadline = min(deadline, _dt(a["end_at"]))
        attempt = {"id": new_id(), "assessment_id": a["id"], "job_id": job["id"], "company_id": job["company_id"],
                   "student_id": s["id"], "student_name": s["name"], "college_id": s["college_id"],
                   "attempt_no": len(state["attempts"]) + 1, "status": "in_progress", "answers": {}, "marked": [],
                   "started_at": t.isoformat(), "deadline_at": deadline.isoformat()}
        await db.attempts.insert_one({**attempt})
        await audit(member, "assessment_started", a["id"])
    return {"attempt": attempt_public(attempt), "answers": attempt.get("answers") or {}, "marked": attempt.get("marked") or [],
            "server_now": now(), "assessment": {"title": a["title"], "instructions": a.get("instructions"), "duration_min": a["duration_min"],
            "negative_marking": a.get("negative_marking"), "questions": [public_question(q) for q in a.get("questions", [])]}}


class AnswersIn(BaseModel):
    answers: dict = Field(default_factory=dict)
    marked: List[str] = Field(default_factory=list)


async def _own_attempt(attempt_id: str, s: dict):
    attempt = await db.attempts.find_one({"id": attempt_id, "student_id": s["id"]}, {"_id": 0})
    if not attempt:
        raise HTTPException(status_code=404, detail="Attempt not found")
    a = await db.assessments.find_one({"id": attempt["assessment_id"]}, {"_id": 0})
    return attempt, a


def _clean(answers: dict, a: dict) -> dict:
    valid = {q["id"] for q in a.get("questions", [])}
    return {k: v for k, v in answers.items() if k in valid}


@router.post("/attempts/{attempt_id}/save")
async def save_answers(attempt_id: str, body: AnswersIn, member: dict = Depends(student_only)):
    attempt, a = await _own_attempt(attempt_id, member["org"])
    if attempt["status"] != "in_progress" or datetime.now(timezone.utc) > _dt(attempt["deadline_at"]) + GRACE:
        raise HTTPException(status_code=409, detail="Attempt is no longer active")
    await db.attempts.update_one({"id": attempt_id, "status": "in_progress"},
                                 {"$set": {"answers": _clean(body.answers, a), "marked": body.marked[:500], "saved_at": now()}})
    return {"ok": True}


@router.post("/attempts/{attempt_id}/submit")
async def submit_attempt(attempt_id: str, body: AnswersIn, member: dict = Depends(student_only)):
    attempt, a = await _own_attempt(attempt_id, member["org"])
    if attempt["status"] != "in_progress":
        return attempt_public(attempt)
    late = datetime.now(timezone.utc) > _dt(attempt["deadline_at"]) + GRACE
    answers = (attempt.get("answers") or {}) if late else _clean(body.answers, a)
    done = await finalize(attempt, a, answers, late, member["user_id"])
    await audit(member, "assessment_submitted", a["id"], {"late": late})
    return attempt_public(done)


@router.post("/attempts/{attempt_id}/malpractice")
async def report_malpractice(attempt_id: str, reason: str = Form(...), answers: str = Form("{}"),
                             photo: Optional[UploadFile] = File(None), member: dict = Depends(student_only)):
    if reason not in MALPRACTICE:
        raise HTTPException(status_code=422, detail="Unknown malpractice reason")
    attempt, a = await _own_attempt(attempt_id, member["org"])
    if attempt["status"] != "in_progress":
        return attempt_public(attempt)
    try:
        sent = json.loads(answers)
    except ValueError:
        sent = None
    late = datetime.now(timezone.utc) > _dt(attempt["deadline_at"]) + GRACE
    final = _clean(sent, a) if isinstance(sent, dict) and not late else (attempt.get("answers") or {})
    path = None
    data = await photo.read(MAX_PHOTO_BYTES + 1) if photo else b""
    if data.startswith(b"\xff\xd8\xff") and len(data) <= MAX_PHOTO_BYTES:
        try:
            path = (await run_in_threadpool(put_object, f"{APP_NAME}/proctor/{attempt_id}.jpg", data, "image/jpeg"))["path"]
        except (requests.RequestException, KeyError, ValueError) as e:
            logger.error(f"Malpractice photo upload failed for attempt {attempt_id}: {e}")
    flag = {"malpractice_type": reason, "malpractice_reason": MALPRACTICE[reason], "malpractice_photo": path}
    done = await finalize(attempt, a, final, late, member["user_id"], flag)
    await audit(member, "assessment_malpractice", a["id"], {"reason": reason})
    return attempt_public(done)


@router.get("/attempts/{attempt_id}")
async def get_attempt(attempt_id: str, member: dict = Depends(student_only)):
    attempt, a = await _own_attempt(attempt_id, member["org"])
    attempt = await expire_if_needed(attempt, a, member["user_id"])
    return {**attempt_public(attempt), "assessment_title": a["title"], "passing_pct": a["passing_pct"]}


@router.get("/attempts")
async def my_attempts(member: dict = Depends(student_only)):
    raw = await db.attempts.find({"student_id": member["org"]["id"]}, {"_id": 0}).sort("started_at", -1).to_list(200)
    amap = {x["id"]: x async for x in db.assessments.find({"id": {"$in": list({r["assessment_id"] for r in raw})}}, {"_id": 0})}
    jobs = {j["id"]: j["title"] async for j in db.jobs.find({"id": {"$in": list({r["job_id"] for r in raw})}}, {"id": 1, "title": 1})}
    out = []
    for r in raw:
        r = await expire_if_needed(r, amap[r["assessment_id"]], member["user_id"])
        out.append({**attempt_public(r), "assessment_title": amap[r["assessment_id"]]["title"],
                    "passing_pct": amap[r["assessment_id"]]["passing_pct"], "job_title": jobs.get(r["job_id"])})
    return out


@router.post("/jobs/{job_id}/apply")
async def apply(job_id: str, member: dict = Depends(student_only)):
    s = member["org"]
    job = await db.jobs.find_one({"id": job_id}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    reasons = check_eligibility(s, job)
    if reasons:
        raise HTTPException(status_code=403, detail="Not eligible: " + "; ".join(reasons))
    best = None
    if job.get("assessment_required"):
        passed = await db.attempts.find_one({"job_id": job_id, "student_id": s["id"], "status": "submitted", "passed": True},
                                            {"_id": 0}, sort=[("pct", -1)])
        if not passed:
            raise HTTPException(status_code=403, detail="You must pass this job's assessment before applying")
        best = passed["pct"]
    if await db.applications.find_one({"job_id": job_id, "student_id": s["id"]}):
        raise HTTPException(status_code=409, detail="You have already applied to this job")
    ts = now()
    app = {"id": new_id(), "job_id": job_id, "job_title": job["title"], "company_id": job["company_id"], "company_name": job.get("company_name"),
           "college_id": s["college_id"], "student_id": s["id"], "student_name": s["name"], "student_email": s["email"],
           "department": s["department"], "cgpa": s["cgpa"], "score_pct": best, "status": "applied",
           "history": [{"status": "applied", "at": ts, "note": ""}], "created_at": ts, "updated_at": ts}
    await db.applications.insert_one({**app})
    await notify_org("company", job["company_id"], "New application", f"{s['name']} applied for {job['title']}", "/company/applicants")
    await notify_org("college", s["college_id"], "Student applied", f"{s['name']} applied for {job['title']} at {job.get('company_name')}", "/college/applications")
    await audit(member, "applied", job_id)
    app.pop("_id", None)
    return app


@router.get("/applications")
async def my_applications(member: dict = Depends(student_only)):
    apps = await db.applications.find({"student_id": member["org"]["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    offers = {o["application_id"]: o async for o in db.offers.find({"student_id": member["org"]["id"]}, {"_id": 0})}
    return [{**a, "offer": offers.get(a["id"])} for a in apps]


@router.get("/interviews")
async def my_interviews(member: dict = Depends(student_only)):
    return await db.interviews.find({"student_id": member["org"]["id"]}, {"_id": 0, "feedback": 0, "rating": 0}).sort("date", 1).to_list(500)
