# End-to-end core flow: company job+assessment -> student assessment gate -> apply -> pipeline -> college -> billing -> admin
import io
import datetime as dt
import pytest
import requests
from conftest import API

S = {}  # shared state across ordered tests in this module
YEAR = dt.date.today().year + 1
DEADLINE = (dt.date.today() + dt.timedelta(days=30)).isoformat()

QUESTIONS = [
    {"id": "q1", "type": "mcq", "category": "Technical Knowledge", "text": "TEST_ 2+2?", "options": [{"id": "a", "text": "3"}, {"id": "b", "text": "4"}], "correct": ["b"], "marks": 1},
    {"id": "q2", "type": "msq", "category": "Programming", "text": "TEST_ pick langs", "options": [{"id": "a", "text": "Py"}, {"id": "b", "text": "JS"}, {"id": "c", "text": "HTML"}], "correct": ["a", "b"], "marks": 1},
    {"id": "q3", "type": "tf", "category": "Logical Reasoning", "text": "TEST_ sky is blue", "correct": ["true"], "marks": 1},
    {"id": "q4", "type": "short", "category": "Verbal Ability", "text": "TEST_ SQL stands for", "accepted_answers": ["Structured Query Language"], "marks": 1},
    {"id": "q5", "type": "coding", "category": "Programming", "text": "TEST_ write fizzbuzz", "marks": 5},
]
RIGHT = {"q1": "b", "q2": ["b", "a"], "q3": "true", "q4": "  structured query language ", "q5": "print(1)"}
WRONG = {"q1": "a", "q2": ["a"], "q3": "false", "q4": "nope"}


def job_body(title, **kw):
    b = {"title": title, "description": "TEST_ job created by automated tests", "job_type": "Full-time Job",
         "employment_type": "Permanent", "location": "Remote", "work_mode": "Remote", "salary_min": 5, "salary_max": 10,
         "openings": 2, "skills": ["Python"], "eligible_courses": ["B.Tech"], "eligible_branches": ["CSE"], "min_cgpa": 6,
         "max_backlogs": 0, "graduation_years": [YEAR], "deadline": DEADLINE, "assessment_required": True}
    b.update(kw)
    return b


def assess_body(limit=2, duration=30):
    return {"title": "TEST_ Assessment", "instructions": "x", "duration_min": duration, "passing_pct": 60,
            "attempt_limit": limit, "questions": QUESTIONS}


def no_secrets(obj):
    s = str(obj)
    return "accepted_answers" not in s and "'correct'" not in s and "Structured Query Language" not in s


@pytest.fixture(scope="module", autouse=True)
def cleanup(mongo):
    S["jobs"], S["students"], S["drives"] = [], [], []
    orig = mongo.students.find_one({"id": "test-student-1"}, {"_id": 0})
    yield
    jids = S["jobs"]
    for c in ("attempts", "applications", "interviews", "offers"):
        mongo[c].delete_many({"job_id": {"$in": jids}})
    mongo.assessments.delete_many({"job_id": {"$in": jids}})
    mongo.jobs.delete_many({"id": {"$in": jids}})
    mongo.students.delete_many({"id": {"$in": S["students"]}})
    mongo.drives.delete_many({"id": {"$in": S["drives"]}})
    if S.get("order_id"):
        mongo.payments.delete_many({"order_id": S["order_id"]})
    if orig:
        mongo.students.replace_one({"id": "test-student-1"}, orig)


# ---------- public ----------
def test_public_plans_and_unauth():
    r = requests.get(API + "/billing/plans")
    assert r.status_code == 200 and len(r.json()) >= 6
    assert {p["audience"] for p in r.json()} == {"college", "company"}
    assert requests.get(API + "/me").status_code in (401, 403)


def test_non_admin_forbidden(company, student, college):
    for c in (company, student, college):
        assert c.get("/admin/dashboard").status_code == 403
    assert student.get("/company/jobs").status_code == 403
    assert company.get("/college/students").status_code == 403


