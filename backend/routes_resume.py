import json
import re
from typing import Annotated, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, StringConstraints, model_validator
from starlette.concurrency import run_in_threadpool

import career_core as cc
from core import db, NOPROJ, now, new_id, require_role
from resume_pdf import TEMPLATES, resume_pdf

router = APIRouter(prefix="/api/student/career/resume")
student_only = require_role("student")
Short = Annotated[str, StringConstraints(max_length=160, strip_whitespace=True)]
Line = Annotated[str, StringConstraints(max_length=400, strip_whitespace=True)]
Long = Annotated[str, StringConstraints(max_length=2000, strip_whitespace=True)]
Template = Literal["modern", "minimal_ats", "fresher", "technical"]
ALL = {"summary", "objective", "projects", "internships", "experience", "achievements", "skills"}
FIELDS = {"professional": ALL, "ats": ALL, "grammar": ALL, "tailor": ALL, "summary": {"summary"}, "objective": {"objective"},
          "projects": {"projects"}, "skills": {"skills"}}
TASKS = {
    "professional": "Write a polished professional resume from the student's data.",
    "ats": "Write an ATS-friendly resume: plain wording, standard phrases, keywords taken only from the student's own data.",
    "grammar": "Fix grammar, spelling and sentence structure only. Keep the meaning and the facts exactly the same.",
    "tailor": "Reword the resume to emphasise what is relevant to the job description, using only facts already in the student's data.",
    "summary": "Write a professional summary from the student's data.",
    "objective": "Write a professional career objective from the student's data.",
    "projects": "Improve the project descriptions into clear bullet points.",
    "skills": "Rewrite each skill name in its standard professional form (for example correct capitalisation). Never add, merge or remove a skill.",
}
SYSTEM = """You are a resume editor for students applying to campus placements in India. You only improve wording.
Hard rules:
- Never add a fact that is not in the student's data: no new skills, tools, technologies, numbers, percentages, dates, employers, colleges, degrees, certifications, projects, awards or responsibilities.
- Never introduce a proper noun, product name or acronym that is not already in the student's data. Keep names exactly as written (keep "CSE" as "CSE").
- If a source field is empty and nothing in the data supports it, return it empty. Do not fill gaps.
- Use clear, simple professional English. Bullets start with an action verb, no first person, at most 28 words each.
Return only JSON."""
TOKEN = re.compile(r"[A-Za-z0-9][A-Za-z0-9+#.&/'-]*")


class Personal(BaseModel):
    name: Short = ""
    email: Short = ""
    phone: Short = ""
    location: Short = ""
    linkedin: Short = ""
    github: Short = ""
    portfolio: Short = ""


class Edu(BaseModel):
    id: Short = ""
    degree: Short = ""
    institution: Short = ""
    department: Short = ""
    start: Short = ""
    end: Short = ""
    cgpa: Short = ""


class Entry(BaseModel):
    id: Short = ""
    title: Short = ""
    tech: Line = ""
    link: Short = ""
    role: Short = ""
    company: Short = ""
    start: Short = ""
    end: Short = ""
    description: Long = ""
    bullets: List[Line] = Field(default_factory=list, max_length=10)


class Cert(BaseModel):
    id: Short = ""
    name: Short = ""
    issuer: Short = ""
    year: Short = ""


class Content(BaseModel):
    personal: Personal = Field(default_factory=Personal)
    summary: Long = ""
    objective: Long = ""
    education: List[Edu] = Field(default_factory=list, max_length=10)
    technical_skills: List[Short] = Field(default_factory=list, max_length=60)
    soft_skills: List[Short] = Field(default_factory=list, max_length=30)
    projects: List[Entry] = Field(default_factory=list, max_length=15)
    internships: List[Entry] = Field(default_factory=list, max_length=15)
    experience: List[Entry] = Field(default_factory=list, max_length=15)
    certifications: List[Cert] = Field(default_factory=list, max_length=25)
    achievements: List[Line] = Field(default_factory=list, max_length=20)
    languages: List[Short] = Field(default_factory=list, max_length=15)

    @model_validator(mode="after")
    def tidy(self):
        for key in ("education", "projects", "internships", "experience", "certifications"):
            for item in getattr(self, key):
                item.id = item.id or new_id()
        for key in ("technical_skills", "soft_skills", "achievements", "languages"):
            setattr(self, key, [x for x in getattr(self, key) if x])
        for key in ("projects", "internships", "experience"):
            for item in getattr(self, key):
                item.bullets = [b for b in item.bullets if b]
        return self


