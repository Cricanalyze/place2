# PlaceMate — PRD

## Original problem statement
1. "https://github.com/Cricanalyze/place1 — run this project as it is and it is public" (user choice: fix only what's needed to run; admin email is the `ADMIN_EMAIL` value in `backend/.env`).
2. "When a student takes a test his camera should ask permission; if denied, no test. When the camera is on, create a small software that downloads to local storage, runs and tracks his movements. If any extra person is in the camera, stop the test and tell malpractice. In parallel the microphone should be running; any human voice or mobile voice is malpractice too. Add this feature to test real talents."
3. Expansion: tab-switch / full-screen lock, face match, phone detection, recruiter flag review; AI Resume Builder; AI Mock Interview; Super Admin controlled pricing, free limits, packages, revenue analytics and Razorpay purchases. Must reuse the existing auth, dashboards, design system, database and roles.

## User choices
- Looking away / moving out of the camera: stop the test immediately (no warnings).
- Stopped test: scored on the answers so far, flagged, marked failed, attempt used up.
- Company sees: malpractice flag with reason and time, plus a photo of the moment.
- Face match: "photo should be analysed while changing so same person will change". Built as: the student adds a profile photo; a new photo is accepted only if it shows the same person; a camera photo is matched against it before every test.
- Resume credits: only a full resume generation uses a credit. AI wording help and ATS analysis are free while the student has a credit or active plan.
- Razorpay keys: to be added later. Until then checkout returns "Payment integration required" and nothing is unlocked.

## Architecture
- React (CRA + craco) frontend, FastAPI backend, MongoDB. Auth: Emergent-managed Clerk. Files: Emergent object storage (`backend/storage.py`). LLM: Claude Haiku through the Emergent LLM key (`career_core.llm_json`).
- Roles: super_admin, college, company, student. Students must pass a job's assessment before applying.

## Proctoring
- `frontend/src/lib/proctor.js`: in-browser monitor (MediaPipe face landmarks, EfficientDet phone detector, YAMNet voice classifier; about 52 MB cached in the browser). Nothing is streamed to the server.
  - Stops the test for: second face (1 s), phone in view (1 s), no face (2.5 s), head turned (2.5 s), camera or mic off (2 s), voice in two windows in a row, tab hidden, window unfocused for 1.5 s, leaving full screen.
- `frontend/src/pages/student/Proctor.jsx`: `ProctorGate` (permission, download, pre-start checks, full screen) and `ProctorTile`.
- Identity: `backend/face.py` (OpenCV YuNet + SFace). `POST/GET /api/student/profile/photo`; `POST /api/student/assessments/{id}/start` needs a camera photo that matches the profile photo.
- Malpractice: `POST /api/student/attempts/{id}/malpractice`; company views photo at `GET /api/company/attempts/{id}/malpractice-photo`; `POST /api/company/attempts/{id}/malpractice/clear` voids the attempt so the student can retake.

## Career Tools
- Backend: `career_core.py` (settings, quote, access, credit use, Razorpay order/verify/webhook helpers, LLM), `routes_career.py` (tools, purchases, receipt, `/api/webhooks/razorpay`), `routes_resume.py`, `resume_pdf.py`, `routes_interview.py`, `routes_career_admin.py`.
- Collections: `career_tool_settings`, `career_tool_pricing`, `career_tool_packages`, `student_tool_usage`, `student_entitlements`, `tool_purchases`, `payment_transactions`, `payment_webhook_events`, `student_resume_data`, `student_resumes`, `resume_versions`, `resume_analysis`, `mock_interviews`, `mock_interview_questions`, `mock_interview_answers`, `mock_interview_reports`.
- Student UI (`frontend/src/pages/student/career/`): My Career Tools, AI Resume Builder (details form, generate, editor with live preview, 4 templates, AI wording help, ATS check, versions, PDF), AI Mock Interview (setup, one question at a time, timer, report, history), Purchase History (receipts). Dashboard shows the two tool cards.
- Super Admin UI (`frontend/src/pages/admin/CareerAdmin.jsx`): Resume Builder Settings, Mock Interview Settings, Pricing Management, Usage & Revenue Analytics (CSV export).
- Pricing models: pay per use, package, monthly subscription (30 days, no auto-renew), free trial + paid. Promo price, tax %, daily limit, validity, single-package rule. Purchases store the price paid, so later price changes do not alter history.
- Payments: access is granted only by a server-verified Razorpay signature or a signed webhook with a matching amount; duplicates are ignored.

## Testing status (Nov 2026)
- `backend/tests/test_career_tools.py`: 22 pass (payments exercised in-process with test secrets and a stubbed order call).
- `backend/tests/test_proctoring.py`: 12 pass.
- `backend/tests/test_placemate_flow.py` + `test_onboarding_isolation.py`: 34 pass, 2 fail (`test_billing`, `test_admin_endpoints`) because Razorpay keys are not configured.
- Browser runs with simulated camera and microphone: `/root/proctest/e2e.py`.
- Not tested: a real Razorpay checkout, a physical webcam and microphone.

## Known limits
- Looking down is tolerated up to a steep angle so typing does not end a test; a phone lying flat on the desk is not always caught.
- The monitor runs in the browser; the server does not verify that it ran.
- Mock interviews are text only.

## Backlog
- P0: add Razorpay keys (key id, key secret, webhook secret), then run one real test payment.
- P1: voice mock interviews.
- P2: show attempts and flags inside the applicant detail view.
- P2: coupon codes for Career Tools.
