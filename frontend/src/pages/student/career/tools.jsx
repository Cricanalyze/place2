import { useState } from "react";
import { Link } from "react-router-dom";
import { Crown, CheckCircle2, AlertTriangle, XCircle, ScrollText, MessagesSquare, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, inr, fmtDate } from "@/lib/api";
import { useMe } from "@/context/MeContext";
import { loadRazorpay } from "@/pages/Shared";

export const TOOL_UI = {
  resume: { icon: ScrollText, to: "/student/career/resume" },
  interview: { icon: MessagesSquare, to: "/student/career/interview" },
};
export const useTools = () => useFetch("/student/career/tools");
export const plural = (n, t) => `${n} ${n === 1 ? t.unit : t.units}`;
export const includes = (q, t) => `${q.uses == null ? `Unlimited ${t.units}` : plural(q.uses, t)}${q.validity_days ? ` · valid ${q.validity_days} days` : ""}`;

export function accessText(t) {
  const a = t.access;
  if (!t.enabled) return "Not available right now";
  if (a.reason && a.reason !== "purchase_required") return a.reason;
  const parts = [];
  if (a.free_left > 0) parts.push(`${a.free_left} free ${a.free_left === 1 ? t.unit : t.units} left`);
  if (a.unlimited) parts.push("Unlimited on your plan");
  else if (a.paid_left > 0) parts.push(`${a.paid_left} paid ${a.paid_left === 1 ? t.unit : t.units} left`);
  if (a.expires_at) parts.push(`valid until ${fmtDate(a.expires_at)}`);
  return parts.join(" · ") || `No ${t.units} left`;
}

