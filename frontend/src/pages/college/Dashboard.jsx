import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Users, UserCheck, CheckCircle2, Building2, Briefcase, FileText, Award, Percent, TrendingUp, IndianRupee, Download, X, Plus } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, StatCard, StatGrid, Section, StatusBadge, Field, LoadingBlock, ErrorBox, Spinner, DataState } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, downloadFile } from "@/lib/api";
import { useMe } from "@/context/MeContext";

export function CollegeDashboard() {
  const { data, loading, error } = useFetch("/college/dashboard");
  if (loading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Placement overview" subtitle="Live data for your college only." />
      <StatGrid>
        <StatCard label="Total students" value={data.total_students} icon={Users} testid="stat-total-students" />
        <StatCard label="Registered students" value={data.registered_students} icon={UserCheck} testid="stat-registered-students" />
        <StatCard label="Eligible students" value={data.eligible_students} icon={CheckCircle2} hint="For at least one live job" testid="stat-eligible-students" />
        <StatCard label="Active companies" value={data.active_companies} icon={Building2} testid="stat-active-companies" />
        <StatCard label="Available jobs" value={data.available_jobs} icon={Briefcase} testid="stat-available-jobs" />
        <StatCard label="Applications" value={data.applications} icon={FileText} testid="stat-applications" />
        <StatCard label="Students placed" value={data.students_placed} icon={Award} testid="stat-students-placed" />
        <StatCard label="Placement %" value={`${data.placement_pct}%`} icon={Percent} testid="stat-placement-pct" />
        <StatCard label="Highest package" value={`₹${data.highest_package} LPA`} icon={TrendingUp} testid="stat-highest-package" />
        <StatCard label="Average package" value={`₹${data.average_package} LPA`} icon={IndianRupee} testid="stat-average-package" />
      </StatGrid>
      <Section title="Recent student activity">
        {data.recent_activity.length === 0 ? <p className="text-sm text-muted-foreground">No applications from your students yet.</p> : data.recent_activity.map((a) => (
          <div key={a.id} className="flex items-center justify-between border-b py-2.5 text-sm last:border-0"><span><span className="font-medium">{a.student_name}</span><span className="block text-xs text-muted-foreground">{a.job_title} · {a.company_name} · {fmtDate(a.updated_at)}</span></span><StatusBadge status={a.status} /></div>
        ))}
      </Section>
    </div>
  );
}

const CFIELDS = [["name", "College name"], ["contact_person", "Contact person"], ["phone", "Phone"], ["address", "Address"], ["website", "Website"]];

export function CollegeProfile() {
  const api = useApi();
  const { refresh } = useMe();
  const { data, loading, error } = useFetch("/college/profile");
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  if (loading || !f) return error ? <ErrorBox error={error} /> : <LoadingBlock />;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put("/college/profile", f);
      toast.success("Profile saved");
      refresh();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title="College Profile" subtitle={f.official_email} actions={<><StatusBadge status={f.status} testid="college-status" /><Button type="submit" disabled={busy} className="bg-[#0f1f4b]" data-testid="college-profile-save">{busy && <Spinner />} Save</Button></>} />
      <Section title="Details"><div className="grid gap-4 sm:grid-cols-2">{CFIELDS.map(([k, l]) => <Field key={k} label={l}><Input value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`college-${k}-input`} /></Field>)}</div></Section>
    </form>
  );
}

export function Departments() {
  const api = useApi();
  const { data, loading, error, reload } = useFetch("/college/departments/stats");
  const [name, setName] = useState("");
  const save = async (deps) => {
    try {
      await api.put("/college/departments", { departments: deps });
      toast.success("Departments updated");
      reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const list = (data || []).map((d) => d.department);
  return (
    <div>
      <PageHeader title="Departments" subtitle="Students choose from these when they register." />
      <form className="mb-5 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { save([...list, name]); setName(""); } }}>
        <Input placeholder="Add department (e.g. AIML)" value={name} onChange={(e) => setName(e.target.value)} className="max-w-xs" data-testid="department-name-input" />
        <Button type="submit" className="bg-[#0f1f4b]" data-testid="department-add-button"><Plus className="h-4 w-4" /> Add</Button>
      </form>
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No departments">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data?.map((d) => (
            <div key={d.department} className="pm-card p-5" data-testid="department-card">
              <div className="flex items-center justify-between"><p className="font-semibold text-[#0f1f4b]">{d.department}</p><button onClick={() => save(list.filter((x) => x !== d.department))} className="text-slate-400 hover:text-red-600" data-testid="department-remove"><X className="h-4 w-4" /></button></div>
              <p className="mt-3 text-sm text-muted-foreground">{d.students} students · {d.placed} placed</p>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-[#7c3aed]" style={{ width: `${d.students ? (d.placed / d.students) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </div>
      </DataState>
    </div>
  );
}

const Chart = ({ title, children, testid }) => <Section title={title}><div className="h-72" data-testid={testid}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div></Section>;

export function Reports() {
  const api = useApi();
  const { data, loading, error } = useFetch("/college/analytics");
  const exp = (kind) => downloadFile(api, `/college/export/${kind}`, `placemate_${kind}.csv`).catch((e) => toast.error(errMsg(e)));
  return (
    <div className="space-y-6">
      <PageHeader title="Reports & Analytics" actions={["students", "applications", "placements", "departments"].map((k) => <Button key={k} variant="outline" size="sm" onClick={() => exp(k)} data-testid={`export-${k}`}><Download className="h-3.5 w-3.5" /> {k}</Button>)} />
      <DataState loading={loading} error={error}>
        {data && (
          <>
            <StatGrid>
              <StatCard label="Assessment pass %" value={`${data.assessment.pass_pct}%`} hint={`${data.assessment.passed}/${data.assessment.attempts} attempts`} testid="report-pass-pct" />
              <StatCard label="Interview → offer" value={`${data.interview_to_offer_pct}%`} testid="report-iv-offer" />
              <StatCard label="Highest package" value={`₹${data.summary.highest_package} LPA`} />
              <StatCard label="Average package" value={`₹${data.summary.average_package} LPA`} />
            </StatGrid>
            <div className="grid gap-6 lg:grid-cols-2">
              <Chart title="Department-wise placements" testid="chart-departments">
                <BarChart data={data.departments}><CartesianGrid vertical={false} stroke="#eef0f4" /><XAxis dataKey="department" fontSize={11} /><YAxis fontSize={11} allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="students" fill="#cbd5e1" radius={[4, 4, 0, 0]} /><Bar dataKey="placed" fill="#7c3aed" radius={[4, 4, 0, 0]} /></BarChart>
              </Chart>
              <Chart title="Application conversion" testid="chart-funnel">
                <BarChart data={data.funnel} layout="vertical"><CartesianGrid horizontal={false} stroke="#eef0f4" /><XAxis type="number" fontSize={11} allowDecimals={false} /><YAxis type="category" dataKey="stage" fontSize={11} width={90} /><Tooltip /><Bar dataKey="count" fill="#0f1f4b" radius={[0, 4, 4, 0]} /></BarChart>
              </Chart>
            </div>
            <Section title="Company-wise hiring">
              {data.companies.length === 0 ? <p className="text-sm text-muted-foreground">No offers yet.</p> : (
                <div className="divide-y">{data.companies.map((c) => <div key={c.company} className="flex justify-between py-2.5 text-sm"><span className="font-medium">{c.company}</span><span className="tabular-nums">{c.offers} offers · avg ₹{c.avg_lpa} LPA</span></div>)}</div>
              )}
            </Section>
          </>
        )}
      </DataState>
    </div>
  );
}