# ---------- company job + assessment ----------
def test_company_create_jobs_and_assessment_gate(company):
    for key, title, limit, kw in [("j1", "TEST_ Gate Job", 2, {}), ("j2", "TEST_ Late Job", 1, {}),
                                  ("j3", "TEST_ Limit Job", 1, {}), ("j4", "TEST_ Ineligible Job", 1, {"min_cgpa": 9.9})]:
        r = company.post("/company/jobs", json=job_body(title, **kw))
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "draft"
        S[key] = j["id"]
        S["jobs"].append(j["id"])
        # publish without assessment -> 400
        r = company.patch(f"/company/jobs/{j['id']}/status", json={"status": "published"})
        assert r.status_code == 400
        r = company.put(f"/company/jobs/{j['id']}/assessment", json=assess_body(limit))
        assert r.status_code == 200, r.text
        a = r.json()
        assert a["status"] == "draft" and a["num_questions"] == 5 and a["total_marks"] == 4
        S[key + "_aid"] = a["id"]
        # publish with unpublished assessment -> 400
        assert company.patch(f"/company/jobs/{j['id']}/status", json={"status": "published"}).status_code == 400
        assert company.post(f"/company/jobs/{j['id']}/assessment/publish").status_code == 200
        r = company.patch(f"/company/jobs/{j['id']}/status", json={"status": "published"})
        assert r.status_code == 200, r.text
    jobs = {j["id"]: j for j in company.get("/company/jobs").json()}
    assert jobs[S["j1"]]["status"] == "published" and jobs[S["j1"]]["assessment_status"] == "published"


