from datetime import datetime, timedelta, timezone

from pymongo import ASCENDING, DESCENDING, IndexModel

from core import db, now

PLANS = [
    {"id": "college_starter", "audience": "college", "name": "Starter", "price": 4999, "period": "year", "order": 1,
     "features": ["Basic student management", "Job listings", "Basic placement reports"], "limits": {}},
    {"id": "college_growth", "audience": "college", "name": "Growth", "price": 14999, "period": "year", "order": 2,
     "features": ["Bulk student uploads", "Assessment analytics", "Placement drives", "Advanced reports"], "limits": {}},
    {"id": "college_enterprise", "audience": "college", "name": "Enterprise", "price": 39999, "period": "year", "order": 3,
     "features": ["All Growth features", "Advanced analytics", "Custom branding", "Priority support"], "limits": {}},
    {"id": "company_free", "audience": "company", "name": "Free", "price": 0, "period": "month", "order": 1,
     "features": ["Up to 3 active job postings", "Basic applicant management"], "limits": {"active_jobs": 3}},
    {"id": "company_professional", "audience": "company", "name": "Professional", "price": 2999, "period": "month", "order": 2,
     "features": ["Up to 25 active job postings", "Assessment creation", "Candidate analytics", "Interview management"], "limits": {"active_jobs": 25}},
    {"id": "company_enterprise", "audience": "company", "name": "Enterprise", "price": 9999, "period": "month", "order": 3,
     "features": ["Higher usage limits", "Advanced analytics", "Priority support", "Custom recruitment workflows"], "limits": {"active_jobs": 1000}},
]

INDEXES = {
    "users": [IndexModel([("user_id", ASCENDING)], unique=True), IndexModel([("role", ASCENDING), ("org_id", ASCENDING)])],
    "colleges": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("status", ASCENDING)])],
    "companies": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("status", ASCENDING)])],
    "students": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("college_id", ASCENDING), ("email", ASCENDING)], unique=True),
                 IndexModel([("user_id", ASCENDING)])],
    "jobs": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("company_id", ASCENDING)]), IndexModel([("status", ASCENDING)])],
    "assessments": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("job_id", ASCENDING)], unique=True)],
    "attempts": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("assessment_id", ASCENDING), ("student_id", ASCENDING)]),
                 IndexModel([("company_id", ASCENDING)]), IndexModel([("college_id", ASCENDING)])],
    "applications": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("job_id", ASCENDING), ("student_id", ASCENDING)], unique=True),
                     IndexModel([("company_id", ASCENDING)]), IndexModel([("college_id", ASCENDING)])],
    "interviews": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("company_id", ASCENDING)]), IndexModel([("college_id", ASCENDING)]),
                   IndexModel([("student_id", ASCENDING)])],
    "offers": [IndexModel([("application_id", ASCENDING)], unique=True), IndexModel([("college_id", ASCENDING)])],
    "drives": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("college_id", ASCENDING)])],
    "notifications": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)])],
    "subscription_plans": [IndexModel([("id", ASCENDING)], unique=True)],
    "payments": [IndexModel([("order_id", ASCENDING)], unique=True), IndexModel([("org_id", ASCENDING)])],
    "audit_logs": [IndexModel([("created_at", DESCENDING)])],
    "student_faces": [IndexModel([("student_id", ASCENDING)], unique=True)],
    "career_tool_settings": [IndexModel([("tool", ASCENDING)], unique=True)],
    "career_tool_pricing": [IndexModel([("tool", ASCENDING)], unique=True)],
    "career_tool_packages": [IndexModel([("tool", ASCENDING)], unique=True)],
    "student_resume_data": [IndexModel([("student_id", ASCENDING)], unique=True)],
    "student_resumes": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("student_id", ASCENDING), ("updated_at", DESCENDING)])],
    "resume_versions": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("resume_id", ASCENDING), ("version_no", ASCENDING)], unique=True)],
    "resume_analysis": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("resume_id", ASCENDING), ("created_at", DESCENDING)])],
    "mock_interviews": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("student_id", ASCENDING), ("started_at", DESCENDING)])],
    "mock_interview_questions": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("interview_id", ASCENDING), ("order", ASCENDING)], unique=True)],
    "mock_interview_answers": [IndexModel([("question_id", ASCENDING)], unique=True), IndexModel([("interview_id", ASCENDING)])],
    "mock_interview_reports": [IndexModel([("interview_id", ASCENDING)], unique=True)],
    "student_tool_usage": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("student_id", ASCENDING), ("tool", ASCENDING), ("created_at", DESCENDING)]),
                           IndexModel([("student_id", ASCENDING), ("tool", ASCENDING), ("free_seq", ASCENDING)], unique=True,
                                      partialFilterExpression={"free_seq": {"$exists": True}})],
    "student_entitlements": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("purchase_id", ASCENDING)], unique=True),
                             IndexModel([("student_id", ASCENDING), ("tool", ASCENDING)])],
    "tool_purchases": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("razorpay_order_id", ASCENDING)], unique=True),
                       IndexModel([("student_id", ASCENDING), ("created_at", DESCENDING)]), IndexModel([("status", ASCENDING), ("paid_at", DESCENDING)])],
    "payment_transactions": [IndexModel([("id", ASCENDING)], unique=True), IndexModel([("purchase_id", ASCENDING)]),
                             IndexModel([("payment_id", ASCENDING)], unique=True, partialFilterExpression={"payment_id": {"$type": "string"}})],
    "payment_webhook_events": [IndexModel([("event_id", ASCENDING)], unique=True)],
}


async def ensure_indexes(log):
    for coll, models in INDEXES.items():
        for m in models:
            try:
                await db[coll].create_indexes([m])
            except Exception as exc:
                log.error("index %s: %s", coll, exc)