def invented(text: str, source: str) -> list:
    """Words in text that look like new facts: numbers or mid-sentence capitalised terms missing from source."""
    src, bad = source.lower(), []
    for sentence in re.split(r"(?<=[.!?])\s+|\n", text):
        for i, word in enumerate(TOKEN.findall(sentence)):
            core = word.strip(".,'-/").lower()
            if core and (any(ch.isdigit() for ch in core) or (i > 0 and word[0].isupper())) and core not in src:
                bad.append(word)
    return bad


def same_skill(new: str, old: str) -> bool:
    a, b = re.sub(r"[^a-z0-9+#]", "", new.lower()), re.sub(r"[^a-z0-9+#]", "", old.lower())
    if not a or (set("+#") & set(a)) - set(b):
        return False
    words = lambda s: set(re.findall(r"[a-z0-9+#]{3,}", s.lower()))  # noqa: E731
    return a == b or bool(words(new) & words(old)) or (min(len(a), len(b)) >= 3 and (a in b or b in a))


def entry_text(e: Entry) -> str:
    return " ".join([e.title, e.tech, e.role, e.company, e.start, e.end, e.description, *e.bullets])


def split_text(text: str) -> list:
    return [s.strip(" -•") for s in re.split(r"[\n•;]+|(?<=[.!?])\s+", text) if s.strip(" -•")][:6]


def resume_text(c: Content) -> str:
    p = c.personal
    parts = [p.name, p.email, p.phone, p.location, p.linkedin, p.github, p.portfolio, c.summary, c.objective,
             *c.technical_skills, *c.soft_skills, *c.achievements, *c.languages]
    parts += [" ".join([e.degree, e.institution, e.department, e.start, e.end, e.cgpa]) for e in c.education]
    parts += [entry_text(e) for key in ("projects", "internships", "experience") for e in getattr(c, key)]
    parts += [" ".join([x.name, x.issuer, x.year]) for x in c.certifications]
    return "\n".join(x for x in parts if x)


def apply_rewrite(c: Content, out: dict, fields: set, jd: str = "") -> Content:
    new, facts = c.model_copy(deep=True), json.dumps(c.model_dump(), ensure_ascii=False)

    def keep(text) -> str:
        parts = [s.strip() for s in re.split(r"(?<=[.!?])\s+", str(text or "").strip()) if s.strip()]
        return " ".join(s for s in parts if not invented(s, facts))[:2000]

    for key in ("summary", "objective"):
        if key in fields:
            setattr(new, key, keep(out.get(key)) or getattr(c, key))
    for key in ("projects", "internships", "experience"):
        if key not in fields:
            continue
        got = {str(x.get("id")): x.get("bullets") or [] for x in out.get(key) or [] if isinstance(x, dict)}
        for e in getattr(new, key):
            src = entry_text(e)
            good = [b.strip()[:400] for b in got.get(e.id, []) if isinstance(b, str) and b.strip() and not invented(b, src)]
            e.bullets = good[:6] or e.bullets or split_text(e.description)
    got = out.get("achievements") or []
    if "achievements" in fields and len(got) == len(c.achievements):
        new.achievements = [g.strip()[:400] if isinstance(g, str) and g.strip() and not invented(g, old) else old
                            for g, old in zip(got, c.achievements)]
    if "skills" in fields:
        for key in ("technical_skills", "soft_skills"):
            got, old = out.get(key) or [], getattr(c, key)
            if len(got) == len(old):
                setattr(new, key, [g.strip()[:160] if isinstance(g, str) and same_skill(g, o) else o for g, o in zip(got, old)])
    if jd:
        low = jd.lower()
        new.technical_skills = sorted(new.technical_skills, key=lambda s: s.lower() not in low)
    return new


