import asyncio
import hashlib
import hmac
import json
import os
import re
from datetime import datetime, timedelta, timezone

import razorpay
from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage
from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

from core import db, NOPROJ, now, new_id, notify, logger

TOOLS = {
    "resume": {"name": "AI Resume Builder", "unit": "resume generation", "units": "resume generations",
               "description": "Turn your details into a professional, ATS-friendly resume with four templates, AI wording help and PDF download."},
    "interview": {"name": "AI Mock Interview", "unit": "mock interview", "units": "mock interviews",
                  "description": "Practise with an AI interviewer that asks one question at a time and gives you a detailed feedback report."},
}
PRICING_MODELS = {"pay_per_use": "Pay Per Use", "package": "Package Based", "subscription": "Monthly Subscription",
                  "trial_paid": "Free Trial + Paid Access"}
INTERVIEW_TYPES = {"hr": "HR Interview", "technical": "Technical Interview", "behavioral": "Behavioral Interview",
                   "aptitude": "Aptitude Interview", "programming": "Programming Interview", "company": "Company-specific Interview"}
DEFAULT = {"enabled": True, "daily_limit": 0, "allow_multiple": True, "max_duration_min": 45, "categories": list(INTERVIEW_TYPES),
           "model": "trial_paid", "price": 0, "tax_pct": 0, "free_uses": 1, "promo_active": False, "promo_price": 0,
           "promo_label": "", "promo_ends": "", "package_name": "Starter pack", "package_uses": 5, "validity_days": 0}
PARTS = (("career_tool_settings", ("enabled", "daily_limit", "allow_multiple", "max_duration_min", "categories")),
         ("career_tool_pricing", ("model", "price", "tax_pct", "free_uses", "promo_active", "promo_price", "promo_label", "promo_ends")),
         ("career_tool_packages", ("package_name", "package_uses", "validity_days")))
MODEL = ("anthropic", "claude-haiku-5-5")


class AIError(Exception):
    pass


def money(x) -> float:
    return round(float(x) + 1e-9, 2)


async def ensure_career_defaults():
    for tool in TOOLS:
        for coll, keys in PARTS:
            doc = {"tool": tool, **{k: DEFAULT[k] for k in keys}, "updated_at": now(), "updated_by": "system"}
            await db[coll].update_one({"tool": tool}, {"$setOnInsert": doc}, upsert=True)


async def get_config(tool: str) -> dict:
    if tool not in TOOLS:
        raise HTTPException(status_code=404, detail="Unknown career tool")
    cfg, stamps = {"tool": tool, **DEFAULT}, []
    for coll, keys in PARTS:
        doc = await db[coll].find_one({"tool": tool}, NOPROJ) or {}
        cfg.update({k: doc[k] for k in keys if k in doc})
        stamps.append(doc.get("updated_at") or "")
    cfg["updated_at"] = max(stamps)
    return cfg


async def save_config(tool: str, values: dict, by: str):
    ts = now()
    for coll, keys in PARTS:
        await db[coll].update_one({"tool": tool}, {"$set": {**{k: values[k] for k in keys}, "updated_at": ts, "updated_by": by}}, upsert=True)


def quote(cfg: dict) -> dict:
    today = datetime.now(timezone.utc).date().isoformat()
    promo = bool(cfg["promo_active"] and 0 < cfg["promo_price"] < cfg["price"] and (not cfg["promo_ends"] or cfg["promo_ends"] >= today))
    base = money(cfg["promo_price"] if promo else cfg["price"])
    tax = money(base * cfg["tax_pct"] / 100)
    if cfg["model"] == "pay_per_use":
        name, uses, days = f"Single {TOOLS[cfg['tool']]['unit']}", 1, 0
    elif cfg["model"] == "subscription":
        name, uses, days = "Monthly plan", (int(cfg["package_uses"]) or None), 30
    else:
        name, uses, days = cfg["package_name"], max(int(cfg["package_uses"]), 1), int(cfg["validity_days"])
    return {"model": cfg["model"], "model_label": PRICING_MODELS[cfg["model"]], "price": money(cfg["price"]), "promo": promo,
            "promo_label": cfg["promo_label"] if promo else "", "base": base, "tax_pct": cfg["tax_pct"], "tax": tax,
            "total": money(base + tax), "currency": "INR", "package_name": name, "uses": uses, "validity_days": days,
            "purchasable": base > 0}


