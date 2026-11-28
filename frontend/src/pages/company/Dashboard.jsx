import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Briefcase, Users, ClipboardCheck, CheckCircle2, Star, CalendarClock, Award, Upload } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend, PieChart, Pie, Cell } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, StatCard, StatGrid, Section, StatusBadge, Field, LoadingBlock, ErrorBox, Spinner, DataState } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, API } from "@/lib/api";
import { useMe } from "@/context/MeContext";

export const COLORS = ["#0f1f4b", "#7c3aed", "#2563eb", "#10b981", "#f59e0b", "#ef4444", "#64748b", "#06b6d4", "#a855f7"];

export function CompanyDashboard() {
  const { data, loading, error } = useFetch("/company/dashboard");
  if (loading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Recruiter dashboard" subtitle="Your hiring funnel, live." actions={<Button asChild className="bg-[#0f1f4b]" data-testid="dashboard-post-job"><Link to="/company/jobs/new">Post a job</Link></Button>} />
      <StatGrid>
        <StatCard label="Active job postings" value={data.active_jobs} icon={Briefcase} testid="stat-active-jobs" />
        <StatCard label="Total candidates" value={data.total_candidates} icon={Users} testid="stat-total-candidates" />
        <StatCard label="Assessments completed" value={data.assessments_completed} icon={ClipboardCheck} testid="stat-assessments-completed" />
        <StatCard label="Candidates passed" value={data.candidates_passed} icon={CheckCircle2} testid="stat-candidates-passed" />
        <StatCard label="Shortlisted" value={data.shortlisted} icon={Star} testid="stat-shortlisted" />
        <StatCard label="Interviews scheduled" value={data.interviews_scheduled} icon={CalendarClock} testid="stat-interviews-scheduled" />
        <StatCard label="Offers made" value={data.offers_made} icon={Award} testid="stat-offers-made" />
      </StatGrid>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Recent applications" actions={<Link className="text-xs text-[#2563eb]" to="/company/applicants">View all</Link>}>
          {data.recent_applications.length === 0 ? <p className="text-sm text-muted-foreground">No applications yet.</p> : data.recent_applications.map((a) => (
            <div key={a.id} className="flex items-center justify-between border-b py-2.5 text-sm last:border-0"><span><span className="font-medium">{a.student_name}</span><span className="block text-xs text-muted-foreground">{a.job_title} · {a.score_pct ?? "—"}%</span></span><StatusBadge status={a.status} /></div>
          ))}
        </Section>
        <Section title="Upcoming interviews">
          {data.upcoming_interviews.length === 0 ? <p className="text-sm text-muted-foreground">No interviews scheduled.</p> : data.upcoming_interviews.map((i) => (
            <div key={i.id} className="border-b py-2.5 text-sm last:border-0"><p className="font-medium">{i.student_name} · {i.round}</p><p className="text-xs text-muted-foreground">{i.job_title} · {fmtDate(i.date)} {i.time}</p></div>
          ))}
        </Section>
      </div>
    </div>
  );
}

const PFIELDS = [["name", "Company name"], ["industry", "Industry"], ["website", "Website"], ["location", "Location"], ["size", "Company size (e.g. 51-200)"], ["contact_person", "Contact person"], ["phone", "Phone"]];

export function CompanyProfile() {
  const api = useApi();
  const { refresh } = useMe();
  const { data, loading, error, reload } = useFetch("/company/profile");
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [logoV, setLogoV] = useState(0);
  const ref = useRef();
  useEffect(() => {
    if (data) setF(data);
  }, [data]);
  if (loading || !f) return error ? <ErrorBox error={error} /> : <LoadingBlock />;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put("/company/profile", f);
      toast.success("Profile saved");
      refresh();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const upload = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      await api.post("/company/logo", fd);
      toast.success("Logo updated");
      setLogoV(Date.now());
      reload();
    } catch (err) { toast.error(errMsg(err)); }
  };
  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title="Company Profile" subtitle={f.official_email} actions={<><StatusBadge status={f.status} testid="company-status" /><Button type="submit" disabled={busy} className="bg-[#0f1f4b]" data-testid="company-profile-save">{busy && <Spinner />} Save</Button></>} />
      <Section title="Logo">
        <div className="flex items-center gap-4">
          <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-xl border bg-slate-50">
            {data.logo ? <img src={`${API}/files/logo/${data.id}?v=${logoV}`} alt="Company logo" className="h-full w-full object-contain" data-testid="company-logo-img" /> : <Briefcase className="h-6 w-6 text-slate-400" />}
          </div>
          <input ref={ref} type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => upload(e.target.files[0])} data-testid="company-logo-input" />
          <Button type="button" variant="outline" onClick={() => ref.current.click()} data-testid="company-logo-upload"><Upload className="h-4 w-4" /> Upload logo</Button>
        </div>
      </Section>
      <Section title="Details">
        <div className="grid gap-4 sm:grid-cols-2">
          {PFIELDS.map(([k, l]) => <Field key={k} label={l}><Input value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`company-${k}-input`} /></Field>)}
        </div>
        <div className="mt-4"><Field label="Description"><Textarea rows={4} value={f.description || ""} onChange={(e) => setF({ ...f, description: e.target.value })} data-testid="company-description-input" /></Field></div>
      </Section>
    </form>
  );
}

const ChartBox = ({ title, children, testid }) => (
  <Section title={title}><div className="h-72" data-testid={testid}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div></Section>
);

export function CompanyAnalytics() {
  const { data, loading, error } = useFetch("/company/analytics");
  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" subtitle="Assessment and pipeline performance across your jobs." />
      <DataState loading={loading} error={error} empty={data && !data.per_job.length} emptyTitle="No data yet" emptyText="Post a job and analytics will appear as students take assessments.">
        {data && (
          <>
            <ChartBox title="Funnel by job" testid="chart-per-job">
              <BarChart data={data.per_job}><CartesianGrid vertical={false} stroke="#eef0f4" /><XAxis dataKey="job" fontSize={11} tickLine={false} /><YAxis fontSize={11} allowDecimals={false} /><Tooltip /><Legend />
                {["attempts", "passed", "applications", "shortlisted", "offers"].map((k, i) => <Bar key={k} dataKey={k} fill={COLORS[i]} radius={[4, 4, 0, 0]} />)}
              </BarChart>
            </ChartBox>
            <div className="grid gap-6 lg:grid-cols-2">
              <ChartBox title="Assessment score distribution" testid="chart-scores">
                <BarChart data={data.score_distribution}><CartesianGrid vertical={false} stroke="#eef0f4" /><XAxis dataKey="range" fontSize={11} /><YAxis fontSize={11} allowDecimals={false} /><Tooltip /><Bar dataKey="count" fill="#7c3aed" radius={[4, 4, 0, 0]} /></BarChart>
              </ChartBox>
              <ChartBox title="Application status" testid="chart-status">
                <PieChart><Pie data={data.status_breakdown} dataKey="count" nameKey="status" innerRadius={55} outerRadius={95}>{data.status_breakdown.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip /><Legend /></PieChart>
              </ChartBox>
            </div>
          </>
        )}
      </DataState>
    </div>
  );
}
