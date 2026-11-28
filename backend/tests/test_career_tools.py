# Career tools: admin pricing control, free limits, paywall, verified payments, resume builder and mock interview
import asyncio
import hashlib
import hmac
import json
import os
import sys
import uuid
from io import BytesIO

import httpx
import pytest
from pypdf import PdfReader

SID = "test-student-1"
CFG = {"enabled": True, "model": "trial_paid", "price": 199, "tax_pct": 18, "free_uses": 1, "package_name": "TEST pack", "package_uses": 3,
       "validity_days": 30, "daily_limit": 0, "allow_multiple": True, "promo_active": False, "promo_price": 0, "promo_label": "",
       "promo_ends": "", "max_duration_min": 30, "categories": ["hr", "technical", "behavioral", "aptitude", "programming", "company"]}
OWNED = ["student_tool_usage", "student_entitlements", "tool_purchases", "payment_transactions", "student_resumes", "resume_versions",
         "resume_analysis", "student_resume_data", "mock_interviews", "mock_interview_questions", "mock_interview_answers", "mock_interview_reports"]
DATA = {
    "personal": {"name": "TEST Riya Nair", "email": "riya.test@example.com", "phone": "9000012345", "location": "Kochi", "linkedin": "", "github": "", "portfolio": ""},
    "summary": "", "objective": "",
    "education": [{"degree": "B.Tech", "institution": "Demo Institute of Technology", "department": "CSE", "start": "2023", "end": "2027", "cgpa": "8.4"}],
    "technical_skills": ["python", "sql", "flask"], "soft_skills": ["teamwork"],
    "projects": [{"title": "Library tracker", "tech": "python, flask", "description": "made a website for the college library to track issued books. students can search books and see due dates."}],
    "internships": [], "experience": [], "certifications": [{"name": "Python Basics", "issuer": "NPTEL", "year": "2025"}],
    "achievements": ["won second prize in college hackathon"], "languages": ["English", "Malayalam"],
}
JD = "We are hiring a Graduate Software Engineer. Required skills: Python, SQL, Docker and Kubernetes. You will build REST APIs with Flask, write unit tests and work in an agile team."
S = {}
loop = asyncio.new_event_loop()


def wipe(mongo):
    for coll in OWNED:
        mongo[coll].delete_many({"student_id": SID})
    mongo.payment_webhook_events.delete_many({"event_id": {"$regex": "^TEST_"}})


def set_cfg(admin, tool, **kw):
    r = admin.put(f"/admin/career/tools/{tool}", json={**CFG, **kw})
    assert r.status_code == 200, r.text
    return r.json()


def tool_of(student, tool):
    return next(t for t in student.get("/student/career/tools").json()["tools"] if t["tool"] == tool)


@pytest.fixture(scope="module", autouse=True)
def setup(admin, mongo):
    before = {t["tool"]: {k: t[k] for k in CFG} for t in admin.get("/admin/career/tools").json()["tools"]}
    wipe(mongo)
    S["a0"] = admin.get("/admin/career/analytics").json()
    yield
    wipe(mongo)
    for tool, cfg in before.items():
        assert admin.put(f"/admin/career/tools/{tool}", json=cfg).status_code == 200


@pytest.fixture(scope="module")
def inproc(student):
    """Runs the real app in-process with test Razorpay secrets and a stubbed order call, so signature checks can be exercised."""
    os.environ.update(RAZORPAY_KEY_ID="rzp_test_local", RAZORPAY_KEY_SECRET="local_secret", RAZORPAY_WEBHOOK_SECRET="local_whsec")
    asyncio.set_event_loop(loop)
    sys.path.insert(0, "/app/backend")
    import career_core
    import server

    async def fake_order(amount, receipt, notes):
        return {"id": "order_TEST" + uuid.uuid4().hex[:12], "amount": amount}

    real, career_core.create_order = career_core.create_order, fake_order
    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app), base_url="http://inproc", timeout=120)

    def call(method, path, user=student, **kw):
        headers = kw.pop("headers", {})
        if user:
            headers["Authorization"] = "Bearer " + user.token()
        return loop.run_until_complete(client.request(method, "/api" + path, headers=headers, **kw))

    yield call
    loop.run_until_complete(client.aclose())
    career_core.create_order = real
    for k in ("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"):
        os.environ.pop(k, None)


