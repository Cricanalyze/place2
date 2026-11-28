import csv
import io
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, List, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, StringConstraints, model_validator

import career_core as cc
from core import db, NOPROJ, now, require_role, audit

router = APIRouter(prefix="/api/admin/career")
admin = require_role("super_admin")
Tool = Literal["resume", "interview"]


class ConfigIn(BaseModel):
    enabled: bool
    model: Literal["pay_per_use", "package", "subscription", "trial_paid"]
    price: float = Field(ge=0, le=1000000)
    tax_pct: float = Field(ge=0, le=50)
    free_uses: int = Field(ge=0, le=1000)
    package_name: Annotated[str, StringConstraints(min_length=1, max_length=60, strip_whitespace=True)]
    package_uses: int = Field(ge=0, le=10000)
    validity_days: int = Field(ge=0, le=3650)
    daily_limit: int = Field(ge=0, le=1000)
    allow_multiple: bool
    promo_active: bool
    promo_price: float = Field(ge=0, le=1000000)
    promo_label: Annotated[str, StringConstraints(max_length=60, strip_whitespace=True)] = ""
    promo_ends: Annotated[str, StringConstraints(pattern=r"^(\d{4}-\d{2}-\d{2})?$")] = ""
    max_duration_min: int = Field(ge=5, le=180)
    categories: List[Literal["hr", "technical", "behavioral", "aptitude", "programming", "company"]] = Field(min_length=1)

    @model_validator(mode="after")
    def check(self):
        self.price, self.promo_price = cc.money(self.price), cc.money(self.promo_price)
        if 0 < self.price < 1:
            raise ValueError("The price must be at least ₹1, or 0 to switch paid access off")
        if self.promo_active and not 0 < self.promo_price < self.price:
            raise ValueError("The promotional price must be above 0 and below the regular price")
        if self.model == "trial_paid" and self.free_uses < 1:
            raise ValueError("Free Trial + Paid Access needs at least 1 free use")
        if self.model in ("package", "trial_paid") and self.package_uses < 1:
            raise ValueError("A package must include at least 1 use")
        self.categories = list(dict.fromkeys(self.categories))
        return self


@router.get("/tools")
async def tools(member: dict = Depends(admin)):
    out = []
    for tool, meta in cc.TOOLS.items():
        cfg = await cc.get_config(tool)
        paid = [p["total"] async for p in db.tool_purchases.find({"tool": tool, "status": "paid"}, {"total": 1})]
        out.append({**cfg, **meta, "quote": cc.quote(cfg), "paid_purchases": len(paid), "revenue": cc.money(sum(paid))})
    return {"tools": out, "models": cc.PRICING_MODELS, "interview_types": cc.INTERVIEW_TYPES,
            "razorpay_enabled": cc.payments_ready()}


@router.put("/tools/{tool}")
async def update_tool(tool: Tool, body: ConfigIn, member: dict = Depends(admin)):
    before = await cc.get_config(tool)
    await cc.save_config(tool, body.model_dump(), member["email"])
    keys = ("enabled", "model", "price", "promo_active", "promo_price", "free_uses", "package_uses")
    await audit(member, "career_tool_updated", tool, {"before": {k: before[k] for k in keys}, "after": {k: getattr(body, k) for k in keys}})
    return await cc.get_config(tool)


def _range(start: str, end: str):
    try:
        e = date.fromisoformat(end) if end else datetime.now(timezone.utc).date()
        s = date.fromisoformat(start) if start else e - timedelta(days=29)
    except ValueError as err:
        raise HTTPException(status_code=422, detail="Dates must be in YYYY-MM-DD format") from err
    if s > e or (e - s).days > 730:
        raise HTTPException(status_code=422, detail="Choose a start date before the end date, up to two years apart")
    return s, e


async def _rows(s: date, e: date):
    lo, hi = s.isoformat(), (e + timedelta(days=1)).isoformat()
    paid = await db.tool_purchases.find({"status": "paid", "paid_at": {"$gte": lo, "$lt": hi}}, NOPROJ).sort("paid_at", -1).to_list(100000)
    other = await db.tool_purchases.find({"status": {"$ne": "paid"}, "created_at": {"$gte": lo, "$lt": hi}}, NOPROJ).sort("created_at", -1).to_list(100000)
    return paid, other