export const UsageCounter = ({ t }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${t.access.can_use ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`} data-testid={`usage-counter-${t.tool}`}>
    {t.access.can_use ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />} {accessText(t)}
  </span>
);

export const Price = ({ t }) => {
  const q = t.quote;
  if (!q.purchasable) return <p className="text-sm text-slate-600">{t.access.free_total > 0 ? `Free to try: ${plural(t.access.free_total, t)}` : "Price not set yet"}</p>;
  return (
    <p className="text-sm text-slate-600">
      <span className="text-2xl font-semibold tabular-nums text-[#0f1f4b]">{inr(q.base)}</span>
      {q.promo && <span className="ml-2 text-slate-400 line-through">{inr(q.price)}</span>}
      {q.promo && q.promo_label && <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700">{q.promo_label}</span>}
      <span className="block text-xs text-muted-foreground">{q.model_label} · {q.package_name} · {includes(q, t)}</span>
    </p>
  );
};

const Row = ({ k, v, bold, testid }) => (
  <div className={`flex items-center justify-between gap-4 py-2 text-sm ${bold ? "border-t font-semibold text-[#0f1f4b]" : "text-slate-700"}`}>
    <span>{k}</span><span className="tabular-nums" data-testid={testid}>{v}</span>
  </div>
);

export function PurchaseDialog({ tool: t, razorpay, open, onOpenChange, onPaid }) {
  const api = useApi();
  const { me } = useMe();
  const [state, setState] = useState("idle");
  const [note, setNote] = useState("");
  const [hidden, setHidden] = useState(false);
  if (!t) return null;
  const q = t.quote;
  const close = (o) => {
    if (!o) { setState("idle"); setNote(""); }
    onOpenChange(o);
  };
  const pay = async () => {
    setState("opening");
    setNote("");
    try {
      const { data: order } = await api.post("/student/career/purchases", { tool: t.tool });
      if (!(await loadRazorpay())) throw new Error("Could not load Razorpay checkout");
      let failure = null;
      const rz = new window.Razorpay({
        key: order.key_id, amount: order.amount, currency: "INR", order_id: order.order_id, name: "PlaceMate",
        description: `${t.name} · ${order.quote.package_name}`, prefill: { email: me.user.email, name: me.user.name }, theme: { color: "#0f1f4b" },
        handler: async (res) => {
          setHidden(false);
          setState("verifying");
          try {
            await api.post("/student/career/purchases/verify", res);
            setState("paid");
            onPaid();
          } catch (e) {
            setState("failed");
            setNote(errMsg(e));
          }
        },
        modal: { ondismiss: () => { setHidden(false); setState(failure ? "failed" : "idle"); setNote(failure || ""); } },
      });
      rz.on("payment.failed", (r) => {
        failure = r.error?.description || "The payment failed";
        api.post(`/student/career/purchases/${order.purchase_id}/failed`, { reason: failure, payment_id: r.error?.metadata?.payment_id }).catch(() => {});
      });
      setState("paying");
      setHidden(true);
      rz.open();
    } catch (e) {
      setState("failed");
      setNote(errMsg(e));
    }
  };
  const busy = ["opening", "paying", "verifying"].includes(state);
  return (
    <Dialog open={open && !hidden} onOpenChange={close}>
      <DialogContent data-testid="purchase-dialog">
        <DialogHeader><DialogTitle>Checkout</DialogTitle><DialogDescription>Review your purchase before paying.</DialogDescription></DialogHeader>
        {state === "paid" ? (
          <p className="flex items-center gap-2 rounded-lg bg-emerald-50 p-4 text-sm font-medium text-emerald-800" data-testid="purchase-status-paid"><CheckCircle2 className="h-5 w-5" /> Payment verified. {t.name} is unlocked.</p>
        ) : (
          <div>
            <Row k="Feature" v={t.name} testid="purchase-feature" />
            <Row k="Package" v={q.package_name} />
            <Row k="Includes" v={includes(q, t)} />
            <Row k="Price" v={q.promo ? `${inr(q.base)} (was ${inr(q.price)})` : inr(q.base)} testid="purchase-price" />
            <Row k={`Tax (${q.tax_pct}%)`} v={inr(q.tax)} testid="purchase-tax" />
            <Row k="Total" v={inr(q.total)} bold testid="purchase-total" />
            {!razorpay && <p className="mt-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800" data-testid="purchase-integration-required"><AlertTriangle className="h-4 w-4 shrink-0" /> Payment integration required. Razorpay keys are not configured yet, so purchases are switched off.</p>}
            {state === "verifying" && <p className="mt-3 flex items-center gap-2 text-sm text-slate-600" data-testid="purchase-status-verifying"><Spinner /> Verifying your payment…</p>}
            {state === "failed" && <p className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700" data-testid="purchase-status-failed"><XCircle className="h-4 w-4 shrink-0" /> {note}. Access was not unlocked.</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} data-testid="purchase-close-button">{state === "paid" ? "Done" : "Cancel"}</Button>
          {state !== "paid" && <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={!razorpay || !q.purchasable || busy} onClick={pay} data-testid="purchase-pay-button">{busy && <Spinner />} Pay {inr(q.total)}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ToolCard({ t, onBuy }) {
  const Icon = TOOL_UI[t.tool].icon;
  const { quote: q, access: a } = t;
  const locked = t.enabled && a.reason === "purchase_required";
  return (
    <div className="pm-card pm-lift flex flex-col p-6" data-testid={`career-card-${t.tool}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-violet-50"><Icon className="h-5 w-5 text-[#7c3aed]" /></span>
        {q.purchasable && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700" data-testid={`career-premium-${t.tool}`}><Crown className="h-3 w-3" /> Premium</span>}
      </div>
      <h3 className="mt-4 text-lg font-semibold text-[#0f1f4b]">{t.name}</h3>
      <p className="mt-1 flex-1 text-sm text-slate-600">{t.description}</p>
      <div className="mt-4" data-testid={`career-price-${t.tool}`}><Price t={t} /></div>
      <div className="mt-3"><UsageCounter t={t} /></div>
      <div className="mt-5 flex flex-wrap gap-2">
        {a.can_use && <Button asChild className="bg-[#0f1f4b]" data-testid={`career-start-${t.tool}`}><Link to={TOOL_UI[t.tool].to}>Start now</Link></Button>}
        {locked && <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={!q.purchasable} onClick={() => onBuy(t)} data-testid={`career-purchase-${t.tool}`}>Purchase now</Button>}
        {a.can_use && q.purchasable && (t.allow_multiple || !a.has_plan) && <Button variant="outline" onClick={() => onBuy(t)} data-testid={`career-buy-more-${t.tool}`}>Buy access</Button>}
        {!a.can_use && t.enabled && <Button asChild variant="ghost" data-testid={`career-open-${t.tool}`}><Link to={TOOL_UI[t.tool].to}>Open</Link></Button>}
      </div>
      {locked && !q.purchasable && <p className="mt-2 text-xs text-muted-foreground">Paid access has not been priced yet.</p>}
    </div>
  );
}