def live_entitlements(sid: str, tool: str) -> dict:
    return {"student_id": sid, "tool": tool, "status": "active",
            "$and": [{"$or": [{"expires_at": None}, {"expires_at": {"$gt": now()}}]},
                     {"$or": [{"uses_total": None}, {"$expr": {"$lt": ["$uses_used", "$uses_total"]}}]}]}


async def access(sid: str, tool: str, cfg: dict) -> dict:
    free_used = await db.student_tool_usage.count_documents({"student_id": sid, "tool": tool, "kind": "free"})
    ents = await db.student_entitlements.find(live_entitlements(sid, tool), NOPROJ).sort("created_at", 1).to_list(100)
    unlimited = any(e["uses_total"] is None for e in ents)
    free_left = max(int(cfg["free_uses"]) - free_used, 0)
    today = await db.student_tool_usage.count_documents({"student_id": sid, "tool": tool, "created_at": {"$gte": now()[:10]}})
    reason = None
    if not cfg["enabled"]:
        reason = "This tool is not available right now"
    elif cfg["daily_limit"] and today >= cfg["daily_limit"]:
        reason = f"You have reached today's limit of {cfg['daily_limit']}. Try again tomorrow."
    elif free_left <= 0 and not ents:
        reason = "purchase_required"
    expiries = sorted(e["expires_at"] for e in ents if e.get("expires_at"))
    return {"enabled": cfg["enabled"], "free_total": int(cfg["free_uses"]), "free_left": free_left, "has_plan": bool(ents),
            "unlimited": unlimited, "paid_left": None if unlimited else sum(e["uses_total"] - e["uses_used"] for e in ents),
            "expires_at": expiries[0] if expiries else None, "used_today": today, "daily_limit": cfg["daily_limit"],
            "can_use": reason is None, "reason": reason}


def _paywall(tool: str) -> HTTPException:
    return HTTPException(status_code=402, detail=f"You have no {TOOLS[tool]['units']} left. Purchase access to continue.")


async def require_access(sid: str, tool: str):
    a = await access(sid, tool, await get_config(tool))
    if not a["enabled"]:
        raise HTTPException(status_code=403, detail=a["reason"])
    if a["free_left"] <= 0 and not a["has_plan"]:
        raise _paywall(tool)


async def consume(sid: str, tool: str) -> dict:
    cfg = await get_config(tool)
    a = await access(sid, tool, cfg)
    if not a["enabled"]:
        raise HTTPException(status_code=403, detail=a["reason"])
    if a["reason"] and a["reason"] != "purchase_required":
        raise HTTPException(status_code=429, detail=a["reason"])
    base = {"id": new_id(), "student_id": sid, "tool": tool, "ref": "", "created_at": now()}
    for _ in range(4):
        used = await db.student_tool_usage.find({"student_id": sid, "tool": tool, "kind": "free"}, {"free_seq": 1}).to_list(10000)
        if len(used) >= int(cfg["free_uses"]):
            break
        doc = {**base, "kind": "free", "entitlement_id": None, "free_seq": max((u["free_seq"] for u in used), default=-1) + 1}
        try:
            await db.student_tool_usage.insert_one({**doc})
            return doc
        except DuplicateKeyError:
            continue
    ent = await db.student_entitlements.find_one_and_update(live_entitlements(sid, tool), {"$inc": {"uses_used": 1}, "$set": {"last_used_at": now()}},
                                                            sort=[("created_at", 1)], projection=NOPROJ)
    if not ent:
        raise _paywall(tool)
    doc = {**base, "kind": "paid", "entitlement_id": ent["id"]}
    await db.student_tool_usage.insert_one({**doc})
    return doc


async def refund(usage: dict):
    await db.student_tool_usage.delete_one({"id": usage["id"]})
    if usage.get("entitlement_id"):
        await db.student_entitlements.update_one({"id": usage["entitlement_id"]}, {"$inc": {"uses_used": -1}})


