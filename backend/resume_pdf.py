from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

MAIN = ["summary", "objective", "skills", "experience", "internships", "projects", "education", "certifications", "achievements", "languages"]
TEMPLATES = {
    "modern": {"font": "Helvetica", "accent": "#0f1f4b", "rule": "#7c3aed", "center": False, "upper": True, "order": MAIN},
    "minimal_ats": {"font": "Helvetica", "accent": "#000000", "rule": "#000000", "center": True, "upper": True, "order": MAIN},
    "fresher": {"font": "Times-Roman", "accent": "#1e3a8a", "rule": "#1e3a8a", "center": True, "upper": False,
                "order": ["objective", "summary", "education", "skills", "projects", "internships", "experience", "certifications", "achievements", "languages"]},
    "technical": {"font": "Helvetica", "accent": "#0f766e", "rule": "#0f766e", "center": False, "upper": True,
                  "order": ["summary", "objective", "skills", "projects", "experience", "internships", "education", "certifications", "achievements", "languages"]},
}
BOLD = {"Helvetica": "Helvetica-Bold", "Times-Roman": "Times-Bold"}
TITLES = {"summary": "Professional Summary", "objective": "Career Objective", "skills": "Skills", "experience": "Work Experience",
          "internships": "Internships", "projects": "Projects", "education": "Education", "certifications": "Certifications",
          "achievements": "Achievements", "languages": "Languages"}
WIDTH = A4[0] - 32 * mm


def esc(v) -> str:
    return escape(str(v or ""))


def span(a, b) -> str:
    return " - ".join(x for x in (a, b) if x)


def resume_pdf(c: dict, template: str) -> bytes:
    t = TEMPLATES.get(template, TEMPLATES["modern"])
    font, bold, accent = t["font"], BOLD[t["font"]], colors.HexColor(t["accent"])
    align = TA_CENTER if t["center"] else TA_LEFT
    st = {"name": ParagraphStyle("name", fontName=bold, fontSize=20, leading=24, alignment=align, textColor=accent),
          "contact": ParagraphStyle("contact", fontName=font, fontSize=9, leading=12, alignment=align, textColor=colors.HexColor("#334155")),
          "head": ParagraphStyle("head", fontName=bold, fontSize=10.5, leading=13, textColor=accent, spaceBefore=9, spaceAfter=1),
          "body": ParagraphStyle("body", fontName=font, fontSize=9.5, leading=13),
          "item": ParagraphStyle("item", fontName=bold, fontSize=9.8, leading=13, spaceBefore=3),
          "meta": ParagraphStyle("meta", fontName=font, fontSize=9, leading=13, alignment=TA_RIGHT, textColor=colors.HexColor("#475569")),
          "bullet": ParagraphStyle("bullet", fontName=font, fontSize=9.5, leading=13, leftIndent=11, firstLineIndent=-9)}
    plain = lambda s: f'<font name="{font}">{esc(s)}</font>'  # noqa: E731
    p, flow = c.get("personal") or {}, []
    flow.append(Paragraph(esc(p.get("name") or "Your name"), st["name"]))
    contact = "  |  ".join(esc(p[k]) for k in ("email", "phone", "location", "linkedin", "github", "portfolio") if p.get(k))
    if contact:
        flow.append(Paragraph(contact, st["contact"]))

    def head(key):
        title = TITLES[key]
        flow.append(Paragraph(esc(title.upper() if t["upper"] else title), st["head"]))
        flow.append(HRFlowable(width="100%", thickness=0.7, color=colors.HexColor(t["rule"]), spaceAfter=4))

    def row(left, right=""):
        if not right:
            flow.append(Paragraph(left, st["item"]))
            return
        tbl = Table([[Paragraph(left, st["item"]), Paragraph(esc(right), st["meta"])]], colWidths=[WIDTH * 0.74, WIDTH * 0.26])
        tbl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                                 ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
        flow.append(tbl)

    def text(key):
        if c.get(key):
            head(key)
            flow.append(Paragraph(esc(c[key]), st["body"]))

    def skills():
        tech, soft = c.get("technical_skills") or [], c.get("soft_skills") or []
        if tech or soft:
            head("skills")
            for label, items in (("Technical", tech), ("Soft skills", soft)):
                if items:
                    flow.append(Paragraph(f'<font name="{bold}">{label}:</font> {esc(", ".join(items))}', st["body"]))

    def entries(key):
        items = c.get(key) or []
        if not items:
            return
        head(key)
        for e in items:
            if key == "projects":
                left = esc(e.get("title")) + (plain(f"  |  {e['tech']}") if e.get("tech") else "")
                row(left, e.get("link") or "")
            else:
                row(esc(", ".join(x for x in (e.get("role"), e.get("company")) if x)), span(e.get("start"), e.get("end")))
            bullets = [b for b in e.get("bullets") or [] if b]
            for b in bullets:
                flow.append(Paragraph("&bull; " + esc(b), st["bullet"]))
            if not bullets and e.get("description"):
                flow.append(Paragraph(esc(e["description"]), st["body"]))

    def education():
        items = c.get("education") or []
        if not items:
            return
        head("education")
        for e in items:
            row(esc(", ".join(x for x in (e.get("degree"), e.get("department")) if x)), span(e.get("start"), e.get("end")))
            line = "  |  ".join(x for x in (e.get("institution"), f"CGPA / %: {e['cgpa']}" if e.get("cgpa") else "") if x)
            if line:
                flow.append(Paragraph(esc(line), st["body"]))

    def certifications():
        items = c.get("certifications") or []
        if items:
            head("certifications")
            for e in items:
                flow.append(Paragraph("&bull; " + esc(", ".join(x for x in (e.get("name"), e.get("issuer"), e.get("year")) if x)), st["bullet"]))

    def simple(key, joined=False):
        items = [x for x in c.get(key) or [] if x]
        if not items:
            return
        head(key)
        if joined:
            flow.append(Paragraph(esc(", ".join(items)), st["body"]))
        else:
            flow.extend(Paragraph("&bull; " + esc(x), st["bullet"]) for x in items)

    render = {"summary": lambda: text("summary"), "objective": lambda: text("objective"), "skills": skills, "education": education,
              "experience": lambda: entries("experience"), "internships": lambda: entries("internships"), "projects": lambda: entries("projects"),
              "certifications": certifications, "achievements": lambda: simple("achievements"), "languages": lambda: simple("languages", True)}
    for key in t["order"]:
        render[key]()
    buf = BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm, bottomMargin=14 * mm,
                      title=f"{p.get('name') or 'Resume'} - Resume", author=p.get("name") or "").build(flow)
    return buf.getvalue()


