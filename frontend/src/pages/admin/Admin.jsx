import { useState } from "react";
import { toast } from "sonner";
import { Users, GraduationCap, Building2, Briefcase, ClipboardCheck, FileText, Award, IndianRupee, ShieldCheck } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, StatCard, StatGrid, Section, StatusBadge, DataState, TableWrap, LoadingBlock, ErrorBox } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, fmtDateTime, inr, lpa } from "@/lib/api";
import { COLORS } from "@/pages/company/Dashboard";

export function AdminDashboard() {
  const { data, loading, error } = useFetch("/admin/dashboard");
  if (loading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Platform overview" subtitle={`${data.pending_colleges + data.pending_companies} registrations awaiting approval`} />
      <StatGrid>
        <StatCard label="Total users" value={data.total_users} icon={Users} testid="stat-total-users" />
        <StatCard label="Students" value={data.total_students} icon={GraduationCap} testid="stat-total-students" />
        <StatCard label="Colleges" value={data.total_colleges} icon={Building2} hint={`${data.pending_colleges} pending`} testid="stat-total-colleges" />
        <StatCard label="Companies" value={data.total_companies} icon={Briefcase} hint={`${data.pending_companies} pending`} testid="stat-total-companies" />
        <StatCard label="Active jobs" value={data.active_jobs} icon={Briefcase} testid="stat-active-jobs" />
        <StatCard label="Assessments" value={data.total_assessments} icon={ClipboardCheck} testid="stat-total-assessments" />
        <StatCard label="Applications" value={data.total_applications} icon={FileText} testid="stat-total-applications" />
        <StatCard label="Placements" value={data.total_placements} icon={Award} testid="stat-total-placements" />
        <StatCard label="Subscription revenue" value={inr(data.revenue)} icon={IndianRupee} testid="stat-revenue" />
      </StatGrid>
    </div>
  );
}

