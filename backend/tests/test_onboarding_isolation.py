# Onboarding, approval gate, admin moderation, data isolation, plan limit
import datetime as dt
import pytest

S = {"users": [], "colleges": [], "companies": [], "students": [], "jobs": []}
YEAR = dt.date.today().year + 1
DEADLINE = (dt.date.today() + dt.timedelta(days=30)).isoformat()


@pytest.fixture(scope="module", autouse=True)
def cleanup(mongo):
    yield
    mongo.users.delete_many({"user_id": {"$in": S["users"]}})
    mongo.notifications.delete_many({"user_id": {"$in": S["users"]}})
    mongo.colleges.delete_many({"id": {"$in": S["colleges"]}})
    mongo.companies.delete_many({"id": {"$in": S["companies"]}})
    mongo.students.delete_many({"id": {"$in": S["students"]}})
    mongo.jobs.delete_many({"company_id": {"$in": S["companies"]}})


def org_payload(kind):
    if kind == "college":
        return {"name": "TEST_ College Two", "official_email": "test_c2@example.com", "contact_person": "TEST TPO",
                "phone": "9000000001", "address": "TEST address"}
    return {"name": "TEST_ Company Two", "official_email": "test_co2@example.com", "industry": "Software",
            "contact_person": "TEST HR", "phone": "9000000002"}


def test_new_user_and_onboard_company(new_user):
    c = new_user("company")
    S["company2"] = c
    S["users"].append(c.user_id)
    me = c.get("/me").json()
    assert me["user"]["role"] == "" and me["org"] is None
    assert c.post("/onboarding", json={"role": "super_admin"}).status_code == 422
    r = c.post("/onboarding", json={"role": "company", "company": org_payload("company")})
    assert r.status_code == 200, r.text
    me = c.get("/me").json()
    assert me["user"]["role"] == "company" and me["org"]["status"] == "pending"
    S["companies"].append(me["org"]["id"])
    S["company2_id"] = me["org"]["id"]
    assert c.post("/onboarding", json={"role": "company", "company": org_payload("company")}).status_code == 409


def test_pending_company_gate():
    c = S["company2"]
    r = c.get("/company/jobs")
    assert r.status_code == 403 and "approval" in r.json()["detail"].lower()
    assert c.get("/company/profile").status_code == 200
    body = {**org_payload("company"), "description": "TEST_ desc"}
    body.pop("official_email")
    assert c.put("/company/profile", json=body).status_code == 200
    assert c.get("/company/profile").json()["description"] == "TEST_ desc"


def test_onboard_college_pending(new_user):
    c = new_user("college")
    S["college2"] = c
    S["users"].append(c.user_id)
    assert c.post("/onboarding", json={"role": "college"}).status_code == 422
    assert c.post("/onboarding", json={"role": "college", "college": org_payload("college")}).status_code == 200
    me = c.get("/me").json()
    S["colleges"].append(me["org"]["id"])
    S["college2_id"] = me["org"]["id"]
    assert me["org"]["status"] == "pending"
    assert c.get("/college/students").status_code == 403
    assert c.get("/college/profile").status_code == 200


def test_onboard_student(new_user, mongo):
    c = new_user("student")
    S["student2"] = c
    S["users"].append(c.user_id)
    stu = {"full_name": "TEST_ Student Two", "phone": "9000000003", "department": "CSE", "course": "B.Tech",
           "graduation_year": YEAR, "cgpa": 5.0}
    assert c.post("/onboarding", json={"role": "student", "student": {**stu, "college_id": "nope"}}).status_code == 400
    assert c.post("/onboarding", json={"role": "student", "student": {**stu, "college_id": S["college2_id"]}}).status_code == 400  # pending college
    r = c.post("/onboarding", json={"role": "student", "student": {**stu, "college_id": "demo-college"}})
    assert r.status_code == 200, r.text
    me = c.get("/me").json()
    S["students"].append(me["org"]["id"])
    assert me["user"]["role"] == "student"
    d = c.get("/student/jobs/demo-job").json()
    assert d["eligibility"]["eligible"] is False
    assert c.post("/student/jobs/demo-job/apply").status_code == 403


def test_admin_approve_orgs(admin):
    pend = {o["id"] for o in admin.get("/admin/orgs/companies", params={"status": "pending"}).json()}
    assert S["company2_id"] in pend
    assert admin.patch(f"/admin/orgs/companies/{S['company2_id']}/status", json={"status": "approved"}).status_code == 200
    assert admin.patch(f"/admin/orgs/colleges/{S['college2_id']}/status", json={"status": "approved"}).status_code == 200
    assert admin.patch("/admin/orgs/colleges/nope/status", json={"status": "approved"}).status_code == 404
    assert S["company2"].get("/company/jobs").status_code == 200
    assert any(n["title"] == "Account approved" for n in S["company2"].get("/notifications").json()["items"])


def test_isolation_college():
    c = S["college2"]
    assert c.get("/college/students").json() == []
    assert c.get("/college/students/test-student-1").status_code == 404
    assert c.get("/college/applications").json() == []
    assert c.get("/college/placements").json() == []
    assert c.get("/files/resume/test-student-1").status_code == 404
    assert c.post("/college/students/test-student-1/verify", json={"verified": True}).status_code == 404


def test_isolation_company():
    c = S["company2"]
    assert c.get("/company/jobs").json() == []
    assert c.get("/company/applicants").json() == []
    assert c.get("/company/jobs/demo-job").status_code == 404
    assert c.get("/company/jobs/demo-job/assessment").status_code == 404
    assert c.patch("/company/jobs/demo-job/status", json={"status": "paused"}).status_code == 404
    assert c.get("/company/assessments/demo-assessment/attempts").status_code == 404
    assert c.get("/files/resume/test-student-1").status_code == 404


def test_plan_limit_free_company():
    c = S["company2"]
    codes = []
    for i in range(4):
        j = c.post("/company/jobs", json={"title": f"TEST_ Limit {i}", "description": "TEST_ limit job description", "job_type": "Internship",
                                          "employment_type": "Contract", "location": "Remote", "work_mode": "Remote", "salary_min": 1,
                                          "salary_max": 2, "openings": 1, "deadline": DEADLINE, "assessment_required": False,
                                          "eligible_branches": ["NONEXISTENT"]}).json()
        codes.append(c.patch(f"/company/jobs/{j['id']}/status", json={"status": "published"}).status_code)
    assert codes == [200, 200, 200, 402]


def test_suspend_company_pauses_jobs(admin):
    assert admin.patch(f"/admin/orgs/companies/{S['company2_id']}/status", json={"status": "suspended", "reason": "TEST_"}).status_code == 200
    c = S["company2"]
    assert c.get("/company/jobs").status_code == 403
    assert admin.patch(f"/admin/orgs/colleges/{S['college2_id']}/status", json={"status": "rejected", "reason": "TEST_"}).status_code == 200
    assert S["college2"].get("/college/students").status_code == 403


def test_user_suspend(admin):
    s = S["student2"]
    assert admin.patch(f"/admin/users/{s.user_id}/status", json={"status": "suspended"}).status_code == 200
    assert s.get("/me").status_code == 403
    assert admin.patch(f"/admin/users/{s.user_id}/status", json={"status": "active"}).status_code == 200
    assert s.get("/me").status_code == 200
