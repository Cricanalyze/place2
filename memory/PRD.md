# PlaceMate — PRD

## Original problem statement
1. "https://github.com/Cricanalyze/place1 — run this project as it is and it is public" (user choice: fix only what's needed to run; admin email `chanduh345@gmail.com`).
2. "When a student takes a test his camera should ask permission; if denied, no test. When the camera is on, create a small software that downloads to local storage, runs and tracks his movements. If any extra person is in the camera, stop the test and tell malpractice. In parallel the microphone should be running; any human voice or mobile voice is malpractice too. Add this feature to test real talents."

## User choices (proctoring)
- Looking away / moving out of the camera: stop the test immediately (no warnings).
- Stopped test: scored on the answers so far, flagged, marked failed, attempt used up (user picked both options; they were combined this way).
- Company sees: malpractice flag with reason and time, plus a photo of the moment.

## Architecture
- React (CRA + craco) frontend, FastAPI backend, MongoDB. Auth: Emergent-managed Clerk. Files: Emergent object storage (`backend/storage.py`). Razorpay optional (no keys configured, billing order returns 503).
- Roles: super_admin, college, company, student. Students must pass a job's assessment before applying.

## Proctoring (added Nov 2026)
- `frontend/src/lib/proctor.js`: in-browser monitor. Downloads MediaPipe's WASM runtimes (served from the `@mediapipe/tasks-vision` and `@mediapipe/tasks-audio` packages through a webpack asset rule in `craco.config.js`) and the face-landmark and YAMNet models in `frontend/public/proctor/models/` (about 45 MB in total, stored in the browser's Cache Storage), then runs fully on the student's device. No video or audio is uploaded.
  - Camera, 4 checks per second: second face held 1 s, no face held 2.5 s, head turned (yaw > 30°, up > 25°, down > 35°) held 2.5 s, camera or mic track off held 2 s.
  - Microphone: 1 s windows every 0.5 s, voice classes scoring 0.45 or more in two windows in a row.
- `frontend/src/pages/student/Proctor.jsx`: `ProctorGate` (permission, download progress, pre-start checks) and `ProctorTile` (live preview and status during the test).
- `frontend/src/pages/student/Assessment.jsx`: the attempt is only created after the gate passes; a violation posts the answers so far and one snapshot, then shows the result.
- Backend: `POST /api/student/attempts/{id}/malpractice` (multipart: reason, answers, photo), `GET /api/company/attempts/{id}/malpractice-photo`, `flagged` count on `GET /api/company/assessments`. Attempt fields: `malpractice`, `malpractice_type`, `malpractice_reason`, `malpractice_at`, `malpractice_photo`.
- Company UI: Assessments table shows a Malpractice count; Results sheet shows the flag, reason, time and photo.

## Testing status
- `backend/tests/test_proctoring.py`: 7 API tests pass.
- Browser runs with simulated camera and microphone feeds (`/root/proctest/e2e.py`): permission refused, clean run, second person, voice, left the frame, looked away, company photo view all behaved as expected.
- Not tested on a physical webcam and microphone.
- Existing suite: 34 pass, 2 fail (`test_billing`, `test_admin_endpoints`) because Razorpay keys are not configured.

## Known limits
- Looking down is tolerated up to a steep angle so typing on the keyboard does not end a test; reading a phone lying flat on the desk is not always caught.
- The monitor runs in the browser; the server does not verify that it ran.

## Backlog
- P1: stop the test on tab switch or leaving full screen.
- P1: face match against a profile photo before the test.
- P2: phone-in-frame detection; recruiter can clear a flag after review.
- P2: show attempts and flags inside the applicant detail view (backend already returns them).
- P2: Razorpay keys for paid plans.