async def rewrite(c: Content, mode: str, jd: str = "", style: str = "") -> Content:
    src = c.model_dump()
    for key in ("projects", "internships", "experience"):
        for e in src[key]:
            e["text"] = " ".join([e.pop("description"), *e.pop("bullets")]).strip()
    task = TASKS[mode] + (f" Style: {TASKS[style]}" if style and style != mode else "")
    job = f"\nJob description (for emphasis only, never a source of facts about the student):\n<job>\n{jd[:6000]}\n</job>\n" if jd else ""
    prompt = f"""Task: {task}
{job}
Student data (the only source of facts):
{json.dumps(src, ensure_ascii=False)}

Return JSON with exactly these keys:
{{"summary": "2-3 sentence professional summary", "objective": "1-2 sentence career objective",
"projects": [{{"id": "same id", "bullets": ["..."]}}], "internships": [{{"id": "same id", "bullets": ["..."]}}],
"experience": [{{"id": "same id", "bullets": ["..."]}}], "achievements": ["same count and order as the data"],
"technical_skills": ["same count and order as the data"], "soft_skills": ["same count and order as the data"]}}
Give each entry 2-4 bullets built only from that entry's own text. If an entry has no text, return an empty bullets list."""
    out = await cc.llm_json(SYSTEM, prompt, f"resume-{new_id()}")
    return apply_rewrite(c, out, FIELDS[mode], jd)


def profile_content(s: dict, college: Optional[dict]) -> dict:
    lines = lambda v: [x.strip(" -•\t") for x in str(v or "").splitlines() if x.strip(" -•\t")]  # noqa: E731
    first = lambda x: re.split(r"\s+[-–:|]\s+", x, maxsplit=1)[0][:150]  # noqa: E731
    edu = [{"degree": s.get("course") or "", "institution": (college or {}).get("name", "")[:150], "department": s.get("department") or "",
            "end": str(s.get("graduation_year") or ""), "cgpa": str(s.get("cgpa") or "")}]
    edu += [{"degree": label, "cgpa": f"{s[key]}%"} for label, key in (("Class XII", "twelfth_pct"), ("Class X", "tenth_pct")) if s.get(key) is not None]
    return Content(
        personal={"name": s.get("name") or "", "email": s.get("email") or "", "phone": s.get("phone") or "",
                  "location": (s.get("address") or "")[:150], "linkedin": s.get("linkedin") or "", "github": s.get("github") or ""},
        education=edu, technical_skills=[str(k)[:150] for k in s.get("skills") or []],
        projects=[{"title": first(x), "description": x[:2000]} for x in lines(s.get("projects"))][:15],
        internships=[{"role": first(x), "description": x[:2000]} for x in lines(s.get("internships"))][:15],
        certifications=[{"name": x[:150]} for x in lines(s.get("certifications"))][:25]).model_dump()


async def _college(s: dict):
    return await db.colleges.find_one({"id": s["college_id"]}, {"_id": 0, "name": 1})


@router.get("/data")
async def get_data(member: dict = Depends(student_only)):
    doc = await db.student_resume_data.find_one({"student_id": member["org_id"]}, NOPROJ)
    if doc:
        return {"content": doc["content"], "saved": True, "updated_at": doc["updated_at"]}
    return {"content": profile_content(member["org"], await _college(member["org"])), "saved": False, "updated_at": None}


@router.get("/data/import")
async def import_profile(member: dict = Depends(student_only)):
    return {"content": profile_content(member["org"], await _college(member["org"]))}


@router.put("/data")
async def save_data(body: Content, member: dict = Depends(student_only)):
    ts = now()
    await db.student_resume_data.update_one({"student_id": member["org_id"]}, {"$set": {"content": body.model_dump(), "updated_at": ts},
                                                                               "$setOnInsert": {"created_at": ts}}, upsert=True)
    return {"ok": True, "updated_at": ts}


def public(r: dict) -> dict:
    return {k: r.get(k) for k in ("id", "name", "template", "mode", "content", "version_no", "created_at", "updated_at")}


async def own(rid: str, member: dict) -> dict:
    r = await db.student_resumes.find_one({"id": rid, "student_id": member["org_id"]}, NOPROJ)
    if not r:
        raise HTTPException(status_code=404, detail="Resume not found")
    return r


