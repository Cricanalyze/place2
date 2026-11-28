# Proctoring: a malpractice stop scores the answers so far, fails the attempt, and gives the company a photo
import json

import pytest
from conftest import asset, start_test

AID, JOB, SID = "demo-assessment", "demo-job", "test-student-1"
JPEG = b"\xff\xd8\xff\xe0" + b"TEST_photo" * 20 + b"\xff\xd9"


@pytest.fixture(autouse=True)
def fresh(mongo):
    mongo.attempts.delete_many({"assessment_id": AID, "student_id": SID})
    yield
    mongo.attempts.delete_many({"assessment_id": AID, "student_id": SID})


def start(student, face="face.jpg"):
    r = start_test(student, AID, face)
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


def test_new_reasons_are_recorded(student, mongo):
    for reason, text in (("phone", "A mobile phone was detected on camera"), ("tab_switch", "Switched to another tab or window"),
                         ("fullscreen_exit", "Left full screen")):
        mongo.attempts.delete_many({"assessment_id": AID, "student_id": SID})
        d = stop(student, start(student), reason, {"dq1": "b"}).json()
        assert d["malpractice"] is True and d["malpractice_reason"] == text and d["passed"] is False


def test_identity_check_blocks_other_people(student, mongo):
    assert student.post(f"/student/assessments/{AID}/start").status_code == 422
    other = start_test(student, AID, "face_other.jpg")
    assert other.status_code == 403 and "does not match your profile photo" in other.json()["detail"]
    assert start_test(student, AID, "no_face.jpg").status_code == 422
    assert student.post(f"/student/assessments/{AID}/start", files={"photo": ("me.jpg", b"not an image", "image/jpeg")}).status_code == 422
    assert mongo.attempts.count_documents({"assessment_id": AID, "student_id": SID}) == 0
    at = start(student, "face_same.jpg")
    assert start_test(student, AID, "face_other.jpg").status_code == 403
    assert start_test(student, AID).json()["attempt"]["id"] == at


def test_no_profile_photo_means_no_test(student, mongo):
    ref = mongo.student_faces.find_one({"student_id": SID})
    mongo.student_faces.delete_one({"student_id": SID})
    try:
        r = start_test(student, AID)
        assert r.status_code == 403 and "profile photo" in r.json()["detail"]
        assert student.get("/student/profile/photo").status_code == 404
    finally:
        mongo.student_faces.insert_one(ref)
    assert mongo.attempts.count_documents({"assessment_id": AID, "student_id": SID}) == 0


def test_profile_photo_changes_only_for_same_person(student, company, mongo):
    upload = lambda name: student.post("/student/profile/photo", files={"photo": (name, asset(name), "image/jpeg")})  # noqa: E731
    before = mongo.student_faces.find_one({"student_id": SID})["path"]
    other = upload("face_other.jpg")
    assert other.status_code == 422 and "same person" in other.json()["detail"]
    assert upload("no_face.jpg").status_code == 422
    assert student.post("/student/profile/photo", files={"photo": ("x.jpg", b"junk", "image/jpeg")}).status_code == 422
    assert mongo.student_faces.find_one({"student_id": SID})["path"] == before
    assert upload("face_same.jpg").status_code == 200
    assert mongo.student_faces.find_one({"student_id": SID})["path"] != before
    assert upload("face.jpg").status_code == 200
    photo = student.get("/student/profile/photo")
    assert photo.status_code == 200 and photo.headers["content-type"] == "image/jpeg" and photo.content[:3] == b"\xff\xd8\xff"
    assert "face_embedding" not in student.get("/student/profile").json() and student.get("/student/profile").json()["photo_at"]
    assert company.get("/student/profile/photo").status_code == 403


def test_company_clears_flag_and_student_can_retake(student, company, college, mongo):
    limit = mongo.assessments.find_one({"id": AID})["attempt_limit"]
    at = start(student)
    stop(student, at, "voice", {"dq1": "b"})
    assert student.get(f"/student/jobs/{JOB}").json()["attempts_left"] == limit - 1
    assert student.post(f"/company/attempts/{at}/malpractice/clear").status_code == 403
    assert college.post(f"/company/attempts/{at}/malpractice/clear").status_code == 403
    assert company.post(f"/company/attempts/{at}/malpractice/clear").status_code == 200
    assert company.post(f"/company/attempts/{at}/malpractice/clear").status_code == 404
    job = student.get(f"/student/jobs/{JOB}").json()
    assert job["attempts_left"] == limit and job["attempts"][0]["malpractice_cleared"] is True and job["passed"] is False
    row = next(a for a in company.get("/company/assessments").json() if a["id"] == AID)
    assert row["flagged"] == 0
    seen = next(t for t in company.get(f"/company/assessments/{AID}/attempts").json() if t["id"] == at)
    assert seen["malpractice_cleared"] is True and seen["malpractice_cleared_by"] and seen["voided"] is True
    assert any(n["title"] == "Malpractice flag cleared" for n in student.get("/notifications").json()["items"])
    second = start(student)
    assert second != at and student.get(f"/student/attempts/{second}").json()["attempt_no"] == 2