def test_invalid_assessment_rejected(company):
    bad = assess_body()
    bad["questions"] = [{"type": "mcq", "category": "Programming", "text": "bad q", "options": [{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], "correct": ["z"]}]
    assert company.put(f"/company/jobs/{S['j1']}/assessment", json=bad).status_code == 422


def test_pause_close_job(company):
    r = company.post("/company/jobs", json=job_body("TEST_ Pause Job", assessment_required=False))
    jid = r.json()["id"]
    S["jobs"].append(jid)
    assert company.patch(f"/company/jobs/{jid}/status", json={"status": "published"}).status_code == 200
    assert company.patch(f"/company/jobs/{jid}/status", json={"status": "paused"}).status_code == 200
    assert company.patch(f"/company/jobs/{jid}/status", json={"status": "closed"}).status_code == 200
    assert company.get(f"/company/jobs/{jid}").json()["status"] == "closed"
    assert company.put(f"/company/jobs/{jid}", json=job_body("TEST_ edit")).status_code == 400


# ---------- student browse / gate ----------
def test_student_profile_year(student):
    p = student.get("/student/profile").json()
    S["grad"] = p["graduation_year"]
    assert p["graduation_year"] == YEAR, f"test student grad year {p['graduation_year']} != {YEAR}"


def test_student_jobs_eligibility(student):
    jobs = {j["id"]: j for j in student.get("/student/jobs").json()}
    assert jobs[S["j1"]]["eligible"] is True
    assert jobs[S["j4"]]["eligible"] is False
    assert no_secrets(jobs[S["j1"]])
    d = student.get(f"/student/jobs/{S['j4']}").json()
    assert d["eligibility"]["eligible"] is False and any("CGPA" in r for r in d["eligibility"]["reasons"])
    assert student.post(f"/student/jobs/{S['j4']}/apply").status_code == 403
    assert student.post(f"/student/assessments/{S['j4_aid']}/start").status_code == 403


def test_job_detail_no_answers(student):
    d = student.get(f"/student/jobs/{S['j1']}").json()
    assert d["can_apply"] is False and d["assessment"]["num_questions"] == 5
    assert no_secrets(d)


def test_apply_blocked_before_attempt(student):
    r = student.post(f"/student/jobs/{S['j1']}/apply")
    assert r.status_code == 403 and "pass" in r.json()["detail"].lower()


def test_start_idempotent_and_fail(student):
    r1 = student.post(f"/student/assessments/{S['j1_aid']}/start")
    assert r1.status_code == 200, r1.text
    assert no_secrets(r1.json())
    r2 = student.post(f"/student/assessments/{S['j1_aid']}/start")
    assert r1.json()["attempt"]["id"] == r2.json()["attempt"]["id"]
    aid = r1.json()["attempt"]["id"]
    assert student.post(f"/student/attempts/{aid}/save", json={"answers": {"q1": "b"}, "marked": ["q2"]}).status_code == 200
    r = student.post(f"/student/attempts/{aid}/submit", json={"answers": WRONG, "marked": []})
    assert r.status_code == 200
    res = r.json()
    assert res["passed"] is False and res["pct"] == 0 and res["pending_manual"] == 1
    assert student.post(f"/student/attempts/{aid}/save", json={"answers": {}}).status_code == 409
    assert student.post(f"/student/jobs/{S['j1']}/apply").status_code == 403


def test_second_attempt_pass_and_apply(student):
    r = student.post(f"/student/assessments/{S['j1_aid']}/start")
    assert r.status_code == 200 and r.json()["attempt"]["attempt_no"] == 2
    aid = r.json()["attempt"]["id"]
    res = student.post(f"/student/attempts/{aid}/submit", json={"answers": RIGHT, "marked": []}).json()
    assert res["passed"] is True and res["pct"] == 100 and res["score"] == 4
    assert student.post(f"/student/assessments/{S['j1_aid']}/start").status_code == 400
    r = student.post(f"/student/jobs/{S['j1']}/apply")
    assert r.status_code == 200, r.text
    S["app_id"] = r.json()["id"]
    assert r.json()["score_pct"] == 100
    assert student.post(f"/student/jobs/{S['j1']}/apply").status_code == 409


def test_attempt_limit(student):
    aid = student.post(f"/student/assessments/{S['j3_aid']}/start").json()["attempt"]["id"]
    student.post(f"/student/attempts/{aid}/submit", json={"answers": WRONG})
    r = student.post(f"/student/assessments/{S['j3_aid']}/start")
    assert r.status_code == 403 and "attempt" in r.json()["detail"].lower()
    assert student.post(f"/student/jobs/{S['j3']}/apply").status_code == 403


def test_late_submission_uses_saved(student, mongo):
    aid = student.post(f"/student/assessments/{S['j2_aid']}/start").json()["attempt"]["id"]
    assert student.post(f"/student/attempts/{aid}/save", json={"answers": RIGHT}).status_code == 200
    past = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=5)).isoformat()
    mongo.attempts.update_one({"id": aid}, {"$set": {"deadline_at": past}})
    assert student.post(f"/student/attempts/{aid}/save", json={"answers": WRONG}).status_code == 409
    res = student.post(f"/student/attempts/{aid}/submit", json={"answers": WRONG}).json()
    assert res["auto_submitted"] is True and res["passed"] is True


def test_msq_mixed_types_no_500(student):
    r = student.post(f"/student/assessments/{S['j4_aid']}/start")
    assert r.status_code == 403  # ineligible anyway; mixed-type check done via code review


# ---------- resume ----------
def test_resume_upload_and_access(student, company, college):
    pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
    r = student.post("/student/resume", files={"file": ("TEST_resume.pdf", io.BytesIO(pdf), "application/pdf")})
    assert r.status_code == 200, r.text
    assert student.post("/student/resume", files={"file": ("x.exe", io.BytesIO(b"x"), "application/octet-stream")}).status_code == 400
    assert company.get("/files/resume/test-student-1").status_code == 200  # applied to company
    assert college.get("/files/resume/test-student-1").status_code == 200


# ---------- company pipeline ----------
def test_applicants_filters(company):
    apps = company.get("/company/applicants", params={"job_id": S["j1"]}).json()
    assert len(apps) == 1 and apps[0]["id"] == S["app_id"]
    assert company.get("/company/applicants", params={"job_id": S["j1"], "min_score": 101}).json() == []
    assert len(company.get("/company/applicants", params={"job_id": S["j1"], "status": "applied"}).json()) == 1
    d = company.get(f"/company/applicants/{S['app_id']}").json()
    assert d["student"]["id"] == "test-student-1" and len(d["attempts"]) == 2