async def add_version(r: dict, content: dict, source: str, label: str = "") -> dict:
    last = await db.resume_versions.find_one({"resume_id": r["id"]}, {"version_no": 1}, sort=[("version_no", -1)])
    v = {"id": new_id(), "resume_id": r["id"], "student_id": r["student_id"], "version_no": (last["version_no"] if last else 0) + 1,
         "label": label, "source": source, "template": r["template"], "content": content, "created_at": now()}
    await db.resume_versions.insert_one({**v})
    return v


@router.get("")
async def list_resumes(member: dict = Depends(student_only)):
    rows = await db.student_resumes.find({"student_id": member["org_id"]}, {"_id": 0, "content": 0}).sort("updated_at", -1).to_list(100)
    return [{k: r.get(k) for k in ("id", "name", "template", "mode", "version_no", "created_at", "updated_at")} for r in rows]


class GenerateIn(BaseModel):
    name: Short = ""
    mode: Literal["professional", "ats"] = "professional"
    template: Template = "modern"
    job_description: Annotated[str, StringConstraints(max_length=8000)] = ""


@router.post("/generate")
async def generate(body: GenerateIn, member: dict = Depends(student_only)):
    sid = member["org_id"]
    data = await db.student_resume_data.find_one({"student_id": sid}, NOPROJ)
    if not data:
        raise HTTPException(status_code=400, detail="Save your details first, then generate a resume")
    content = Content(**data["content"])
    if not content.personal.name or not (content.education or content.technical_skills or content.projects):
        raise HTTPException(status_code=400, detail="Add your name and at least your education, skills or a project before generating")
    count = await db.student_resumes.count_documents({"student_id": sid})
    if count >= 30:
        raise HTTPException(status_code=400, detail="You can keep up to 30 resumes. Delete one to generate another.")
    usage, jd = await cc.consume(sid, "resume"), body.job_description.strip()
    try:
        new = await rewrite(content, "tailor" if jd else body.mode, jd, body.mode)
    except cc.AIError as e:
        await cc.refund(usage)
        raise HTTPException(status_code=502, detail=str(e)) from e
    ts = now()
    r = {"id": new_id(), "student_id": sid, "name": body.name or f"Resume {count + 1}", "template": body.template, "mode": body.mode,
         "content": new.model_dump(), "version_no": 1, "created_at": ts, "updated_at": ts}
    await db.student_resumes.insert_one({**r})
    await add_version(r, r["content"], "generated", "AI generated")
    await db.student_tool_usage.update_one({"id": usage["id"]}, {"$set": {"ref": r["id"]}})
    return public(r)


@router.get("/{rid}")
async def get_resume(rid: str, member: dict = Depends(student_only)):
    r = await own(rid, member)
    versions = await db.resume_versions.find({"resume_id": rid}, {"_id": 0, "content": 0}).sort("version_no", -1).to_list(100)
    return {**public(r), "versions": versions}


class ResumeIn(BaseModel):
    name: Optional[Annotated[str, StringConstraints(min_length=1, max_length=160, strip_whitespace=True)]] = None
    template: Optional[Template] = None
    content: Optional[Content] = None


@router.put("/{rid}")
async def update_resume(rid: str, body: ResumeIn, member: dict = Depends(student_only)):
    await own(rid, member)
    upd = {"updated_at": now()}
    if body.name is not None:
        upd["name"] = body.name
    if body.template is not None:
        upd["template"] = body.template
    if body.content is not None:
        upd["content"] = body.content.model_dump()
    await db.student_resumes.update_one({"id": rid}, {"$set": upd})
    return public(await own(rid, member))


@router.delete("/{rid}")
async def delete_resume(rid: str, member: dict = Depends(student_only)):
    await own(rid, member)
    await db.student_resumes.delete_one({"id": rid})
    await db.resume_versions.delete_many({"resume_id": rid})
    await db.resume_analysis.delete_many({"resume_id": rid})
    return {"ok": True}


class VersionIn(BaseModel):
    label: Short = ""


