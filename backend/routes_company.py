from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from starlette.concurrency import run_in_threadpool

from core import (db, now, new_id, require_role, notify, notify_org, audit, check_eligibility, APP_STATUSES, PLACED_STATUSES)
from storage import get_object

router = APIRouter(prefix="/api/company")
company = require_role("company")
company_any = require_role("company", approved=False)


class CompanyProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    industry: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=3000)
    website: str = Field(default="", max_length=200)
    location: str = Field(default="", max_length=150)
    size: str = Field(default="", max_length=40)
    contact_person: str = Field(min_length=2, max_length=100)
    phone: str = Field(pattern=r"^[0-9+\- ]{7,15}$")


@router.get("/profile")
async def get_profile(member: dict = Depends(company_any)):
    return member["org"]


@router.put("/profile")
async def put_profile(body: CompanyProfileIn, member: dict = Depends(company_any)):
    await db.companies.update_one({"id": member["org_id"]}, {"$set": {**body.model_dump(), "updated_at": now()}})
    await db.jobs.update_many({"company_id": member["org_id"]}, {"$set": {"company_name": body.name}})
    return {"ok": True}


class JobIn(BaseModel):
    title: str = Field(min_length=2, max_length=150)
    description: str = Field(min_length=10, max_length=8000)
    job_type: Literal["Full-time Job", "Internship", "Internship + PPO"]
    employment_type: Literal["Permanent", "Contract", "Part-time"]
    location: str = Field(min_length=2, max_length=150)
    work_mode: Literal["On-site", "Remote", "Hybrid"]
    salary_min: float = Field(ge=0, le=500)
    salary_max: float = Field(ge=0, le=500)
    openings: int = Field(ge=1, le=10000)
    skills: List[str] = Field(default_factory=list)
    eligible_courses: List[str] = Field(default_factory=list)
    eligible_branches: List[str] = Field(default_factory=list)
    min_cgpa: float = Field(default=0, ge=0, le=10)
    max_backlogs: int = Field(default=0, ge=0, le=50)
    graduation_years: List[int] = Field(default_factory=list)
    deadline: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    assessment_required: bool = True

    @model_validator(mode="after")
    def _range(self):
        if self.salary_max < self.salary_min:
            raise ValueError("Maximum package must be at least the minimum package")
        return self


async def own_job(job_id: str, member: dict) -> dict:
    job = await db.jobs.find_one({"id": job_id, "company_id": member["org_id"]}, {"_id": 0})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.get("/dashboard")
async def dashboard(member: dict = Depends(company)):
    cid = member["org_id"]
    apps = await db.applications.find({"company_id": cid}, {"_id": 0, "student_id": 1, "status": 1}).to_list(10000)
    attempt_students = await db.attempts.distinct("student_id", {"company_id": cid})
    recent = await db.applications.find({"company_id": cid}, {"_id": 0}).sort("created_at", -1).to_list(6)
    upcoming = await db.interviews.find({"company_id": cid, "status": "scheduled"}, {"_id": 0}).sort("date", 1).to_list(5)
    return {"active_jobs": await db.jobs.count_documents({"company_id": cid, "status": "published"}),
            "total_candidates": len(set(attempt_students) | {a["student_id"] for a in apps}),
            "assessments_completed": await db.attempts.count_documents({"company_id": cid, "status": "submitted"}),
            "candidates_passed": await db.attempts.count_documents({"company_id": cid, "status": "submitted", "passed": True}),
            "shortlisted": sum(1 for a in apps if a["status"] == "shortlisted"),
            "interviews_scheduled": await db.interviews.count_documents({"company_id": cid, "status": "scheduled"}),
            "offers_made": await db.offers.count_documents({"company_id": cid}),
            "recent_applications": recent, "upcoming_interviews": upcoming}