function OrgTable({ kind, status }) {
  const api = useApi();
  const { data, loading, error, reload } = useFetch(`/admin/orgs/${kind}?status=${status}`, [kind, status]);
  const [act, setAct] = useState(null);
  const run = async () => {
    try {
      await api.patch(`/admin/orgs/${kind}/${act.org.id}/status`, { status: act.status });
      toast.success(`${act.org.name} ${act.status}`);
      setAct(null);
      reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <>
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle={`No ${status || ""} ${kind}`}>
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Contact</TableHead><TableHead>{kind === "colleges" ? "Students" : "Industry / Jobs"}</TableHead><TableHead>Registered</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {data?.map((o) => (
                <TableRow key={o.id} data-testid={`org-row-${kind}`}>
                  <TableCell><p className="font-medium">{o.name}</p><p className="text-xs text-muted-foreground">{o.official_email} · {o.website}</p></TableCell>
                  <TableCell className="text-sm">{o.contact_person}<span className="block text-xs text-muted-foreground">{o.phone}</span></TableCell>
                  <TableCell>{kind === "colleges" ? o.students : `${o.industry} · ${o.jobs}`}</TableCell>
                  <TableCell>{fmtDate(o.created_at)}</TableCell>
                  <TableCell><StatusBadge status={o.status} testid="org-status" /></TableCell>
                  <TableCell className="space-x-1 whitespace-nowrap text-right">
                    {o.status !== "approved" && <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setAct({ org: o, status: "approved" })} data-testid="org-approve-button">Approve</Button>}
                    {o.status === "pending" && <Button size="sm" variant="outline" onClick={() => setAct({ org: o, status: "rejected" })} data-testid="org-reject-button">Reject</Button>}
                    {o.status === "approved" && <Button size="sm" variant="outline" className="text-red-600" onClick={() => setAct({ org: o, status: "suspended" })} data-testid="org-suspend-button">Suspend</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
      <AlertDialog open={!!act} onOpenChange={(o) => !o && setAct(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle className="capitalize">{act?.status.replace("ed", "e")} {act?.org.name}?</AlertDialogTitle><AlertDialogDescription>The organisation's users will be notified.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={run} data-testid="org-action-confirm">Confirm</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function Approvals() {
  const [kind, setKind] = useState("colleges");
  return (
    <div>
      <PageHeader title="Approvals" subtitle="Review pending college and company registrations." />
      <Tabs value={kind} onValueChange={setKind} className="mb-5"><TabsList><TabsTrigger value="colleges" data-testid="approvals-tab-colleges">Colleges</TabsTrigger><TabsTrigger value="companies" data-testid="approvals-tab-companies">Companies</TabsTrigger></TabsList></Tabs>
      <OrgTable kind={kind} status="pending" />
    </div>
  );
}

export function OrgsPage({ kind }) {
  const [status, setStatus] = useState("");
  return (
    <div>
      <PageHeader title={kind === "colleges" ? "Colleges" : "Companies"} actions={
        <Select value={status || "all"} onValueChange={(v) => setStatus(v === "all" ? "" : v)}><SelectTrigger className="w-44" data-testid="orgs-status-filter"><SelectValue /></SelectTrigger><SelectContent>{["all", "pending", "approved", "rejected", "suspended"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>} />
      <OrgTable kind={kind} status={status} />
    </div>
  );
}

export function AdminUsers() {
  const api = useApi();
  const [role, setRole] = useState("");
  const [q, setQ] = useState("");
  const { data, loading, error, reload } = useFetch(`/admin/users?role=${role}&q=${encodeURIComponent(q)}`, [role, q]);
  const toggle = async (u) => {
    try {
      await api.patch(`/admin/users/${u.user_id}/status`, { status: u.status === "suspended" ? "active" : "suspended" });
      reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div>
      <PageHeader title="Users" />
      <div className="mb-5 flex flex-wrap gap-3">
        <Input placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" data-testid="users-search" />
        <Select value={role || "all"} onValueChange={(v) => setRole(v === "all" ? "" : v)}><SelectTrigger className="w-44" data-testid="users-role-filter"><SelectValue /></SelectTrigger><SelectContent>{["all", "student", "college", "company", "super_admin"].map((r) => <SelectItem key={r} value={r}>{r.replace("_", " ")}</SelectItem>)}</SelectContent></Select>
      </div>
      <DataState loading={loading && !data} error={error} empty={!data?.length} emptyTitle="No users">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>User</TableHead><TableHead>Role</TableHead><TableHead>Joined</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Access</TableHead></TableRow></TableHeader>
            <TableBody>{data?.map((u) => <TableRow key={u.user_id} data-testid="user-row"><TableCell><p className="font-medium">{u.name}</p><p className="text-xs text-muted-foreground">{u.email}</p></TableCell><TableCell className="capitalize">{(u.role || "unassigned").replace("_", " ")}</TableCell><TableCell>{fmtDate(u.created_at)}</TableCell><TableCell><StatusBadge status={u.status} /></TableCell><TableCell className="text-right">{u.role !== "super_admin" && <Button size="sm" variant="outline" onClick={() => toggle(u)} data-testid="user-suspend-toggle">{u.status === "suspended" ? "Reactivate" : "Suspend"}</Button>}</TableCell></TableRow>)}</TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export function AdminJobs() {
  const { data, loading, error } = useFetch("/admin/jobs");
  return (
    <div>
      <PageHeader title="Job Postings" subtitle="All jobs across the platform." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No jobs">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Company</TableHead><TableHead>Package</TableHead><TableHead>Applications</TableHead><TableHead>Created</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{data?.map((j) => <TableRow key={j.id} data-testid="admin-job-row"><TableCell className="font-medium">{j.title}</TableCell><TableCell>{j.company_name}</TableCell><TableCell>{lpa(j.salary_min, j.salary_max)}</TableCell><TableCell>{j.applications}</TableCell><TableCell>{fmtDate(j.created_at)}</TableCell><TableCell><StatusBadge status={j.status} /></TableCell></TableRow>)}</TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export function AdminActivity() {
  const { data, loading, error } = useFetch("/admin/activity");
  return (
    <div>
      <PageHeader title="Platform Activity" subtitle="Audit log of key actions." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No activity yet">
        <div className="pm-card divide-y">{data?.map((l) => <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm" data-testid="activity-row"><span><span className="font-mono text-xs text-[#7c3aed]">{l.action}</span> <span className="text-slate-600">by {l.actor_email || "system"} ({l.actor_role})</span></span><span className="text-xs text-slate-400">{fmtDateTime(l.created_at)}</span></div>)}</div>
      </DataState>
    </div>
  );
}

function PlanRow({ p, onSaved }) {
  const api = useApi();
  const [f, setF] = useState({ price: p.price, period: p.period, active: p.active, active_jobs: p.limits?.active_jobs ?? "" });
  const save = async () => {
    try {
      await api.put(`/admin/plans/${p.id}`, { ...f, price: Number(f.price), active_jobs: f.active_jobs === "" ? null : Number(f.active_jobs) });
      toast.success(`${p.name} updated`);
      onSaved();
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <TableRow data-testid={`plan-row-${p.id}`}>
      <TableCell className="font-medium capitalize">{p.audience} · {p.name}</TableCell>
      <TableCell><Input type="number" className="w-28" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} data-testid={`plan-price-${p.id}`} /></TableCell>
      <TableCell><Select value={f.period} onValueChange={(v) => setF({ ...f, period: v })}><SelectTrigger className="w-28"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="month">month</SelectItem><SelectItem value="year">year</SelectItem></SelectContent></Select></TableCell>
      <TableCell>{p.audience === "company" ? <Input type="number" className="w-24" value={f.active_jobs} onChange={(e) => setF({ ...f, active_jobs: e.target.value })} /> : "—"}</TableCell>
      <TableCell><Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} /></TableCell>
      <TableCell><Button size="sm" variant="outline" onClick={save} data-testid={`plan-save-${p.id}`}>Save</Button></TableCell>
    </TableRow>
  );
}

export function AdminBilling() {
  const plans = useFetch("/admin/plans");
  const pays = useFetch("/admin/payments");
  return (
    <div className="space-y-6">
      <PageHeader title="Plans & Payments" subtitle="Plan prices are placeholders — set your real prices here." />
      <Section title="Subscription plans">
        <DataState loading={plans.loading} error={plans.error}>
          <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Price (₹)</TableHead><TableHead>Period</TableHead><TableHead>Active job limit</TableHead><TableHead>Active</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{plans.data?.map((p) => <PlanRow key={p.id} p={p} onSaved={plans.reload} />)}</TableBody></Table></div>
        </DataState>
      </Section>
      <Section title="Payment history">
        <DataState loading={pays.loading} error={pays.error} empty={!pays.data?.length} emptyTitle="No payments yet">
          <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Organisation</TableHead><TableHead>Plan</TableHead><TableHead>Amount</TableHead><TableHead>Order</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{pays.data?.map((p) => <TableRow key={p.id} data-testid="payment-row"><TableCell>{p.org_name}</TableCell><TableCell>{p.plan_name}</TableCell><TableCell>{inr(p.amount)}</TableCell><TableCell className="font-mono text-xs">{p.order_id}</TableCell><TableCell>{fmtDateTime(p.created_at)}</TableCell><TableCell><StatusBadge status={p.status === "paid" ? "completed" : p.status} /></TableCell></TableRow>)}</TableBody></Table></div>
        </DataState>
      </Section>
    </div>
  );
}

export function AdminAnalytics() {
  const { data, loading, error } = useFetch("/admin/analytics");
  return (
    <div className="space-y-6">
      <PageHeader title="Platform Analytics" />
      <DataState loading={loading} error={error}>
        {data && <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Users by role"><div className="h-72" data-testid="chart-roles"><ResponsiveContainer><PieChart><Pie data={data.roles} dataKey="count" nameKey="role" innerRadius={55} outerRadius={95}>{data.roles.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip /><Legend /></PieChart></ResponsiveContainer></div></Section>
          <Section title="Applications by month"><div className="h-72" data-testid="chart-months"><ResponsiveContainer><BarChart data={data.applications_by_month}><CartesianGrid vertical={false} stroke="#eef0f4" /><XAxis dataKey="month" fontSize={11} /><YAxis fontSize={11} allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#7c3aed" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Section>
          <Section title="Pipeline status" className="lg:col-span-2"><div className="h-72"><ResponsiveContainer><BarChart data={data.status_breakdown}><CartesianGrid vertical={false} stroke="#eef0f4" /><XAxis dataKey="status" fontSize={11} /><YAxis fontSize={11} allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#0f1f4b" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Section>
        </div>}
      </DataState>
    </div>
  );
}

export const AdminIcon = ShieldCheck;
