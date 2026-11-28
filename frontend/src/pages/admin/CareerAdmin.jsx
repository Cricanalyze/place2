import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Download, IndianRupee, CheckCircle2, XCircle, Users, Gift, Trophy, Pencil } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, StatCard, StatGrid, Section, Field, StatusBadge, DataState, TableWrap, LoadingBlock, ErrorBox, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, downloadFile, fmtDateTime, inr } from "@/lib/api";

const KEYS = ["enabled", "model", "price", "tax_pct", "free_uses", "package_name", "package_uses", "validity_days", "daily_limit", "allow_multiple",
  "promo_active", "promo_price", "promo_label", "promo_ends", "max_duration_min", "categories"];
const NUMS = ["price", "tax_pct", "free_uses", "package_uses", "validity_days", "daily_limit", "promo_price", "max_duration_min"];
const body = (f) => Object.fromEntries(KEYS.map((k) => [k, NUMS.includes(k) ? Number(f[k] || 0) : f[k]]));
const paidLimit = (c) => (c.model === "pay_per_use" ? "1 per purchase" : c.model === "subscription" ? (c.package_uses ? `${c.package_uses} per 30 days` : "Unlimited for 30 days") : `${c.package_uses} per purchase`);
const STATUS = { created: "pending", paid: "paid", failed: "failed" };

const Toggle = ({ label, hint, checked, onChange, testid }) => (
  <label className="flex items-center justify-between gap-4 rounded-lg border px-4 py-3">
    <span className="text-sm"><span className="font-medium text-slate-700">{label}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
    <Switch checked={checked} onCheckedChange={onChange} data-testid={testid} />
  </label>
);