def rzp_keys():
    return os.environ.get("RAZORPAY_KEY_ID", ""), os.environ.get("RAZORPAY_KEY_SECRET", "")


def payments_ready() -> bool:
    return all(rzp_keys())


async def create_order(amount_paise: int, receipt: str, notes: dict) -> dict:
    kid, ksec = rzp_keys()
    rz = razorpay.Client(auth=(kid, ksec))
    return await run_in_threadpool(rz.order.create, {"amount": amount_paise, "currency": "INR", "receipt": receipt,
                                                     "payment_capture": 1, "notes": notes})


def signature_ok(secret: str, message, signature) -> bool:
    if not secret or not signature:
        return False
    raw = message if isinstance(message, bytes) else str(message).encode()
    return hmac.compare_digest(hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest(), str(signature))


async def record_txn(p: dict, payment_id, status: str, source: str, reason: str = ""):
    doc = {"id": new_id(), "purchase_id": p["id"], "student_id": p["student_id"], "tool": p["tool"], "order_id": p["razorpay_order_id"],
           "payment_id": payment_id, "amount": p["total"], "currency": p["currency"], "status": status, "source": source,
           "reason": reason[:300], "created_at": now()}
    try:
        if payment_id:
            await db.payment_transactions.update_one({"payment_id": payment_id}, {"$setOnInsert": doc}, upsert=True)
        else:
            await db.payment_transactions.insert_one(doc)
    except DuplicateKeyError:
        pass


async def fulfil(purchase_id: str, payment_id: str, source: str) -> dict:
    """Marks a purchase paid and grants its entitlement exactly once."""
    ts = now()
    p = await db.tool_purchases.find_one_and_update(
        {"id": purchase_id, "status": {"$ne": "paid"}},
        {"$set": {"status": "paid", "razorpay_payment_id": payment_id, "paid_at": ts, "verified_by": source}},
        projection=NOPROJ, return_document=ReturnDocument.AFTER)
    if p is None:
        return await db.tool_purchases.find_one({"id": purchase_id}, NOPROJ)
    expires = (datetime.now(timezone.utc) + timedelta(days=p["validity_days"])).isoformat() if p["validity_days"] else None
    try:
        await db.student_entitlements.insert_one({"id": new_id(), "student_id": p["student_id"], "tool": p["tool"], "purchase_id": p["id"],
                                                  "package_name": p["package_name"], "uses_total": p["uses"], "uses_used": 0,
                                                  "expires_at": expires, "status": "active", "created_at": ts})
    except DuplicateKeyError:
        pass
    await db.tool_purchases.update_one({"id": p["id"]}, {"$set": {"access_expires_at": expires}})
    await record_txn(p, payment_id, "captured", source)
    await notify([p["user_id"]], "Payment received", f"{p['tool_name']}: {p['package_name']} is now active", "/student/career")
    return {**p, "access_expires_at": expires}


async def mark_failed(p: dict, payment_id, source: str, reason: str = ""):
    r = await db.tool_purchases.update_one({"id": p["id"], "status": {"$in": ["created", "failed"]}},
                                           {"$set": {"status": "failed", "failed_at": now(), "failure_reason": reason[:300]}})
    if r.matched_count:
        await record_txn(p, payment_id, "failed", source, reason)


async def llm_json(system: str, prompt: str, session: str) -> dict:
    async def run():
        chat = LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=session, system_message=system).with_model(*MODEL)
        parts = []
        async for ev in chat.stream_message(UserMessage(text=prompt)):
            if isinstance(ev, TextDelta):
                parts.append(ev.content)
            elif isinstance(ev, StreamDone):
                break
        return "".join(parts)

    last = None
    for _ in range(2):
        try:
            text = await asyncio.wait_for(run(), 90)
            return json.loads(re.search(r"\{.*\}", text, re.S).group(0))
        except Exception as e:  # noqa: BLE001 - any provider or parsing failure is reported the same way
            last = e
    logger.error(f"LLM call failed ({session}): {last}")
    raise AIError("The AI service did not respond. Please try again.")