async def seed():
    for p in PLANS:
        await db.subscription_plans.update_one({"id": p["id"]}, {"$setOnInsert": {**p, "active": True, "created_at": now()}}, upsert=True)
    if await db.colleges.find_one({"id": "demo-college"}):
        return
    ts = now()
    year = datetime.now(timezone.utc).year + 1
    await db.colleges.insert_one({"id": "demo-college", "name": "[SAMPLE] Demo Institute of Technology", "official_email": "tpo@demo-institute.example",
                                  "contact_person": "Demo TPO", "phone": "9000000001", "address": "Sample Address, Bengaluru",
                                  "website": "https://demo-institute.example", "departments": ["CSE", "IT", "ECE", "MECH"],
                                  "status": "approved", "plan_id": "college_growth", "owner_user_id": None, "created_at": ts, "updated_at": ts})
    await db.companies.insert_one({"id": "demo-company", "name": "[SAMPLE] Demo Tech Pvt Ltd", "official_email": "hr@demotech.example",
                                   "industry": "Software", "website": "https://demotech.example", "contact_person": "Demo HR",
                                   "phone": "9000000002", "description": "Sample company created for testing PlaceMate.",
                                   "location": "Bengaluru", "size": "201-500", "logo": None, "status": "approved",
                                   "plan_id": "company_professional", "owner_user_id": None, "created_at": ts, "updated_at": ts})
    students = [("Aarav Sharma", "CSE", 8.6, 0), ("Diya Patel", "IT", 7.9, 0), ("Rohan Iyer", "ECE", 6.8, 1),
                ("Sneha Reddy", "CSE", 9.1, 0), ("Kabir Singh", "MECH", 7.2, 2)]
    for i, (name, dep, cgpa, bl) in enumerate(students):
        await db.students.insert_one({"id": f"demo-student-{i+1}", "college_id": "demo-college", "user_id": None, "name": f"[SAMPLE] {name}",
                                      "email": f"sample.student{i+1}@demo-institute.example", "phone": f"90000001{i:02d}",
                                      "department": dep, "course": "B.Tech", "graduation_year": year, "cgpa": cgpa, "backlogs": bl,
                                      "skills": ["Python", "SQL"], "projects": "", "internships": "", "certifications": "",
                                      "linkedin": "", "github": "", "resume": None, "verified": i % 2 == 0,
                                      "placement_status": "unplaced", "created_at": ts, "updated_at": ts})
    deadline = (datetime.now(timezone.utc) + timedelta(days=30)).date().isoformat()
    await db.jobs.insert_one({"id": "demo-job", "company_id": "demo-company", "company_name": "[SAMPLE] Demo Tech Pvt Ltd",
                              "title": "[SAMPLE] Graduate Software Engineer", "description": "Sample role: build and maintain web services, write clean code and collaborate with product teams.",
                              "job_type": "Full-time Job", "employment_type": "Permanent", "location": "Bengaluru", "work_mode": "Hybrid",
                              "salary_min": 6, "salary_max": 9, "openings": 10, "skills": ["Python", "JavaScript", "SQL"],
                              "eligible_courses": ["B.Tech"], "eligible_branches": ["CSE", "IT", "ECE"], "min_cgpa": 7.0, "max_backlogs": 0,
                              "graduation_years": [year], "deadline": deadline, "assessment_required": True, "status": "published",
                              "created_at": ts, "updated_at": ts})
    qs = [
        {"id": "dq1", "type": "mcq", "category": "Quantitative Aptitude", "text": "What is 15% of 200?", "marks": 1,
         "options": [{"id": "a", "text": "20"}, {"id": "b", "text": "30"}, {"id": "c", "text": "35"}, {"id": "d", "text": "40"}], "correct": ["b"], "accepted_answers": []},
        {"id": "dq2", "type": "tf", "category": "Technical Knowledge", "text": "HTTP is a stateless protocol.", "marks": 1,
         "options": [{"id": "true", "text": "True"}, {"id": "false", "text": "False"}], "correct": ["true"], "accepted_answers": []},
        {"id": "dq3", "type": "msq", "category": "Programming", "text": "Which of these are Python data types?", "marks": 2,
         "options": [{"id": "a", "text": "list"}, {"id": "b", "text": "tuple"}, {"id": "c", "text": "vector"}, {"id": "d", "text": "dict"}], "correct": ["a", "b", "d"], "accepted_answers": []},
        {"id": "dq4", "type": "short", "category": "Technical Knowledge", "text": "What does SQL stand for?", "marks": 1,
         "options": [], "correct": [], "accepted_answers": ["Structured Query Language"]},
        {"id": "dq5", "type": "mcq", "category": "Logical Reasoning", "text": "Find the next number: 2, 6, 12, 20, ?", "marks": 1,
         "options": [{"id": "a", "text": "28"}, {"id": "b", "text": "30"}, {"id": "c", "text": "32"}], "correct": ["b"], "accepted_answers": []},
    ]
    await db.assessments.insert_one({"id": "demo-assessment", "job_id": "demo-job", "job_title": "[SAMPLE] Graduate Software Engineer",
                                     "company_id": "demo-company", "title": "[SAMPLE] SDE Screening Test",
                                     "instructions": "Answer all questions. Do not refresh the page. The test auto-submits when time runs out.",
                                     "duration_min": 10, "passing_pct": 60, "negative_marking": False, "negative_fraction": 0.25,
                                     "start_at": None, "end_at": None, "attempt_limit": 2, "questions": qs, "total_marks": 6,
                                     "num_questions": 5, "status": "published", "created_at": ts, "updated_at": ts})
