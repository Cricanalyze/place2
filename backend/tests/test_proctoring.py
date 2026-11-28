# Proctoring: a malpractice stop scores the answers so far, fails the attempt, and gives the company a photo
import json

import pytest

AID, JOB, SID = "demo-assessment", "demo-job", "test-student-1"
JPEG = b"\xff\xd8\xff\xe0" + b"TEST_photo" * 20 + b"\xff\xd9"


@pytest.fixture(autouse=True)
def fresh(mongo):
    mongo.attempts.delete_many({"assessment_id": AID, "student_id": SID})
    yield
    mongo.attempts.delete_many({"assessment_id": AID, "student_id": SID})


def start(student):
    r = student.post(f"/student/assessments/{AID}/start")
    assert r.status_code == 200, r.text
    return r.json()["attempt"]["id"]


def stop(student, attempt_id, reason="voice", answers=None, photo=JPEG):
    files = {"photo": ("moment.jpg", photo, "image/jpeg")} if photo else None
    return student.post(f"/student/attempts/{attempt_id}/malpractice", data={"reason": reason, "answers": json.dumps(answers or {})}, files=files)


def all_correct(mongo):
    qs = mongo.assessments.find_one({"id": AID})["questions"]
    return {q["id"]: (q["correct"] if q["type"] == "msq" else q["correct"][0]) if q["type"] != "short" else q["accepted_answers"][0]
            for q in qs if q["type"] != "coding"}


def test_unknown_reason_keeps_test_running(student):
    at = start(student)
    assert stop(student, at, reason="sneezed").status_code == 422
    assert student.post(f"/student/attempts/{at}/save", json={"answers": {"dq1": "b"}}).status_code == 200


def test_stop_scores_answers_but_fails(student, mongo):
    at = start(student)
    r = stop(student, at, "multiple_faces", all_correct(mongo))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["status"] == "submitted" and d["malpractice"] is True and d["malpractice_at"]
    assert d["malpractice_reason"] == "Another person was detected on camera"
    assert d["pct"] == 100 and d["passed"] is False
    assert "malpractice_photo" not in d
    got = student.get(f"/student/attempts/{at}").json()
    assert got["malpractice"] is True and got["passed"] is False and got["pct"] == 100


def test_stopped_attempt_is_final(student):
    at = start(student)
    assert stop(student, at, "voice", {"dq1": "b"}).json()["malpractice_reason"] == "A voice was detected by the microphone"
    again = stop(student, at, "no_face", {})
    assert again.status_code == 200 and again.json()["malpractice_reason"] == "A voice was detected by the microphone"
    assert student.post(f"/student/attempts/{at}/save", json={"answers": {}}).status_code == 409
    sub = student.post(f"/student/attempts/{at}/submit", json={"answers": {}}).json()
    assert sub["malpractice"] is True and sub["passed"] is False


def test_attempt_is_used_up_and_apply_stays_locked(student, mongo):
    stop(student, start(student), "looking_away", all_correct(mongo))
    job = student.get(f"/student/jobs/{JOB}").json()
    limit = mongo.assessments.find_one({"id": AID})["attempt_limit"]
    assert job["attempts_left"] == limit - 1 and job["passed"] is False and job["can_apply"] is False
    assert job["attempts"][0]["malpractice"] is True
    assert student.post(f"/student/jobs/{JOB}/apply").status_code == 403
    listed = [a for a in student.get("/student/attempts").json() if a["assessment_id"] == AID]
    assert listed and listed[0]["malpractice_reason"] == "Looked away from the screen"


def test_company_sees_flag_and_photo(student, company, college):
    at = start(student)
    stop(student, at, "multiple_faces", {"dq1": "b"})
    row = next(a for a in company.get("/company/assessments").json() if a["id"] == AID)
    assert row["flagged"] == 1
    attempt = next(t for t in company.get(f"/company/assessments/{AID}/attempts").json() if t["id"] == at)
    assert attempt["malpractice"] is True and attempt["malpractice_type"] == "multiple_faces" and attempt["malpractice_photo"]
    photo = company.get(f"/company/attempts/{at}/malpractice-photo")
    assert photo.status_code == 200 and photo.headers["content-type"] == "image/jpeg" and photo.content == JPEG
    assert student.get(f"/company/attempts/{at}/malpractice-photo").status_code == 403
    assert college.get(f"/company/attempts/{at}/malpractice-photo").status_code == 403
    notes = company.get("/notifications").json()["items"]
    assert any(n["title"] == "Malpractice flagged on your assessment" for n in notes)


def test_bad_or_missing_photo_still_flags(student, company):
    at = start(student)
    assert stop(student, at, "camera_off", {}, photo=b"<html>not a jpeg</html>").json()["malpractice"] is True
    assert company.get(f"/company/attempts/{at}/malpractice-photo").status_code == 404


def test_other_students_attempt_is_hidden(student, new_user):
    at = start(student)
    stranger = new_user("proctor")
    assert stranger.post(f"/student/attempts/{at}/malpractice", data={"reason": "voice"}).status_code in (403, 404)
    assert student.post(f"/student/attempts/{at}/save", json={"answers": {}}).status_code == 200