def _series(paid: list, s: date, e: date) -> dict:
    days = [s + timedelta(days=i) for i in range((e - s).days + 1)]
    week = lambda d: (d - timedelta(days=d.weekday())).isoformat()  # noqa: E731
    month = lambda d: d.isoformat()[:7]  # noqa: E731

    def bucket(key):
        rows = {k: {"period": k, **{t: 0.0 for t in cc.TOOLS}, "total": 0.0} for k in dict.fromkeys(key(d) for d in days)}
        for p in paid:
            r = rows[key(date.fromisoformat(p["paid_at"][:10]))]
            r[p["tool"]], r["total"] = cc.money(r[p["tool"]] + p["total"]), cc.money(r["total"] + p["total"])
        return list(rows.values())

    return {"daily": bucket(lambda d: d.isoformat()), "weekly": bucket(week), "monthly": bucket(month)}


@router.get("/analytics")
async def analytics(start: str = "", end: str = "", member: dict = Depends(admin)):
    s, e = _range(start, end)
    paid, other = await _rows(s, e)
    by_tool = {t: {"tool": t, "name": cc.TOOLS[t]["name"], "revenue": 0.0, "purchases": 0, "free_uses": 0, "paid_uses": 0} for t in cc.TOOLS}
    for p in paid:
        by_tool[p["tool"]]["revenue"] = cc.money(by_tool[p["tool"]]["revenue"] + p["total"])
        by_tool[p["tool"]]["purchases"] += 1
    lo, hi = s.isoformat(), (e + timedelta(days=1)).isoformat()
    async for u in db.student_tool_usage.find({"created_at": {"$gte": lo, "$lt": hi}}, {"tool": 1, "kind": 1}):
        by_tool[u["tool"]][f"{u['kind']}_uses"] += 1
    ts = now()
    live = {"status": "active", "$and": [{"$or": [{"expires_at": None}, {"expires_at": {"$gt": ts}}]},
                                         {"$or": [{"uses_total": None}, {"$expr": {"$lt": ["$uses_used", "$uses_total"]}}]}]}
    payers = set(await db.tool_purchases.distinct("student_id", {"status": "paid"}))
    trial = set(await db.student_tool_usage.distinct("student_id", {"kind": "free"}))
    top = max(by_tool.values(), key=lambda x: x["purchases"])
    recent = sorted(paid + other, key=lambda p: p.get("paid_at") or p["created_at"], reverse=True)[:50]
    keys = ("id", "receipt_no", "student_name", "student_email", "tool_name", "package_name", "total", "status", "created_at", "paid_at",
            "razorpay_order_id", "razorpay_payment_id")
    return {"start": s.isoformat(), "end": e.isoformat(), "total_revenue": cc.money(sum(p["total"] for p in paid)),
            "successful": len(paid), "failed": sum(1 for p in other if p["status"] == "failed"),
            "pending": sum(1 for p in other if p["status"] == "created"),
            "active_paid_users": len(await db.student_entitlements.distinct("student_id", live)),
            "free_trial_users": len(trial - payers), "most_purchased": top["name"] if top["purchases"] else None,
            "by_tool": list(by_tool.values()), "series": _series(paid, s, e), "recent": [{k: p.get(k) for k in keys} for p in recent]}


def _cell(v) -> str:
    v = "" if v is None else str(v)
    return "'" + v if v[:1] in ("=", "+", "-", "@") else v


@router.get("/analytics/export")
async def export(start: str = "", end: str = "", member: dict = Depends(admin)):
    s, e = _range(start, end)
    paid, other = await _rows(s, e)
    cols = ["receipt_no", "id", "student_name", "student_email", "tool_name", "package_name", "pricing_model", "price", "tax", "total",
            "currency", "status", "razorpay_order_id", "razorpay_payment_id", "created_at", "paid_at", "access_expires_at"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(cols)
    for p in paid + other:
        w.writerow([_cell(p.get(c)) for c in cols])
    await audit(member, "career_revenue_exported", "", {"start": s.isoformat(), "end": e.isoformat()})
    return Response(content=buf.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="career-tools-{s}-to-{e}.csv"'})