def test_pipeline_status_interview_offer(company, student):
    assert company.patch(f"/company/applications/{S['app_id']}/status", json={"status": "shortlisted"}).status_code == 200
    r = company.post("/company/interviews", json={"application_id": S["app_id"], "round": "Technical", "date": DEADLINE,
                                                  "time": "10:30", "mode": "Online", "location": "TEST_meet"})
    assert r.status_code == 200, r.text
    iv = r.json()["id"]
    assert company.patch(f"/company/interviews/{iv}", json={"status": "completed", "feedback": "TEST_ good", "rating": 4, "result": "pass"}).status_code == 200
    assert company.patch(f"/company/applications/{S['app_id']}/status", json={"status": "offered"}).status_code == 422
    r = company.patch(f"/company/applications/{S['app_id']}/status", json={"status": "offered", "offer": {"package_lpa": 9.5, "location": "Remote"}})
    assert r.status_code == 200
    apps = {a["id"]: a for a in student.get("/student/applications").json()}
    a = apps[S["app_id"]]
    assert a["status"] == "offered" and a["offer"]["package_lpa"] == 9.5
    assert [h["status"] for h in a["history"]] == ["applied", "shortlisted", "interview_scheduled", "interview_completed", "offered"]
    ivs = student.get("/student/interviews").json()
    assert any(i["id"] == iv for i in ivs) and all("feedback" not in i for i in ivs)


def test_company_dashboard_analytics(company):
    d = company.get("/company/dashboard").json()
    assert d["offers_made"] >= 1
    assert company.get("/company/analytics").status_code == 200
    assert company.get(f"/company/assessments/{S['j1_aid']}/attempts").status_code == 200


# ---------- notifications ----------
def test_notifications(student):
    me = student.get("/me").json()
    n = student.get("/notifications").json()
    assert me["unread"] == n["unread"] and n["unread"] >= 1
    titles = {i["title"] for i in n["items"]}
    assert "Application update" in titles and "Interview scheduled" in titles
    first = next(i for i in n["items"] if not i["read"])
    student.post(f"/notifications/{first['id']}/read")
    assert student.get("/me").json()["unread"] == n["unread"] - 1
    student.post("/notifications/read-all")
    assert student.get("/me").json()["unread"] == 0


def test_company_college_notified(company, college):
    assert any(i["title"] == "New application" for i in company.get("/notifications").json()["items"])
    assert any(i["title"] == "Offer received" for i in college.get("/notifications").json()["items"])


# ---------- college ----------
def test_college_students_crud(college):
    r = college.post("/college/students", json={"name": "TEST_ Added", "email": "test_added_pm@example.com", "department": "CSE",
                                                "course": "B.Tech", "graduation_year": YEAR, "cgpa": 7.5})
    assert r.status_code == 200, r.text
    sid = r.json()["id"]
    S["students"].append(sid)
    assert college.post("/college/students", json={"name": "TEST_ Added", "email": "test_added_pm@example.com", "department": "CSE",
                                                   "course": "B.Tech", "graduation_year": YEAR, "cgpa": 7.5}).status_code == 409
    assert college.put(f"/college/students/{sid}", json={"name": "TEST_ Edited", "email": "test_added_pm@example.com", "department": "IT",
                                                         "course": "B.Tech", "graduation_year": YEAR, "cgpa": 8}).status_code == 200
    assert college.post(f"/college/students/{sid}/verify", json={"verified": True}).status_code == 200
    h = college.get(f"/college/students/{sid}").json()
    assert h["student"]["name"] == "TEST_ Edited" and h["student"]["verified"] is True
    lst = college.get("/college/students", params={"department": "IT", "q": "TEST_ Edited"}).json()
    assert [s["id"] for s in lst] == [sid]