@router.post("/{rid}/versions")
async def save_version(rid: str, body: VersionIn, member: dict = Depends(student_only)):
    r = await own(rid, member)
    if await db.resume_versions.count_documents({"resume_id": rid}) >= 50:
        raise HTTPException(status_code=400, detail="This resume already has 50 saved versions")
    v = await add_version(r, r["content"], "saved", body.label)
    await db.student_resumes.update_one({"id": rid}, {"$set": {"version_no": v["version_no"]}})
    return {k: v[k] for k in ("id", "version_no", "label", "source", "created_at")}


@router.post("/{rid}/versions/{vid}/restore")
async def restore_version(rid: str, vid: str, member: dict = Depends(student_only)):
    await own(rid, member)
    v = await db.resume_versions.find_one({"id": vid, "resume_id": rid}, NOPROJ)
    if not v:
        raise HTTPException(status_code=404, detail="Version not found")
    await db.student_resumes.update_one({"id": rid}, {"$set": {"content": v["content"], "updated_at": now()}})
    return public(await own(rid, member))


class AiIn(BaseModel):
    action: Literal["summary", "objective", "grammar", "projects", "skills", "tailor", "suggest"]
    content: Content
    job_description: Annotated[str, StringConstraints(max_length=8000)] = ""


@router.post("/{rid}/ai")
async def ai_action(rid: str, body: AiIn, member: dict = Depends(student_only)):
    await own(rid, member)
    await cc.require_access(member["org_id"], "resume")
    jd = body.job_description.strip()
    if body.action == "tailor" and len(jd) < 30:
        raise HTTPException(status_code=422, detail="Paste the job description (at least a few lines) to tailor your resume")
    try:
        if body.action == "suggest":
            out = await cc.llm_json(
                "You review student resumes for campus placements in India. Give specific, practical advice based only on the resume text. "
                "Never tell the student to claim something untrue. Never promise selection. Return only JSON.",
                f"Resume:\n{resume_text(body.content)}\n\nReturn JSON: {{\"suggestions\": [{{\"area\": \"section name\", \"tip\": \"one specific improvement\"}}]}} with up to 8 items.",
                f"resume-suggest-{new_id()}")
            tips = [{"area": str(x.get("area", ""))[:60], "tip": str(x.get("tip", ""))[:400]} for x in out.get("suggestions") or [] if isinstance(x, dict)]
            return {"suggestions": tips[:8]}
        new = await rewrite(body.content, body.action, jd if body.action == "tailor" else "")
    except cc.AIError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    return {"content": new.model_dump()}


class AnalysisIn(BaseModel):
    job_description: Annotated[str, StringConstraints(min_length=30, max_length=8000, strip_whitespace=True)]
    content: Optional[Content] = None


def has_term(term: str, text: str) -> bool:
    return bool(re.search(r"(?<![a-z0-9])" + re.escape(term.lower()) + r"(?![a-z0-9])", text))