function ConfigForm({ cfg, meta, onSaved, show }) {
  const api = useApi();
  const [f, setF] = useState(cfg);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const num = (k, label, hint, step) => (
    <Field label={label} hint={hint}><Input type="number" min="0" step={step || "1"} value={f[k]} onChange={(e) => set(k, e.target.value)} data-testid={`career-${k}-input`} /></Field>
  );
  const all = show === "all";
  const packaged = ["package", "trial_paid"].includes(f.model);
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/admin/career/tools/${cfg.tool}`, body(f));
      toast.success(`${cfg.name} settings saved`);
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const priceChanged = Number(f.price) !== Number(cfg.price) || f.model !== cfg.model || f.promo_active !== cfg.promo_active || Number(f.promo_price) !== Number(cfg.promo_price);
  return (
    <div className="space-y-6" data-testid={`career-config-${cfg.tool}`}>
      {all && (
        <Section title="Availability and limits">
          <div className="grid gap-4 md:grid-cols-2">
            <Toggle label="Feature enabled" hint="When off, students cannot start new uses or buy access." checked={f.enabled} onChange={(v) => set("enabled", v)} testid="career-enabled-switch" />
            <Toggle label="Allow buying another package while one is active" checked={f.allow_multiple} onChange={(v) => set("allow_multiple", v)} testid="career-allow-multiple-switch" />
            {num("daily_limit", "Maximum uses per student per day", "0 means no daily limit")}
            {cfg.tool === "interview" && num("max_duration_min", "Maximum interview duration (minutes)", "Between 5 and 180")}
          </div>
          {cfg.tool === "interview" && (
            <div className="mt-5">
              <p className="mb-2 text-sm font-medium text-slate-700">Allowed interview categories</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {Object.entries(meta.interview_types).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2 text-sm"><Checkbox checked={f.categories.includes(k)} onCheckedChange={(on) => set("categories", on ? [...f.categories, k] : f.categories.filter((x) => x !== k))} data-testid={`career-category-${k}`} /> {label}</label>
                ))}
              </div>
            </div>
          )}
        </Section>
      )}
      <Section title="Pricing">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Field label="Pricing type">
            <Select value={f.model} onValueChange={(v) => set("model", v)}>
              <SelectTrigger data-testid="career-model-select"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(meta.models).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {num("price", "Price (₹)", "0 switches paid access off", "0.01")}
          {num("tax_pct", "Tax (%)", "Added on top of the price at checkout", "0.01")}
          {num("free_uses", cfg.tool === "resume" ? "Free resume generations per student" : "Free trial interviews per student")}
          {packaged && <Field label="Package name"><Input value={f.package_name} onChange={(e) => set("package_name", e.target.value)} data-testid="career-package_name-input" /></Field>}
          {f.model !== "pay_per_use" && num("package_uses", f.model === "subscription" ? `${cfg.tool === "resume" ? "Generations" : "Interviews"} per 30 days` : `${cfg.tool === "resume" ? "Generations" : "Interviews"} included in a purchase`, f.model === "subscription" ? "0 means unlimited" : undefined)}
          {packaged && num("validity_days", "Access validity (days)", "0 means no expiry")}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{f.model === "pay_per_use" ? "Each purchase gives one use." : f.model === "subscription" ? "One payment gives 30 days of access. It does not renew automatically." : f.model === "trial_paid" ? "Students use the free trial first, then buy the package." : "Each purchase gives the number of uses set above."}</p>
      </Section>
      <Section title="Promotional pricing">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Toggle label="Promotion active" checked={f.promo_active} onChange={(v) => set("promo_active", v)} testid="career-promo-switch" />
          {num("promo_price", "Promotional price (₹)", "Must be below the regular price", "0.01")}
          <Field label="Promotion label"><Input value={f.promo_label} onChange={(e) => set("promo_label", e.target.value)} placeholder="e.g. Launch offer" data-testid="career-promo_label-input" /></Field>
          <Field label="Ends on" hint="Leave empty for no end date"><Input type="date" value={f.promo_ends} onChange={(e) => set("promo_ends", e.target.value)} data-testid="career-promo_ends-input" /></Field>
        </div>
      </Section>
      <div className="flex justify-end"><Button className="bg-[#0f1f4b]" disabled={busy} onClick={() => setConfirm(true)} data-testid="career-save-button">{busy && <Spinner />} Save changes</Button></div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent data-testid="career-save-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle>Save {cfg.name} settings?</AlertDialogTitle>
            <AlertDialogDescription>
              {priceChanged ? `The price students see changes from ${inr(cfg.quote.base)} to ${inr(f.promo_active ? f.promo_price : f.price)} straight away and applies to future purchases only. ` : "The pricing itself is not changing. "}
              Completed transactions keep the price that was paid.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel data-testid="career-save-cancel">Go back</AlertDialogCancel><AlertDialogAction onClick={save} data-testid="career-save-confirm-button">Save changes</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const GatewayNote = ({ on }) => !on && (
  <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="career-gateway-note"><AlertTriangle className="h-4 w-4 shrink-0" /> Payment integration required. Razorpay keys are not configured, so students can use free credits but cannot buy access yet.</p>
);

export function CareerSettings({ tool }) {
  const { data, loading, error, reload } = useFetch("/admin/career/tools");
  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <LoadingBlock rows={6} />;
  const cfg = data.tools.find((x) => x.tool === tool);
  return (
    <div className="space-y-6">
      <PageHeader title={`${cfg.name} Settings`} subtitle={`Last updated ${fmtDateTime(cfg.updated_at)} · ${cfg.paid_purchases} paid purchase(s) · ${inr(cfg.revenue)} revenue`} actions={<StatusBadge status={cfg.enabled ? "active" : "paused"} testid="career-status-badge" />} />
      <GatewayNote on={data.razorpay_enabled} />
      <ConfigForm key={cfg.updated_at} cfg={cfg} meta={data} onSaved={reload} show="all" />
    </div>
  );
}

export function CareerPricing() {
  const { data, loading, error, reload } = useFetch("/admin/career/tools");
  const [edit, setEdit] = useState(null);
  const cfg = data?.tools.find((x) => x.tool === edit);
  return (
    <div className="space-y-6">
      <PageHeader title="Pricing Management" subtitle="Prices are read from the database every time a student opens a tool or checks out." />
      <DataState loading={loading && !data} error={error}>
        {data && (
          <>
            <GatewayNote on={data.razorpay_enabled} />
            <TableWrap>
              <Table>
                <TableHeader><TableRow><TableHead>Feature</TableHead><TableHead>Current price</TableHead><TableHead>Pricing model</TableHead><TableHead>Free usage limit</TableHead><TableHead>Paid usage limit</TableHead><TableHead>Status</TableHead><TableHead>Last updated</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {data.tools.map((c) => (
                    <TableRow key={c.tool} data-testid={`pricing-row-${c.tool}`}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="tabular-nums" data-testid={`pricing-price-${c.tool}`}>{c.quote.purchasable ? inr(c.quote.base) : "Not set"}{c.quote.promo && <span className="ml-2 text-xs text-slate-400 line-through">{inr(c.quote.price)}</span>}</TableCell>
                      <TableCell>{c.quote.model_label}</TableCell>
                      <TableCell className="tabular-nums">{c.free_uses}</TableCell>
                      <TableCell>{paidLimit(c)}</TableCell>
                      <TableCell><StatusBadge status={c.enabled ? "active" : "paused"} /></TableCell>
                      <TableCell>{fmtDateTime(c.updated_at)}</TableCell>
                      <TableCell><Button size="sm" variant="outline" onClick={() => setEdit(c.tool)} data-testid={`pricing-edit-${c.tool}`}><Pencil className="h-4 w-4" /> Edit Pricing</Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableWrap>
          </>
        )}
      </DataState>
      <Dialog open={!!cfg} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader><DialogTitle>Edit pricing: {cfg?.name}</DialogTitle><DialogDescription>Changes apply to future purchases only.</DialogDescription></DialogHeader>
          {cfg && <ConfigForm key={cfg.updated_at} cfg={cfg} meta={data} show="pricing" onSaved={() => { setEdit(null); reload(); }} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CareerAnalytics() {
  const api = useApi();
  const day = (offset) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);
  const [range, setRange] = useState({ start: day(29), end: day(0) });
  const [applied, setApplied] = useState(range);
  const [grain, setGrain] = useState("daily");
  const query = `start=${applied.start}&end=${applied.end}`;
  const { data, loading, error } = useFetch(`/admin/career/analytics?${query}`, [query]);
  return (
    <div className="space-y-6">
      <PageHeader title="Usage & Revenue Analytics" subtitle="Revenue counts only payments verified on the server."
        actions={<Button variant="outline" onClick={() => downloadFile(api, `/admin/career/analytics/export?${query}`, `career-tools-${applied.start}-to-${applied.end}.csv`).catch((e) => toast.error(errMsg(e)))} data-testid="analytics-export-button"><Download className="h-4 w-4" /> Export CSV</Button>} />
      <div className="pm-card flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><Input type="date" value={range.start} max={range.end} onChange={(e) => setRange({ ...range, start: e.target.value })} data-testid="analytics-start-input" /></Field>
        <Field label="To"><Input type="date" value={range.end} min={range.start} onChange={(e) => setRange({ ...range, end: e.target.value })} data-testid="analytics-end-input" /></Field>
        <Button className="bg-[#0f1f4b]" onClick={() => setApplied(range)} data-testid="analytics-apply-button">Apply</Button>
      </div>
      <DataState loading={loading && !data} error={error}>
        {data && (
          <>
            <StatGrid>
              <StatCard label="Total revenue" value={inr(data.total_revenue)} icon={IndianRupee} testid="stat-career-revenue" />
              {data.by_tool.map((t) => <StatCard key={t.tool} label={`${t.name} revenue`} value={inr(t.revenue)} icon={IndianRupee} hint={`${t.purchases} purchase(s)`} testid={`stat-revenue-${t.tool}`} />)}
              <StatCard label="Successful purchases" value={data.successful} icon={CheckCircle2} testid="stat-successful" />
              <StatCard label="Failed payments" value={data.failed} icon={XCircle} hint={`${data.pending} pending`} testid="stat-failed" />
              <StatCard label="Active paid users" value={data.active_paid_users} icon={Users} testid="stat-paid-users" />
              <StatCard label="Free trial users" value={data.free_trial_users} icon={Gift} hint="Used free credits, never paid" testid="stat-trial-users" />
              <StatCard label="Most purchased" value={data.most_purchased || "—"} icon={Trophy} testid="stat-most-purchased" />
            </StatGrid>
            <Section title="Revenue over time" actions={<Tabs value={grain} onValueChange={setGrain}><TabsList><TabsTrigger value="daily" data-testid="analytics-grain-daily">Daily</TabsTrigger><TabsTrigger value="weekly" data-testid="analytics-grain-weekly">Weekly</TabsTrigger><TabsTrigger value="monthly" data-testid="analytics-grain-monthly">Monthly</TabsTrigger></TabsList></Tabs>}>
              <div className="h-72" data-testid="chart-career-revenue">
                <ResponsiveContainer>
                  <BarChart data={data.series[grain]}>
                    <CartesianGrid vertical={false} stroke="#eef0f4" /><XAxis dataKey="period" fontSize={11} /><YAxis fontSize={11} /><Tooltip formatter={(v) => inr(v)} /><Legend />
                    <Bar dataKey="resume" name="AI Resume Builder" stackId="a" fill="#0f1f4b" /><Bar dataKey="interview" name="AI Mock Interview" stackId="a" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Section>
            <Section title="Revenue and usage by feature">
              <div className="overflow-x-auto"><Table>
                <TableHeader><TableRow><TableHead>Feature</TableHead><TableHead>Revenue</TableHead><TableHead>Paid purchases</TableHead><TableHead>Free uses</TableHead><TableHead>Paid uses</TableHead></TableRow></TableHeader>
                <TableBody>{data.by_tool.map((t) => <TableRow key={t.tool} data-testid={`analytics-tool-${t.tool}`}><TableCell className="font-medium">{t.name}</TableCell><TableCell className="tabular-nums">{inr(t.revenue)}</TableCell><TableCell className="tabular-nums">{t.purchases}</TableCell><TableCell className="tabular-nums">{t.free_uses}</TableCell><TableCell className="tabular-nums">{t.paid_uses}</TableCell></TableRow>)}</TableBody>
              </Table></div>
            </Section>
            <Section title="Recent transactions">
              {data.recent.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="analytics-no-transactions">No transactions in this date range.</p> : (
                <div className="overflow-x-auto"><Table>
                  <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Feature</TableHead><TableHead>Package</TableHead><TableHead>Amount</TableHead><TableHead>Transaction ID</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                  <TableBody>{data.recent.map((p) => (
                    <TableRow key={p.id} data-testid="analytics-transaction-row">
                      <TableCell>{p.student_name}<span className="block text-xs text-muted-foreground">{p.student_email}</span></TableCell><TableCell>{p.tool_name}</TableCell><TableCell>{p.package_name}</TableCell>
                      <TableCell className="tabular-nums">{inr(p.total)}</TableCell><TableCell className="font-mono text-xs">{p.razorpay_payment_id || p.razorpay_order_id}</TableCell>
                      <TableCell>{fmtDateTime(p.paid_at || p.created_at)}</TableCell><TableCell><StatusBadge status={STATUS[p.status] || p.status} /></TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table></div>
              )}
            </Section>
          </>
        )}
      </DataState>
    </div>
  );
}