@router.get("/jobs")
async def list_jobs(member: dict = Depends(company)):
    jobs = await db.jobs.find({"company_id": member["org_id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    for j in jobs:
        j["applications"] = await db.applications.count_documents({"job_id": j["id"]})
        a = await db.assessments.find_one({"job_id": j["id"]}, {"_id": 0, "status": 1, "id": 1})
        j["assessment_status"] = a["status"] if a else None
    return jobs


@router.post("/jobs")
async def create_job(body: JobIn, member: dict = Depends(company)):
    ts = now()
    job = {"id": new_id(), **body.model_dump(), "company_id": member["org_id"], "company_name": member["org"]["name"],
           "status": "draft", "created_at": ts, "updated_at": ts}
    await db.jobs.insert_one({**job})
    await audit(member, "job_created", job["id"])
    return job


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, member: dict = Depends(company)):
    return await own_job(job_id, member)


@router.put("/jobs/{job_id}")
async def update_job(job_id: str, body: JobIn, member: dict = Depends(company)):
    job = await own_job(job_id, member)
    if job["status"] == "closed":
        raise HTTPException(status_code=400, detail="Closed jobs cannot be edited")
    await db.jobs.update_one({"id": job_id}, {"$set": {**body.model_dump(), "updated_at": now()}})
    return {"ok": True}


class StatusIn(BaseModel):
    status: Literal["published", "paused", "closed", "draft"]


@router.patch("/jobs/{job_id}/status")
async def job_status(job_id: str, body: StatusIn, member: dict = Depends(company)):
    job = await own_job(job_id, member)
    if body.status == "published":
        if job.get("assessment_required"):
            a = await db.assessments.find_one({"job_id": job_id, "status": "published"})
            if not a:
                raise HTTPException(status_code=400, detail="Create and publish the assessment before publishing this job")
        plan = await db.subscription_plans.find_one({"id": member["org"].get("plan_id")}, {"_id": 0}) or {}
        limit = (plan.get("limits") or {}).get("active_jobs", 3)
        active = await db.jobs.count_documents({"company_id": member["org_id"], "status": "published", "id": {"$ne": job_id}})
        if active >= limit:
            raise HTTPException(status_code=402, detail=f"Your plan allows {limit} active job postings. Upgrade to publish more.")
    await db.jobs.update_one({"id": job_id}, {"$set": {"status": body.status, "updated_at": now()}})
    if body.status == "published" and job["status"] == "draft":
        students = await db.students.find({"user_id": {"$ne": None}}, {"_id": 0}).to_list(20000)
        await notify([s["user_id"] for s in students if not check_eligibility(s, {**job, "status": "published"})],
                     "New eligible job", f"{job['title']} at {member['org']['name']}" + (" — assessment available" if job.get("assessment_required") else ""),
                     f"/student/jobs/{job_id}")
        college_users = [u["user_id"] async for u in db.users.find({"role": "college"}, {"user_id": 1})]
        await notify(college_users, "New placement opportunity", f"{member['org']['name']} published {job['title']}", "/college/jobs")
    await audit(member, f"job_{body.status}", job_id)
    return {"ok": True}


# Assessments
class OptionIn(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    text: str = Field(min_length=1, max_length=500)


class QuestionIn(BaseModel):
    id: Optional[str] = None
    type: Literal["mcq", "msq", "tf", "short", "coding"]
    category: Literal["Quantitative Aptitude", "Logical Reasoning", "Verbal Ability", "Technical Knowledge", "Programming", "Company-specific"]
    text: str = Field(min_length=3, max_length=4000)
    options: List[OptionIn] = Field(default_factory=list)
    correct: List[str] = Field(default_factory=list)
    accepted_answers: List[str] = Field(default_factory=list)
    marks: float = Field(default=1, gt=0, le=100)

    @model_validator(mode="after")
    def _check(self):
        if self.type == "tf":
            self.options = [OptionIn(id="true", text="True"), OptionIn(id="false", text="False")]
        ids = {o.id for o in self.options}
        if self.type in ("mcq", "msq") and len(self.options) < 2:
            raise ValueError("Choice questions need at least 2 options")
        if self.type in ("mcq", "tf") and (len(self.correct) != 1 or self.correct[0] not in ids):
            raise ValueError("Select exactly one correct option")
        if self.type == "msq" and (not self.correct or not set(self.correct) <= ids):
            raise ValueError("Select at least one correct option")
        if self.type == "short" and not [a for a in self.accepted_answers if a.strip()]:
            raise ValueError("Add at least one accepted answer")
        if self.type in ("short", "coding"):
            self.options, self.correct = [], []
        return self


class AssessmentIn(BaseModel):
    title: str = Field(min_length=2, max_length=150)
    instructions: str = Field(default="", max_length=4000)
    duration_min: int = Field(ge=1, le=600)
    passing_pct: float = Field(ge=0, le=100)
    negative_marking: bool = False
    negative_fraction: float = Field(default=0.25, ge=0, le=1)
    start_at: Optional[str] = None
    end_at: Optional[str] = None
    attempt_limit: int = Field(default=1, ge=1, le=10)
    questions: List[QuestionIn] = Field(default_factory=list, max_length=200)


@router.get("/jobs/{job_id}/assessment")
async def get_assessment(job_id: str, member: dict = Depends(company)):
    await own_job(job_id, member)
    return await db.assessments.find_one({"job_id": job_id}, {"_id": 0})


@router.put("/jobs/{job_id}/assessment")
async def save_assessment(job_id: str, body: AssessmentIn, member: dict = Depends(company)):
    job = await own_job(job_id, member)
    existing = await db.assessments.find_one({"job_id": job_id}, {"_id": 0})
    if existing and await db.attempts.count_documents({"assessment_id": existing["id"]}):
        raise HTTPException(status_code=409, detail="Students have already attempted this assessment; it can no longer be edited")
    data = body.model_dump()
    for q in data["questions"]:
        q["id"] = q.get("id") or new_id()
    data.update(total_marks=sum(q["marks"] for q in data["questions"] if q["type"] != "coding"), num_questions=len(data["questions"]))
    ts = now()
    if existing:
        await db.assessments.update_one({"id": existing["id"]}, {"$set": {**data, "status": "draft", "updated_at": ts}})
        aid = existing["id"]
    else:
        aid = new_id()
        await db.assessments.insert_one({"id": aid, "job_id": job_id, "job_title": job["title"], "company_id": member["org_id"],
                                         "status": "draft", "created_at": ts, "updated_at": ts, **data})
    return await db.assessments.find_one({"id": aid}, {"_id": 0})


@router.post("/jobs/{job_id}/assessment/publish")
async def publish_assessment(job_id: str, member: dict = Depends(company)):
    await own_job(job_id, member)
    a = await db.assessments.find_one({"job_id": job_id}, {"_id": 0})
    if not a:
        raise HTTPException(status_code=404, detail="Create the assessment first")
    if not a.get("questions"):
        raise HTTPException(status_code=400, detail="Add at least one question before publishing")
    await db.assessments.update_one({"id": a["id"]}, {"$set": {"status": "published", "published_at": now()}})
    await audit(member, "assessment_published", a["id"])
    return {"ok": True}


@router.get("/assessments")
async def list_assessments(member: dict = Depends(company)):
    items = await db.assessments.find({"company_id": member["org_id"]}, {"_id": 0, "questions": 0}).sort("created_at", -1).to_list(500)
    for a in items:
        a["attempts"] = await db.attempts.count_documents({"assessment_id": a["id"], "status": "submitted"})
        a["passed"] = await db.attempts.count_documents({"assessment_id": a["id"], "status": "submitted", "passed": True})
        a["flagged"] = await db.attempts.count_documents({"assessment_id": a["id"], "malpractice": True, "malpractice_cleared": {"$ne": True}})
    return items


@router.get("/attempts/{attempt_id}/malpractice-photo")
async def malpractice_photo(attempt_id: str, member: dict = Depends(company)):
    t = await db.attempts.find_one({"id": attempt_id, "company_id": member["org_id"]}, {"_id": 0, "malpractice_photo": 1})
    if not t or not t.get("malpractice_photo"):
        raise HTTPException(status_code=404, detail="Photo not found")
    data, _ = await run_in_threadpool(get_object, t["malpractice_photo"])
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.post("/attempts/{attempt_id}/malpractice/clear")
async def clear_malpractice(attempt_id: str, member: dict = Depends(company)):
    ts = now()
    t = await db.attempts.find_one_and_update(
        {"id": attempt_id, "company_id": member["org_id"], "malpractice": True, "malpractice_cleared": {"$ne": True}},
        {"$set": {"malpractice_cleared": True, "voided": True, "malpractice_cleared_at": ts, "malpractice_cleared_by": member["email"]}},
        projection={"_id": 0, "answers": 0})
    if not t:
        raise HTTPException(status_code=404, detail="Flagged attempt not found")
    a = await db.assessments.find_one({"id": t["assessment_id"]}, {"_id": 0, "title": 1, "job_id": 1})
    await notify([u["user_id"] async for u in db.users.find({"role": "student", "org_id": t["student_id"]}, {"user_id": 1})],
                 "Malpractice flag cleared", f"The company reviewed your stopped attempt on '{a['title']}' and cleared the flag. That attempt no longer counts, so you can retake the test.",
                 f"/student/jobs/{a['job_id']}")
    await audit(member, "malpractice_cleared", attempt_id)
    return {"ok": True, "malpractice_cleared_at": ts}


@router.get("/assessments/{assessment_id}/attempts")
async def assessment_attempts(assessment_id: str, member: dict = Depends(company)):
    a = await db.assessments.find_one({"id": assessment_id, "company_id": member["org_id"]}, {"_id": 0, "id": 1})
    if not a:
        raise HTTPException(status_code=404, detail="Assessment not found")
    return await db.attempts.find({"assessment_id": assessment_id}, {"_id": 0, "answers": 0}).sort("pct", -1).to_list(5000)


# Applicants & pipeline
@router.get("/applicants")
async def applicants(job_id: str = "", status: str = "", min_score: float = 0, q: str = "", member: dict = Depends(company)):
    query = {"company_id": member["org_id"]}
    if job_id:
        query["job_id"] = job_id
    if status:
        query["status"] = {"$in": status.split(",")}
    if min_score:
        query["score_pct"] = {"$gte": min_score}
    if q:
        query["student_name"] = {"$regex": q, "$options": "i"}
    apps = await db.applications.find(query, {"_id": 0}).sort("score_pct", -1).to_list(5000)
    colleges = {c["id"]: c["name"] async for c in db.colleges.find({"id": {"$in": list({a["college_id"] for a in apps})}}, {"id": 1, "name": 1})}
    return [{**a, "college_name": colleges.get(a["college_id"])} for a in apps]


async def own_app(app_id: str, member: dict) -> dict:
    app = await db.applications.find_one({"id": app_id, "company_id": member["org_id"]}, {"_id": 0})
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")
    return app


STUDENT_FIELDS = {"_id": 0, "id": 1, "name": 1, "email": 1, "phone": 1, "department": 1, "course": 1, "graduation_year": 1,
                  "cgpa": 1, "backlogs": 1, "skills": 1, "projects": 1, "internships": 1, "certifications": 1, "linkedin": 1,
                  "github": 1, "resume": 1, "verified": 1, "tenth_pct": 1, "twelfth_pct": 1}


@router.get("/applicants/{app_id}")
async def applicant_detail(app_id: str, member: dict = Depends(company)):
    app = await own_app(app_id, member)
    student = await db.students.find_one({"id": app["student_id"]}, STUDENT_FIELDS)
    college = await db.colleges.find_one({"id": app["college_id"]}, {"_id": 0, "name": 1})
    attempts = await db.attempts.find({"job_id": app["job_id"], "student_id": app["student_id"]}, {"_id": 0, "answers": 0}).to_list(20)
    interviews = await db.interviews.find({"application_id": app_id}, {"_id": 0}).sort("date", 1).to_list(20)
    offer = await db.offers.find_one({"application_id": app_id}, {"_id": 0})
    return {"application": app, "student": student, "college": college, "attempts": attempts, "interviews": interviews, "offer": offer}


class OfferIn(BaseModel):
    package_lpa: float = Field(gt=0, le=500)
    joining_date: str = Field(default="", max_length=20)
    location: str = Field(default="", max_length=150)
    message: str = Field(default="", max_length=2000)


class AppStatusIn(BaseModel):
    status: Literal[tuple(APP_STATUSES)]
    note: str = Field(default="", max_length=1000)
    offer: Optional[OfferIn] = None


async def set_app_status(app: dict, status: str, note: str, member: dict):
    ts = now()
    await db.applications.update_one({"id": app["id"]}, {"$set": {"status": status, "updated_at": ts},
                                                          "$push": {"history": {"status": status, "at": ts, "note": note}}})
    label = status.replace("_", " ").title()
    student = await db.students.find_one({"id": app["student_id"]}, {"_id": 0, "user_id": 1})
    await notify([student and student.get("user_id")], "Application update", f"{app['job_title']}: {label}", "/student/applications")
    if status == "shortlisted":
        await notify_org("college", app["college_id"], "Student shortlisted", f"{app['student_name']} was shortlisted for {app['job_title']}", "/college/applications")
        await notify_org("company", app["company_id"], "Candidate shortlisted", f"{app['student_name']} — {app['job_title']}", "/company/shortlisted")
    if status in PLACED_STATUSES:
        await db.students.update_one({"id": app["student_id"]}, {"$set": {"placement_status": "placed"}})
    await audit(member, f"application_{status}", app["id"])


@router.patch("/applications/{app_id}/status")
async def update_app_status(app_id: str, body: AppStatusIn, member: dict = Depends(company)):
    app = await own_app(app_id, member)
    if body.status == "offered":
        if not body.offer:
            raise HTTPException(status_code=422, detail="Offer details are required")
        offer = {"id": new_id(), "application_id": app_id, "job_id": app["job_id"], "job_title": app["job_title"],
                 "company_id": app["company_id"], "company_name": member["org"]["name"], "college_id": app["college_id"],
                 "student_id": app["student_id"], "student_name": app["student_name"], "department": app.get("department"),
                 **body.offer.model_dump(), "created_at": now()}
        await db.offers.update_one({"application_id": app_id}, {"$set": offer}, upsert=True)
        await notify_org("college", app["college_id"], "Offer received", f"{app['student_name']} received an offer from {member['org']['name']} ({body.offer.package_lpa} LPA)", "/college/placements")
    await set_app_status(app, body.status, body.note, member)
    return {"ok": True}


class InterviewIn(BaseModel):
    application_id: str
    round: Literal["Aptitude", "Technical", "HR", "Final"]
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    time: str = Field(pattern=r"^\d{2}:\d{2}$")
    mode: Literal["Online", "In-person", "Telephonic"]
    location: str = Field(default="", max_length=300)


class InterviewUpdate(BaseModel):
    status: Literal["scheduled", "completed", "cancelled", "no_show"]
    feedback: str = Field(default="", max_length=3000)
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    result: Optional[Literal["pass", "fail", "hold"]] = None


@router.post("/interviews")
async def schedule_interview(body: InterviewIn, member: dict = Depends(company)):
    app = await own_app(body.application_id, member)
    if app["status"] in ("rejected", "hired"):
        raise HTTPException(status_code=400, detail="Cannot schedule an interview for this application")
    iv = {"id": new_id(), **body.model_dump(), "job_id": app["job_id"], "job_title": app["job_title"], "company_id": app["company_id"],
          "company_name": member["org"]["name"], "college_id": app["college_id"], "student_id": app["student_id"],
          "student_name": app["student_name"], "status": "scheduled", "feedback": "", "rating": None, "result": None, "created_at": now()}
    await db.interviews.insert_one({**iv})
    await set_app_status(app, "interview_scheduled", f"{body.round} round on {body.date} {body.time}", member)
    student = await db.students.find_one({"id": app["student_id"]}, {"_id": 0, "user_id": 1})
    await notify([student and student.get("user_id")], "Interview scheduled", f"{body.round} round for {app['job_title']} on {body.date} at {body.time}", "/student/interviews")
    await notify_org("college", app["college_id"], "Interview scheduled", f"{app['student_name']} — {app['job_title']} ({body.round})", "/college/interviews")
    return iv


@router.get("/interviews")
async def list_interviews(member: dict = Depends(company)):
    return await db.interviews.find({"company_id": member["org_id"]}, {"_id": 0}).sort("date", 1).to_list(2000)


@router.patch("/interviews/{iv_id}")
async def update_interview(iv_id: str, body: InterviewUpdate, member: dict = Depends(company)):
    iv = await db.interviews.find_one({"id": iv_id, "company_id": member["org_id"]}, {"_id": 0})
    if not iv:
        raise HTTPException(status_code=404, detail="Interview not found")
    await db.interviews.update_one({"id": iv_id}, {"$set": {**body.model_dump(), "updated_at": now()}})
    app = await db.applications.find_one({"id": iv["application_id"]}, {"_id": 0})
    if body.status == "completed" and app and app["status"] == "interview_scheduled":
        await set_app_status(app, "interview_completed", f"{iv['round']} round completed", member)
    await notify_org("company", member["org_id"], "Interview updated", f"{iv['student_name']} — {iv['round']}: {body.status}", "/company/interviews")
    return {"ok": True}


@router.get("/analytics")
async def analytics(member: dict = Depends(company)):
    cid = member["org_id"]
    jobs = await db.jobs.find({"company_id": cid}, {"_id": 0, "id": 1, "title": 1}).to_list(500)
    per_job = []
    for j in jobs:
        apps = await db.applications.find({"job_id": j["id"]}, {"status": 1}).to_list(10000)
        per_job.append({"job": j["title"], "attempts": await db.attempts.count_documents({"job_id": j["id"], "status": "submitted"}),
                        "passed": await db.attempts.count_documents({"job_id": j["id"], "status": "submitted", "passed": True}),
                        "applications": len(apps), "shortlisted": sum(1 for a in apps if a["status"] not in ("applied", "under_review", "rejected")),
                        "offers": sum(1 for a in apps if a["status"] in PLACED_STATUSES)})
    scores = [a["pct"] async for a in db.attempts.find({"company_id": cid, "status": "submitted"}, {"pct": 1})]
    buckets = [{"range": f"{i*20}-{i*20+20}%", "count": sum(1 for s in scores if i*20 <= s < i*20+20 or (i == 4 and s == 100))} for i in range(5)]
    statuses = {}
    async for a in db.applications.find({"company_id": cid}, {"status": 1}):
        statuses[a["status"]] = statuses.get(a["status"], 0) + 1
    return {"per_job": per_job, "score_distribution": buckets, "status_breakdown": [{"status": k, "count": v} for k, v in statuses.items()]}