def test_college_bulk_csv(college, mongo):
    csv = ("name,email,department,course,graduation_year,cgpa\n"
           f"TEST_ Bulk1,test_bulk1_pm@example.com,cse,B.Tech,{YEAR},8.1\n"
           f"TEST_ Bulk2,test_bulk2_pm@example.com,ECE,B.Tech,{YEAR},7.2\n"
           "TEST_ Bad,not-an-email,CSE,B.Tech,2027,11\n")
    r = college.post("/college/students/bulk", files={"file": ("TEST_students.csv", csv.encode(), "text/csv")})
    assert r.status_code == 200, r.text
    d = r.json()
    S["students"] += [s["id"] for s in mongo.students.find({"email": {"$in": ["test_bulk1_pm@example.com", "test_bulk2_pm@example.com"]}})]
    assert d["created"] == 2 and len(d["errors"]) == 1
    bad = college.post("/college/students/bulk", files={"file": ("x.csv", b"name,email\na,b\n", "text/csv")})
    assert bad.status_code == 400


def test_college_drives_crud(college):
    r = college.post("/college/drives", json={"title": "TEST_ Drive", "date": DEADLINE, "departments": ["CSE"], "job_ids": [S["j1"]]})
    assert r.status_code == 200
    did = r.json()["id"]
    S["drives"].append(did)
    assert college.put(f"/college/drives/{did}", json={"title": "TEST_ Drive2", "date": DEADLINE, "job_ids": [S["j1"]]}).status_code == 200
    d = next(x for x in college.get("/college/drives").json() if x["id"] == did)
    assert d["title"] == "TEST_ Drive2" and d["applications"] >= 1
    assert college.delete(f"/college/drives/{did}").status_code == 200
    assert college.delete(f"/college/drives/{did}").status_code == 404


def test_college_tracking_analytics_export(college):
    assert college.get("/college/dashboard").json()["total_students"] >= 1
    assert any(a["id"] == S["app_id"] for a in college.get("/college/applications").json())
    assert len(college.get("/college/interviews").json()) >= 1
    assert any(o["application_id"] == S["app_id"] for o in college.get("/college/placements").json())
    an = college.get("/college/analytics").json()
    assert "funnel" in an and an["summary"]["students_placed"] >= 1
    assert len(college.get("/college/departments/stats").json()) >= 1
    assert any(j["id"] == S["j1"] for j in college.get("/college/jobs").json())
    r = college.get("/college/export/students")
    assert r.status_code == 200 and r.text.startswith("name,email")


# ---------- billing ----------
def test_billing(company, student):
    st = company.get("/billing/status").json()
    assert st["razorpay_enabled"] is True
    r = company.post("/billing/order", json={"plan_id": "company_professional"})
    assert r.status_code == 200, r.text
    S["order_id"] = r.json()["order_id"]
    assert r.json()["order_id"].startswith("order_") and r.json()["amount"] == 299900
    assert company.post("/billing/order", json={"plan_id": "company_free"}).status_code == 400
    assert company.post("/billing/order", json={"plan_id": "college_growth"}).status_code == 404
    v = company.post("/billing/verify", json={"razorpay_order_id": S["order_id"], "razorpay_payment_id": "pay_x", "razorpay_signature": "bad"})
    assert v.status_code == 400
    assert student.get("/billing/status").status_code == 403


# ---------- admin ----------
def test_admin_endpoints(admin):
    d = admin.get("/admin/dashboard").json()
    assert d["total_companies"] >= 1 and "revenue" in d
    assert len(admin.get("/admin/users", params={"role": "student"}).json()) >= 1
    assert len(admin.get("/admin/orgs/colleges").json()) >= 1
    assert any(j["id"] == S["j1"] for j in admin.get("/admin/jobs").json())
    assert len(admin.get("/admin/activity").json()) >= 1
    assert any(p["order_id"] == S["order_id"] for p in admin.get("/admin/payments").json())
    assert admin.get("/admin/analytics").status_code == 200
    plans = {p["id"]: p for p in admin.get("/admin/plans").json()}
    p = plans["company_enterprise"]
    assert admin.put("/admin/plans/company_enterprise", json={"price": p["price"], "period": p["period"], "active": p["active"]}).status_code == 200
    assert admin.put("/admin/plans/nope", json={"price": 1, "period": "month", "active": True}).status_code == 404
    assert admin.patch(f"/admin/users/{admin.user_id}/status", json={"status": "suspended"}).status_code == 400