def build_report(c: Content, jd: str, out: dict) -> dict:
    text, low_jd = resume_text(c).lower(), jd.lower()

    def terms(key, cap):
        seen, items = set(), []
        for x in out.get(key) or []:
            x = str(x).strip()
            if x and x.lower() not in seen and has_term(x, low_jd):
                seen.add(x.lower())
                items.append(x)
        return items[:cap]

    skills, keywords = terms("skills", 25), terms("keywords", 15)
    keywords = [k for k in keywords if k.lower() not in {s.lower() for s in skills}]
    hit = lambda items: ([x for x in items if has_term(x, text)], [x for x in items if not has_term(x, text)])  # noqa: E731
    (ms, xs), (mk, xk) = hit(skills), hit(keywords)
    total = len(skills) + len(keywords)
    coverage = round((len(ms) + len(mk)) / total * 100) if total else 0
    p, bullets = c.personal, [b for key in ("projects", "internships", "experience") for e in getattr(c, key) for b in e.bullets]
    structure = [
        {"label": "Contact details", "ok": bool(p.email and p.phone), "tip": "Add both an email address and a phone number."},
        {"label": "Summary or objective", "ok": bool(c.summary or c.objective), "tip": "Add a short professional summary or career objective."},
        {"label": "Education", "ok": bool(c.education), "tip": "List your degree, college and CGPA."},
        {"label": "Skills section", "ok": len(c.technical_skills) >= 5, "tip": "List at least five technical skills you really have."},
        {"label": "Projects or experience with bullet points", "ok": bool(bullets), "tip": "Describe your projects or internships in bullet points."},
        {"label": "Professional links", "ok": bool(p.linkedin or p.github or p.portfolio), "tip": "Add your LinkedIn, GitHub or portfolio link."},
    ]
    words = len(text.split())
    avg = round(sum(len(b.split()) for b in bullets) / len(bullets), 1) if bullets else 0
    long = sum(1 for b in bullets if len(b.split()) > 30)
    checks = [(150 <= words <= 800, "Aim for 150 to 800 words in total." if words < 150 else "Shorten the resume to under 800 words."),
              (bool(bullets) and avg <= 24, "Keep bullet points under about 24 words."),
              (long == 0, f"{long} bullet point(s) are longer than 30 words. Split or shorten them."),
              (len(c.summary.split()) <= 80, "Keep the summary under 80 words.")]
    s_pct = round(sum(x["ok"] for x in structure) / len(structure) * 100)
    r_pct = round(sum(ok for ok, _ in checks) / len(checks) * 100)
    match = round(0.6 * coverage + 0.25 * s_pct + 0.15 * r_pct) if total else round(0.6 * s_pct + 0.4 * r_pct)
    return {"match_estimate": match, "coverage_pct": coverage, "matched_skills": ms, "missing_skills": xs, "matched_keywords": mk,
            "missing_keywords": xk, "structure": structure, "structure_pct": s_pct,
            "readability": {"pct": r_pct, "words": words, "avg_bullet_words": avg, "long_bullets": long, "notes": [tip for ok, tip in checks if not ok]},
            "suggestions": [str(x)[:400] for x in out.get("suggestions") or [] if str(x).strip()][:6],
            "disclaimer": "This is an estimate of how well your resume matches this job description. It does not guarantee shortlisting or selection."}


@router.post("/{rid}/analysis")
async def analyse(rid: str, body: AnalysisIn, member: dict = Depends(student_only)):
    r = await own(rid, member)
    await cc.require_access(member["org_id"], "resume")
    c = body.content or Content(**r["content"])
    try:
        out = await cc.llm_json(
            "You extract hiring requirements from job descriptions and give resume advice for students in India. Return only JSON.",
            f"""Job description:
<job>
{body.job_description}
</job>

Resume:
<resume>
{resume_text(c)}
</resume>

Return JSON: {{"skills": ["up to 25 specific skills, tools or technologies named in the job description, copied exactly as written"],
"keywords": ["up to 15 other important terms from the job description (responsibilities, domain terms, qualifications), copied exactly"],
"suggestions": ["up to 6 specific, actionable ways to improve this resume for this job"]}}
In suggestions never tell the student to claim a skill they do not have; say "if you have used X, add it". Never promise shortlisting or selection.""",
            f"resume-ats-{new_id()}")
    except cc.AIError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    doc = {"id": new_id(), "student_id": member["org_id"], "resume_id": rid, "job_description": body.job_description,
           "report": build_report(c, body.job_description, out), "created_at": now()}
    await db.resume_analysis.insert_one({**doc})
    return {k: doc[k] for k in ("id", "resume_id", "job_description", "report", "created_at")}


@router.get("/{rid}/analysis")
async def analyses(rid: str, member: dict = Depends(student_only)):
    await own(rid, member)
    rows = await db.resume_analysis.find({"resume_id": rid, "student_id": member["org_id"]}, NOPROJ).sort("created_at", -1).to_list(10)
    return [{k: r.get(k) for k in ("id", "resume_id", "job_description", "report", "created_at")} for r in rows]


@router.get("/{rid}/pdf")
async def download_pdf(rid: str, template: Optional[Template] = None, member: dict = Depends(student_only)):
    r = await own(rid, member)
    pdf = await run_in_threadpool(resume_pdf, r["content"], template or r["template"])
    name = re.sub(r"[^A-Za-z0-9 _-]", "", r["name"]).strip() or "resume"
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}.pdf"', "Cache-Control": "private, no-store"})


assert set(TEMPLATES) == set(Template.__args__)
