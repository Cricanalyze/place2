import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { UserProfile } from "@clerk/react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader, DataState, Section, StatusBadge, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDateTime, inr } from "@/lib/api";
import { useMe } from "@/context/MeContext";

export function NotificationsPage() {
  const api = useApi();
  const navigate = useNavigate();
  const { refresh } = useMe();
  const { data, loading, error, reload } = useFetch("/notifications");
  const read = async (n) => {
    await api.post(`/notifications/${n.id}/read`);
    refresh();
    reload();
    if (n.link && n.link !== "/") navigate(n.link);
  };
  return (
    <div>
      <PageHeader title="Notifications" subtitle={data ? `${data.unread} unread` : ""}
        actions={<Button variant="outline" onClick={async () => { await api.post("/notifications/read-all"); refresh(); reload(); }} data-testid="notifications-mark-all">Mark all as read</Button>} />
      <DataState loading={loading} error={error} empty={!data?.items.length} emptyTitle="No notifications yet" emptyText="Updates about jobs, assessments and applications will appear here.">
        <div className="pm-card divide-y">
          {data?.items.map((n) => (
            <button key={n.id} onClick={() => read(n)} className={`flex w-full items-start gap-3 px-5 py-4 text-left hover:bg-slate-50 ${n.read ? "" : "bg-violet-50/40"}`} data-testid="notifications-row">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-slate-200" : "bg-[#7c3aed]"}`} />
              <span className="flex-1"><span className="block text-sm font-medium text-[#0f1f4b]">{n.title}</span><span className="block text-sm text-muted-foreground">{n.body}</span></span>
              <span className="whitespace-nowrap text-xs text-slate-400">{fmtDateTime(n.created_at)}</span>
            </button>
          ))}
        </div>
      </DataState>
    </div>
  );
}

export const loadRazorpay = () => new Promise((resolve) => {
  if (window.Razorpay) return resolve(true);
  const s = document.createElement("script");
  s.src = "https://checkout.razorpay.com/v1/checkout.js";
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.body.appendChild(s);
});

function Billing() {
  const api = useApi();
  const { me, refresh } = useMe();
  const role = me.user.role;
  const status = useFetch("/billing/status");
  const plans = useFetch(`/billing/plans?audience=${role}`);
  const [busy, setBusy] = useState(null);
  const approved = me.org?.status === "approved";

  const upgrade = async (plan) => {
    setBusy(plan.id);
    try {
      const { data: order } = await api.post("/billing/order", { plan_id: plan.id });
      if (!(await loadRazorpay())) throw new Error("Could not load Razorpay checkout");
      const rz = new window.Razorpay({
        key: order.key_id, amount: order.amount, currency: "INR", order_id: order.order_id, name: "PlaceMate", description: `${plan.name} plan`,
        prefill: { email: me.user.email, name: me.user.name }, theme: { color: "#0f1f4b" },
        handler: async (res) => {
          try {
            await api.post("/billing/verify", res);
            toast.success(`You're now on the ${plan.name} plan`);
            status.reload();
            refresh();
          } catch (e) { toast.error(errMsg(e)); }
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rz.open();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="Subscription & billing">
      <DataState loading={status.loading || plans.loading} error={status.error || plans.error}>
        {status.data && (
          <div className="space-y-5">
            {!status.data.razorpay_enabled && (
              <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="billing-integration-required">
                <AlertTriangle className="h-4 w-4 shrink-0" /> Payment integration required — Razorpay keys are not configured yet, so paid upgrades are disabled.
              </div>
            )}
            <p className="text-sm text-slate-600">Current plan: <span className="font-semibold text-[#0f1f4b]" data-testid="billing-current-plan">{status.data.plan?.name || "—"}</span></p>
            <div className="grid gap-4 md:grid-cols-3">
              {plans.data?.map((p) => {
                const current = status.data.plan?.id === p.id;
                return (
                  <div key={p.id} className={`rounded-xl border p-5 ${current ? "border-[#7c3aed] bg-violet-50/40" : ""}`} data-testid={`billing-plan-${p.id}`}>
                    <p className="font-semibold text-[#0f1f4b]">{p.name}</p>
                    <p className="mt-1 text-2xl font-semibold">{p.price ? inr(p.price) : "Free"}<span className="text-xs font-normal text-slate-500">{p.price ? ` / ${p.period}` : ""}</span></p>
                    <ul className="mt-3 space-y-1.5">{p.features.map((f) => <li key={f} className="flex gap-2 text-xs text-slate-600"><CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />{f}</li>)}</ul>
                    {current ? <p className="mt-4 text-xs font-medium text-[#7c3aed]">Current plan</p> : p.price > 0 ? (
                      <Button size="sm" className="mt-4 w-full bg-[#0f1f4b]" disabled={!status.data.razorpay_enabled || !approved || busy === p.id} onClick={() => upgrade(p)} data-testid={`billing-upgrade-${p.id}`}>
                        {busy === p.id && <Spinner />} Upgrade
                      </Button>
                    ) : role === "company" && (
                      <Button size="sm" variant="outline" className="mt-4 w-full" onClick={async () => { await api.post("/billing/downgrade-free"); status.reload(); }} data-testid="billing-downgrade-free">Switch to Free</Button>
                    )}
                  </div>
                );
              })}
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-[#0f1f4b]">Payment history</p>
              {status.data.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
                <div className="divide-y rounded-lg border">
                  {status.data.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between px-4 py-2.5 text-sm"><span>{p.plan_name} · {fmtDateTime(p.created_at)}</span><span className="flex items-center gap-3">{inr(p.amount)} <StatusBadge status={p.status === "paid" ? "completed" : p.status} /></span></div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DataState>
    </Section>
  );
}

export function SettingsPage() {
  const { me } = useMe();
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Manage your account, password and subscription." />
      {["college", "company"].includes(me.user.role) && <Billing />}
      <Section title="Account & security">
        <div className="overflow-x-auto"><UserProfile routing="hash" /></div>
      </Section>
    </div>
  );
}
