import hashlib
import json
import os
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

import career_core as cc
from core import db, NOPROJ, now, new_id, require_role, audit
from resume_pdf import receipt_pdf

router = APIRouter(prefix="/api")
student_only = require_role("student")
PUBLIC = ("id", "tool", "tool_name", "pricing_model", "package_name", "uses", "validity_days", "price", "list_price", "promo_label",
          "tax_pct", "tax", "total", "currency", "status", "razorpay_order_id", "razorpay_payment_id", "receipt_no", "created_at",
          "paid_at", "access_expires_at", "failure_reason")


def public(p: dict) -> dict:
    return {k: p.get(k) for k in PUBLIC}


@router.get("/student/career/tools")
async def tools(member: dict = Depends(student_only)):
    out = []
    for tool, meta in cc.TOOLS.items():
        cfg = await cc.get_config(tool)
        out.append({"tool": tool, **meta, "enabled": cfg["enabled"], "allow_multiple": cfg["allow_multiple"], "updated_at": cfg["updated_at"],
                    "quote": cc.quote(cfg), "access": await cc.access(member["org_id"], tool, cfg)})
    return {"tools": out, "razorpay_enabled": cc.payments_ready()}


class PurchaseIn(BaseModel):
    tool: Literal["resume", "interview"]


@router.post("/student/career/purchases")
async def create_purchase(body: PurchaseIn, member: dict = Depends(student_only)):
    s, cfg = member["org"], await cc.get_config(body.tool)
    if not cfg["enabled"]:
        raise HTTPException(status_code=403, detail="This tool is not available right now")
    q = cc.quote(cfg)
    if not q["purchasable"]:
        raise HTTPException(status_code=400, detail="Paid access for this tool has not been priced yet")
    if not cfg["allow_multiple"] and await db.student_entitlements.find_one(cc.live_entitlements(s["id"], body.tool)):
        raise HTTPException(status_code=409, detail="You already have an active package for this tool. Use it up before buying another.")
    if not cc.payments_ready():
        raise HTTPException(status_code=503, detail="Payment integration required: Razorpay keys are not configured")
    pid, amount = new_id(), int(round(q["total"] * 100))
    order = await cc.create_order(amount, f"ct_{pid}", {"purchase_id": pid, "tool": body.tool})
    await db.tool_purchases.insert_one({
        "id": pid, "student_id": s["id"], "user_id": member["user_id"], "student_name": s["name"], "student_email": s["email"],
        "tool": body.tool, "tool_name": cc.TOOLS[body.tool]["name"], "pricing_model": q["model"], "package_name": q["package_name"],
        "uses": q["uses"], "validity_days": q["validity_days"], "price": q["base"], "list_price": q["price"], "promo_label": q["promo_label"],
        "tax_pct": q["tax_pct"], "tax": q["tax"], "total": q["total"], "amount_paise": amount, "currency": "INR",
        "razorpay_order_id": order["id"], "razorpay_payment_id": None, "status": "created",
        "receipt_no": f"PM-{datetime.now(timezone.utc):%Y%m%d}-{pid[:8].upper()}", "created_at": now()})
    await audit(member, "career_purchase_started", pid, {"tool": body.tool, "total": q["total"]})
    return {"purchase_id": pid, "order_id": order["id"], "amount": amount, "currency": "INR", "key_id": cc.rzp_keys()[0], "quote": q}


class VerifyIn(BaseModel):
    razorpay_order_id: str = Field(max_length=80)
    razorpay_payment_id: str = Field(max_length=80)
    razorpay_signature: str = Field(max_length=200)


@router.post("/student/career/purchases/verify")
async def verify_purchase(body: VerifyIn, member: dict = Depends(student_only)):
    p = await db.tool_purchases.find_one({"razorpay_order_id": body.razorpay_order_id, "student_id": member["org_id"]}, NOPROJ)
    if not p:
        raise HTTPException(status_code=404, detail="Order not found")
    if not cc.signature_ok(cc.rzp_keys()[1], f"{body.razorpay_order_id}|{body.razorpay_payment_id}", body.razorpay_signature):
        await cc.mark_failed(p, body.razorpay_payment_id, "verify", "Signature verification failed")
        raise HTTPException(status_code=400, detail="Payment verification failed. Access was not unlocked.")
    done = await cc.fulfil(p["id"], body.razorpay_payment_id, "verify")
    await audit(member, "career_purchase_paid", p["id"], {"tool": p["tool"], "total": p["total"]})
    return public(done)