def receipt_pdf(p: dict) -> bytes:
    body = ParagraphStyle("b", fontName="Helvetica", fontSize=10, leading=14)
    uses = "Unlimited" if p["uses"] is None else str(p["uses"])
    rows = [("Receipt no.", p["receipt_no"]), ("Paid on", (p.get("paid_at") or "")[:19].replace("T", " ") + " UTC"),
            ("Student", p["student_name"]), ("Email", p["student_email"]), ("Feature", p["tool_name"]),
            ("Package", f"{p['package_name']} ({uses} use(s))"),
            ("Access valid until", (p.get("access_expires_at") or "")[:10] or "No expiry"),
            ("Price", f"INR {p['price']:.2f}"), (f"Tax ({p['tax_pct']}%)", f"INR {p['tax']:.2f}"), ("Total paid", f"INR {p['total']:.2f}"),
            ("Razorpay order ID", p["razorpay_order_id"]), ("Razorpay payment ID", p.get("razorpay_payment_id") or ""),
            ("Payment status", "Paid (verified)")]
    tbl = Table([[Paragraph(f"<b>{esc(k)}</b>", body), Paragraph(esc(v), body)] for k, v in rows], colWidths=[55 * mm, 110 * mm])
    tbl.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#e2e8f0")), ("TOPPADDING", (0, 0), (-1, -1), 5),
                             ("BOTTOMPADDING", (0, 0), (-1, -1), 5), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    flow = [Paragraph("PlaceMate", ParagraphStyle("t", fontName="Helvetica-Bold", fontSize=20, leading=24, textColor=colors.HexColor("#0f1f4b"))),
            Paragraph("Payment receipt", ParagraphStyle("s", fontName="Helvetica", fontSize=12, leading=18, textColor=colors.HexColor("#475569"))),
            Spacer(1, 8 * mm), tbl, Spacer(1, 8 * mm),
            Paragraph("This receipt confirms a payment verified by PlaceMate through Razorpay.", body)]
    buf = BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
                      title=f"Receipt {p['receipt_no']}").build(flow)
    return buf.getvalue()