def sign(order_id, payment_id):
    return hmac.new(b"local_secret", f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()


def hook(call, event_id, event, entity, secret=b"local_whsec"):
    body = json.dumps({"event": event, "payload": {"payment": {"entity": entity}}}).encode()
    return call("POST", "/webhooks/razorpay", user=None, content=body,
                headers={"x-razorpay-signature": hmac.new(secret, body, hashlib.sha256).hexdigest(), "x-razorpay-event-id": event_id,
                         "content-type": "application/json"})


@pytest.fixture(scope="module")
def other_student(new_user, mongo):
    c = new_user("career")
    r = c.post("/onboarding", json={"role": "student", "student": {"full_name": "TEST Career Other", "phone": "9000099999", "college_id": "demo-college",
                                                                   "department": "CSE", "course": "B.Tech", "graduation_year": 2027, "cgpa": 8.0}})
    assert r.status_code == 200, r.text
    org = mongo.users.find_one({"user_id": c.user_id})["org_id"]
    yield c
    for coll in OWNED:
        mongo[coll].delete_many({"student_id": org})
    mongo.students.delete_one({"id": org})
    mongo.users.delete_one({"user_id": c.user_id})
    mongo.notifications.delete_many({"title": "New student registered", "body": {"$regex": "TEST Career Other"}})


def test_only_super_admin_can_change_pricing(student, company, college):
    for c in (student, company, college):
        assert c.put("/admin/career/tools/resume", json={**CFG, "price": 1}).status_code == 403
        assert c.get("/admin/career/tools").status_code == 403
        assert c.get("/admin/career/analytics").status_code == 403


def test_pricing_validation(admin):
    bad = [{"promo_active": True, "promo_price": 500}, {"model": "trial_paid", "free_uses": 0}, {"price": 0.5},
           {"model": "package", "package_uses": 0}, {"categories": []}, {"model": "lifetime"}]
    for kw in bad:
        assert admin.put("/admin/career/tools/resume", json={**CFG, **kw}).status_code == 422, kw
    assert admin.put("/admin/career/tools/unknown", json=CFG).status_code == 422


def test_admin_enable_disable_blocks_students(admin, student):
    assert student.put("/student/career/resume/data", json=DATA).status_code == 200
    set_cfg(admin, "resume", enabled=False)
    t = tool_of(student, "resume")
    assert t["enabled"] is False and t["access"]["can_use"] is False
    assert student.post("/student/career/resume/generate", json={}).status_code == 403
    assert student.post("/student/career/purchases", json={"tool": "resume"}).status_code == 403
    set_cfg(admin, "resume")
    assert tool_of(student, "resume")["access"]["can_use"] is True


def test_student_sees_latest_price_and_models_are_independent(admin, student):
    set_cfg(admin, "resume", price=249)
    set_cfg(admin, "interview", price=99, model="pay_per_use", tax_pct=0)
    r, i = tool_of(student, "resume")["quote"], tool_of(student, "interview")["quote"]
    assert (r["base"], r["tax"], r["total"], r["model"], r["uses"], r["validity_days"]) == (249, 44.82, 293.82, "trial_paid", 3, 30)
    assert (i["base"], i["total"], i["model"], i["uses"]) == (99, 99, "pay_per_use", 1)
    set_cfg(admin, "resume", price=249, promo_active=True, promo_price=149, promo_label="TEST offer")
    q = tool_of(student, "resume")["quote"]
    assert q["promo"] is True and q["base"] == 149 and q["price"] == 249 and q["promo_label"] == "TEST offer"
    sub = set_cfg(admin, "interview", model="subscription", package_uses=0, price=499)
    assert sub["model"] == "subscription"
    q = tool_of(student, "interview")["quote"]
    assert q["uses"] is None and q["validity_days"] == 30
    set_cfg(admin, "resume")
    set_cfg(admin, "interview", price=99, model="pay_per_use", tax_pct=0)
    assert tool_of(student, "resume")["quote"]["base"] == 199


def test_admin_sets_free_limit(admin, student):
    set_cfg(admin, "resume", free_uses=2, model="package")
    assert tool_of(student, "resume")["access"]["free_left"] == 2
    set_cfg(admin, "resume", free_uses=0, model="package")
    a = tool_of(student, "resume")["access"]
    assert a["free_left"] == 0 and a["can_use"] is False and a["reason"] == "purchase_required"
    set_cfg(admin, "resume")
    assert tool_of(student, "resume")["access"]["free_left"] == 1


def test_generate_within_free_limit_keeps_facts(student):
    saved = student.get("/student/career/resume/data").json()
    assert saved["saved"] is True and saved["content"]["personal"]["name"] == DATA["personal"]["name"]
    r = student.post("/student/career/resume/generate", json={"name": "TEST resume", "mode": "ats", "template": "minimal_ats"})
    assert r.status_code == 200, r.text
    d = r.json()
    S["rid"], c = d["id"], d["content"]
    assert c["personal"] == DATA["personal"]
    assert [(e["degree"], e["cgpa"], e["institution"]) for e in c["education"]] == [("B.Tech", "8.4", "Demo Institute of Technology")]
    assert len(c["technical_skills"]) == 3 and {s.lower() for s in c["technical_skills"]} == {"python", "sql", "flask"}
    assert [x["name"] for x in c["certifications"]] == ["Python Basics"]
    assert len(c["projects"]) == 1 and c["projects"][0]["title"] == "Library tracker" and c["projects"][0]["bullets"]
    assert c["internships"] == [] and c["experience"] == [] and len(c["achievements"]) == 1
    text = json.dumps(c).lower()
    for invented in ("docker", "kubernetes", "aws", "react", "%"):
        assert invented not in text, invented
    a = tool_of(student, "resume")["access"]
    assert a["free_left"] == 0 and a["can_use"] is False


def test_paywall_after_free_limit(student):
    assert student.post("/student/career/resume/generate", json={}).status_code == 402
    body = {"action": "summary", "content": DATA}
    assert student.post(f"/student/career/resume/{S['rid']}/ai", json=body).status_code == 402
    assert student.post(f"/student/career/resume/{S['rid']}/analysis", json={"job_description": JD}).status_code == 402
    assert len(student.get("/student/career/resume").json()) == 1


def test_purchase_needs_gateway_keys(student):
    r = student.post("/student/career/purchases", json={"tool": "resume"})
    assert r.status_code == 503 and "Payment integration required" in r.json()["detail"]
    assert student.get("/student/career/tools").json()["razorpay_enabled"] is False


def test_failed_payment_does_not_unlock(inproc, student, mongo):
    order = inproc("POST", "/student/career/purchases", json={"tool": "resume"})
    assert order.status_code == 200, order.text
    o = order.json()
    S["p1"] = o
    assert o["amount"] == 23482 and o["quote"]["total"] == 234.82
    bad = inproc("POST", "/student/career/purchases/verify",
                 json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_TESTbad", "razorpay_signature": "0" * 64})
    assert bad.status_code == 400
    forged = inproc("POST", "/student/career/purchases/verify",
                    json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_TESTbad", "razorpay_signature": sign("order_other", "pay_TESTbad")})
    assert forged.status_code == 400
    assert mongo.tool_purchases.find_one({"id": o["purchase_id"]})["status"] == "failed"
    assert mongo.student_entitlements.count_documents({"student_id": SID}) == 0
    assert tool_of(student, "resume")["access"]["can_use"] is False
    assert student.post("/student/career/resume/generate", json={}).status_code == 402
    assert student.get(f"/student/career/purchases/{o['purchase_id']}/receipt").status_code == 404


def test_webhook_failure_and_bad_signature(inproc, mongo):
    o = inproc("POST", "/student/career/purchases", json={"tool": "resume"}).json()
    S["p2"] = o
    entity = {"id": "pay_TESTfail", "order_id": o["order_id"], "amount": o["amount"], "status": "failed", "error_description": "Card declined"}
    assert hook(inproc, "TEST_evt_x", "payment.captured", {**entity, "status": "captured"}, secret=b"wrong").status_code == 400
    assert hook(inproc, "TEST_evt_fail", "payment.failed", entity).json() == {"ok": True}
    p = mongo.tool_purchases.find_one({"id": o["purchase_id"]})
    assert p["status"] == "failed" and p["failure_reason"] == "Card declined"
    short = {"id": "pay_TESTshort", "order_id": o["order_id"], "amount": 100, "status": "captured"}
    assert hook(inproc, "TEST_evt_short", "payment.captured", short).status_code == 200
    assert mongo.payment_webhook_events.find_one({"event_id": "TEST_evt_short"})["result"] == "amount_mismatch"
    assert mongo.student_entitlements.count_documents({"student_id": SID}) == 0


def test_verified_payment_unlocks_package_once(inproc, student, other_student, mongo):
    o = S["p1"]
    good = {"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_TESTgood1", "razorpay_signature": sign(o["order_id"], "pay_TESTgood1")}
    assert inproc("POST", "/student/career/purchases/verify", user=other_student, json=good).status_code == 404
    r = inproc("POST", "/student/career/purchases/verify", json=good)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "paid" and r.json()["access_expires_at"]
    assert inproc("POST", "/student/career/purchases/verify", json=good).status_code == 200
    entity = {"id": "pay_TESTgood1", "order_id": o["order_id"], "amount": o["amount"], "status": "captured"}
    assert hook(inproc, "TEST_evt_cap", "payment.captured", entity).json() == {"ok": True}
    assert hook(inproc, "TEST_evt_cap", "payment.captured", entity).json() == {"ok": True, "duplicate": True}
    ents = list(mongo.student_entitlements.find({"student_id": SID}))
    assert len(ents) == 1 and ents[0]["uses_total"] == 3 and ents[0]["uses_used"] == 0 and ents[0]["tool"] == "resume"
    assert mongo.payment_transactions.count_documents({"payment_id": "pay_TESTgood1", "status": "captured"}) == 1
    a = tool_of(student, "resume")["access"]
    assert a["can_use"] is True and a["paid_left"] == 3 and a["has_plan"] is True
    assert tool_of(student, "interview")["access"]["has_plan"] is False
    assert inproc("POST", f"/student/career/purchases/{o['purchase_id']}/failed", json={"reason": "x"}).status_code == 200
    assert mongo.tool_purchases.find_one({"id": o["purchase_id"]})["status"] == "paid"


def test_webhook_alone_can_unlock(inproc, mongo):
    o = inproc("POST", "/student/career/purchases", json={"tool": "interview"}).json()
    S["p3"] = o
    entity = {"id": "pay_TESThook", "order_id": o["order_id"], "amount": o["amount"], "status": "captured"}
    assert hook(inproc, "TEST_evt_hook", "order.paid", entity).status_code == 200
    p = mongo.tool_purchases.find_one({"id": o["purchase_id"]})
    assert p["status"] == "paid" and p["verified_by"] == "webhook"
    assert mongo.student_entitlements.count_documents({"student_id": SID, "tool": "interview", "uses_total": 1}) == 1


def test_price_change_keeps_history(admin, student):
    set_cfg(admin, "resume", price=999, tax_pct=0)
    rows = {p["id"]: p for p in student.get("/student/career/purchases").json()["purchases"]}
    paid = rows[S["p1"]["purchase_id"]]
    assert (paid["price"], paid["tax"], paid["total"], paid["status"], paid["package_name"]) == (199, 35.82, 234.82, "paid", "TEST pack")
    assert rows[S["p2"]["purchase_id"]]["status"] == "failed"
    assert tool_of(student, "resume")["quote"]["total"] == 999
    set_cfg(admin, "resume")


def test_single_package_rule(admin, inproc):
    set_cfg(admin, "resume", allow_multiple=False)
    assert inproc("POST", "/student/career/purchases", json={"tool": "resume"}).status_code == 409
    set_cfg(admin, "resume")


def test_paid_credit_is_used_and_helpers_unlock(student):
    r = student.post("/student/career/resume/generate", json={"name": "TEST tailored", "job_description": JD})
    assert r.status_code == 200, r.text
    S["rid2"] = r.json()["id"]
    text = json.dumps(r.json()["content"]).lower()
    assert "docker" not in text and "kubernetes" not in text
    assert tool_of(student, "resume")["access"]["paid_left"] == 2
    ai = student.post(f"/student/career/resume/{S['rid']}/ai", json={"action": "suggest", "content": DATA})
    assert ai.status_code == 200 and isinstance(ai.json()["suggestions"], list)
    assert tool_of(student, "resume")["access"]["paid_left"] == 2


def test_ats_analysis_report(student):
    r = student.post(f"/student/career/resume/{S['rid']}/analysis", json={"job_description": JD})
    assert r.status_code == 200, r.text
    rep = r.json()["report"]
    assert {"python", "sql"} <= {s.lower() for s in rep["matched_skills"]}
    assert {"docker", "kubernetes"} <= {s.lower() for s in rep["missing_skills"]}
    assert 0 <= rep["coverage_pct"] <= 100 and 0 <= rep["match_estimate"] <= 100
    assert len(rep["structure"]) == 6 and "words" in rep["readability"] and "not guarantee" in rep["disclaimer"]
    assert len(student.get(f"/student/career/resume/{S['rid']}/analysis").json()) == 1


def test_resume_pdf_versions_rename_delete(student):
    rid = S["rid"]
    pdf = student.get(f"/student/career/resume/{rid}/pdf")
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf" and pdf.content[:5] == b"%PDF-"
    text = PdfReader(BytesIO(pdf.content)).pages[0].extract_text()
    assert "TEST Riya Nair" in text and "B.Tech" in text and "8.4" in text
    for tpl in ("modern", "fresher", "technical"):
        assert student.get(f"/student/career/resume/{rid}/pdf?template={tpl}").content[:5] == b"%PDF-"
    edited = {**DATA, "summary": "TEST edited summary"}
    up = student.put(f"/student/career/resume/{rid}", json={"name": "TEST renamed", "template": "technical", "content": edited})
    assert up.status_code == 200 and up.json()["name"] == "TEST renamed" and up.json()["content"]["summary"] == "TEST edited summary"
    v = student.post(f"/student/career/resume/{rid}/versions", json={"label": "TEST v2"})
    assert v.status_code == 200 and v.json()["version_no"] == 2
    detail = student.get(f"/student/career/resume/{rid}").json()
    assert [x["version_no"] for x in detail["versions"]] == [2, 1]
    first = detail["versions"][1]["id"]
    back = student.post(f"/student/career/resume/{rid}/versions/{first}/restore")
    assert back.status_code == 200 and back.json()["content"]["summary"] != "TEST edited summary"
    assert student.put(f"/student/career/resume/{rid}", json={"template": "comic"}).status_code == 422
    assert student.delete(f"/student/career/resume/{S['rid2']}").status_code == 200
    assert student.get(f"/student/career/resume/{S['rid2']}").status_code == 404


def test_receipt_and_purchase_history(student):
    hist = student.get("/student/career/purchases").json()
    assert {p["status"] for p in hist["purchases"]} == {"paid", "failed"}
    assert all("amount_paise" not in p and "user_id" not in p for p in hist["purchases"])
    ent = next(e for e in hist["entitlements"] if e["tool"] == "resume")
    assert ent["uses_total"] == 3 and ent["uses_used"] == 1 and ent["state"] == "active"
    rec = student.get(f"/student/career/purchases/{S['p1']['purchase_id']}/receipt")
    assert rec.status_code == 200 and rec.content[:5] == b"%PDF-"
    text = PdfReader(BytesIO(rec.content)).pages[0].extract_text()
    assert "234.82" in text and "pay_TESTgood1" in text


def test_revenue_counts_verified_payments_only(admin):
    a0, a1 = S["a0"], admin.get("/admin/career/analytics").json()
    assert round(a1["total_revenue"] - a0["total_revenue"], 2) == round(234.82 + 99, 2)
    assert a1["successful"] - a0["successful"] == 2 and a1["failed"] - a0["failed"] == 1
    by = {t["tool"]: t for t in a1["by_tool"]}
    by0 = {t["tool"]: t for t in a0["by_tool"]}
    assert round(by["resume"]["revenue"] - by0["resume"]["revenue"], 2) == 234.82
    assert round(by["interview"]["revenue"] - by0["interview"]["revenue"], 2) == 99
    assert a1["active_paid_users"] >= 1 and a1["most_purchased"]
    assert round(sum(d["total"] for d in a1["series"]["daily"]), 2) == a1["total_revenue"]
    assert round(sum(d["total"] for d in a1["series"]["monthly"]), 2) == a1["total_revenue"]
    assert any(p["razorpay_payment_id"] == "pay_TESTgood1" and p["status"] == "paid" for p in a1["recent"])
    assert admin.get("/admin/career/analytics?start=2020-01-01&end=2020-01-31").json()["total_revenue"] == 0
    assert admin.get("/admin/career/analytics?start=bad").status_code == 422
    csv = admin.get("/admin/career/analytics/export")
    assert csv.status_code == 200 and csv.headers["content-type"].startswith("text/csv")
    lines = csv.text.strip().splitlines()
    assert lines[0].startswith("receipt_no,id,student_name") and any("pay_TESTgood1" in ln and ",paid," in ln for ln in lines)


def test_mock_interview_end_to_end(admin, student, mongo):
    mongo.student_entitlements.delete_many({"student_id": SID, "tool": "interview"})
    opts = student.get("/student/career/interviews/options").json()
    assert opts["max_duration_min"] == 30 and len(opts["types"]) == 6
    set_cfg(admin, "interview", price=99, categories=["hr", "technical"], max_duration_min=20)
    opts = student.get("/student/career/interviews/options").json()
    assert [t["id"] for t in opts["types"]] == ["hr", "technical"] and opts["max_duration_min"] == 20
    base = {"role": "Software Engineer", "type": "technical", "level": "Fresher", "difficulty": "Easy", "num_questions": 3, "duration_min": 10}
    assert student.post("/student/career/interviews", json={**base, "type": "aptitude"}).status_code == 400
    assert student.post("/student/career/interviews", json={**base, "duration_min": 25}).status_code == 400
    assert student.post("/student/career/interviews", json={**base, "num_questions": 1}).status_code == 422
    assert tool_of(student, "interview")["access"]["free_left"] == 1
    r = student.post("/student/career/interviews", json=base)
    assert r.status_code == 200, r.text
    d = r.json()
    iid = S["iid"] = d["interview"]["id"]
    assert d["interview"]["status"] == "in_progress" and d["interview"]["mode"] == "text" and d["interview"]["intro"] and d["question"]["text"]
    assert tool_of(student, "interview")["access"]["can_use"] is False
    assert student.post("/student/career/interviews", json=base).status_code == 402
    answers = ["A list is mutable and a tuple is immutable in Python. I use tuples for fixed data like coordinates and lists when items change.",
               "I don't know.",
               "SQL joins combine rows from two tables using a related column. An inner join returns only matching rows, a left join keeps all rows from the left table."]
    mid = student.get(f"/student/career/interviews/{iid}").json()
    assert mid["report"] is None and mid["thread"][0]["review"] is None
    done, turns = False, 0
    while not done and turns < 8:
        res = student.post(f"/student/career/interviews/{iid}/answer", json={"text": answers[turns % 3]})
        assert res.status_code == 200, res.text
        done, turns = res.json()["done"], turns + 1
        assert done or res.json()["question"]["text"]
    assert done and 3 <= turns <= 5
    rep = res.json()["report"]
    assert 0 <= rep["overall"] <= 100 and len(rep["categories"]) == 7 and rep["answered"] == turns
    assert "Practice feedback" in rep["note"] and rep["improvements"] and rep["weak"] and rep["weak"][0]["better_answer"]
    assert all(0 <= c["score"] <= 100 for c in rep["categories"])
    assert student.post(f"/student/career/interviews/{iid}/answer", json={"text": "more"}).status_code == 409
    full = student.get(f"/student/career/interviews/{iid}").json()
    assert full["report"]["overall"] == rep["overall"] and full["interview"]["status"] == "completed"
    assert sum(1 for q in full["thread"] if not q["is_followup"]) == 3 and all(q["review"] for q in full["thread"] if q["answer"])
    hist = student.get("/student/career/interviews").json()
    assert hist[0]["id"] == iid and hist[0]["overall"] == rep["overall"] and hist[0]["type_label"] == "Technical Interview"
    assert mongo.mock_interview_reports.count_documents({"interview_id": iid}) == 1
    set_cfg(admin, "interview", price=99)


def test_students_cannot_reach_each_others_data(other_student):
    o = other_student
    assert o.get("/student/career/resume").json() == [] and o.get("/student/career/interviews").json() == []
    assert o.get("/student/career/purchases").json() == {"purchases": [], "entitlements": []}
    rid, iid, pid = S["rid"], S["iid"], S["p1"]["purchase_id"]
    for path in (f"/student/career/resume/{rid}", f"/student/career/resume/{rid}/pdf", f"/student/career/resume/{rid}/analysis",
                 f"/student/career/interviews/{iid}", f"/student/career/purchases/{pid}/receipt"):
        assert o.get(path).status_code == 404, path
    assert o.put(f"/student/career/resume/{rid}", json={"name": "hacked"}).status_code == 404
    assert o.delete(f"/student/career/resume/{rid}").status_code == 404
    assert o.post(f"/student/career/interviews/{iid}/answer", json={"text": "x"}).status_code == 404
    assert o.post(f"/student/career/interviews/{iid}/end").status_code == 404
    assert o.post(f"/student/career/purchases/{pid}/failed", json={}).status_code == 404
    assert o.get("/student/career/resume/data").json()["saved"] is False


def test_non_students_cannot_use_tools(company, admin):
    for c in (company, admin):
        assert c.get("/student/career/tools").status_code == 403
        assert c.post("/student/career/resume/generate", json={}).status_code == 403
        assert c.post("/student/career/interviews", json={}).status_code == 403