class FailIn(BaseModel):
    reason: str = Field(default="", max_length=300)
    payment_id: Optional[str] = Field(default=None, max_length=80)


@router.post("/student/career/purchases/{pid}/failed")
async def purchase_failed(pid: str, body: FailIn, member: dict = Depends(student_only)):
    p = await db.tool_purchases.find_one({"id": pid, "student_id": member["org_id"]}, NOPROJ)
    if not p:
        raise HTTPException(status_code=404, detail="Purchase not found")
    await cc.mark_failed(p, body.payment_id, "checkout", body.reason or "Payment failed")
    return {"ok": True}


@router.get("/student/career/purchases")
async def purchases(member: dict = Depends(student_only)):
    sid = member["org_id"]
    rows = await db.tool_purchases.find({"student_id": sid}, NOPROJ).sort("created_at", -1).to_list(500)
    ents = await db.student_entitlements.find({"student_id": sid}, NOPROJ).sort("created_at", -1).to_list(500)
    ts = now()
    for e in ents:
        spent = e["uses_total"] is not None and e["uses_used"] >= e["uses_total"]
        e["state"] = "expired" if e.get("expires_at") and e["expires_at"] <= ts else "used_up" if spent else "active"
        e["tool_name"] = cc.TOOLS[e["tool"]]["name"]
    keys = ("id", "tool", "tool_name", "purchase_id", "package_name", "uses_total", "uses_used", "expires_at", "state", "created_at")
    return {"purchases": [public(p) for p in rows], "entitlements": [{k: e.get(k) for k in keys} for e in ents]}


@router.get("/student/career/purchases/{pid}/receipt")
async def receipt(pid: str, member: dict = Depends(student_only)):
    p = await db.tool_purchases.find_one({"id": pid, "student_id": member["org_id"], "status": "paid"}, NOPROJ)
    if not p:
        raise HTTPException(status_code=404, detail="Receipt not found")
    pdf = await run_in_threadpool(receipt_pdf, p)
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{p["receipt_no"]}.pdf"', "Cache-Control": "private, no-store"})


@router.post("/webhooks/razorpay")
async def razorpay_webhook(request: Request):
    secret, raw = os.environ.get("RAZORPAY_WEBHOOK_SECRET", ""), await request.body()
    if not secret:
        raise HTTPException(status_code=503, detail="Webhook secret is not configured")
    if not cc.signature_ok(secret, raw, request.headers.get("x-razorpay-signature")):
        raise HTTPException(status_code=400, detail="Invalid webhook signature")
    event = json.loads(raw)
    event_id = request.headers.get("x-razorpay-event-id") or hashlib.sha256(raw).hexdigest()
    try:
        await db.payment_webhook_events.insert_one({"event_id": event_id, "type": event.get("event"), "payload": event,
                                                    "received_at": now(), "result": "received"})
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True}
    entity = ((event.get("payload") or {}).get("payment") or {}).get("entity") or {}
    p = await db.tool_purchases.find_one({"razorpay_order_id": entity["order_id"]}, NOPROJ) if entity.get("order_id") else None
    result = "ignored"
    if p and event.get("event") in ("payment.captured", "order.paid"):
        if entity.get("status") == "captured" and int(entity.get("amount") or 0) == p["amount_paise"]:
            await cc.fulfil(p["id"], entity["id"], "webhook")
            result = "fulfilled"
        else:
            result = "amount_mismatch"
    elif p and event.get("event") == "payment.failed":
        await cc.mark_failed(p, entity.get("id"), "webhook", entity.get("error_description") or "Payment failed")
        result = "failed"
    await db.payment_webhook_events.update_one({"event_id": event_id}, {"$set": {"result": result}})
    return {"ok": True}
