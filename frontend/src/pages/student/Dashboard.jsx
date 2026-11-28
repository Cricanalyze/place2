import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Briefcase, CheckCircle2, ClipboardCheck, FileText, CalendarClock, Award, User } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, StatCard, StatGrid, Section, StatusBadge, DataState, TableWrap, LoadingBlock, ErrorBox } from "@/components/app/common";
import { useFetch, fmtDate, fmtDateTime } from "@/lib/api";
import { CareerCards } from "@/pages/student/career/CareerHome";

export function StudentDashboard() {
  const { data, loading, error } = useFetch("/student/dashboard");
  if (loading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Your placement journey" subtitle="Eligible jobs, assessments and applications at a glance." />
      <div className="pm-card p-5" data-testid="student-profile-completion">
        <div className="flex items-center justify-between text-sm"><span className="font-medium text-[#0f1f4b]">Profile completion</span><span className="tabular-nums">{data.profile_completion}%</span></div>
        <Progress value={data.profile_completion} className="mt-3 h-2" />
        {data.profile_completion < 100 && <Link to="/student/profile" className="mt-2 inline-block text-xs text-[#2563eb] hover:underline">Complete your profile →</Link>}
      </div>
      <StatGrid>
        <StatCard label="Available jobs" value={data.available_jobs} icon={Briefcase} testid="stat-available-jobs" />
        <StatCard label="Eligible jobs" value={data.eligible_jobs} icon={CheckCircle2} testid="stat-eligible-jobs" />
        <StatCard label="Assessments completed" value={data.assessments_completed} icon={ClipboardCheck} testid="stat-assessments" />
        <StatCard label="Applications" value={data.applications} icon={FileText} testid="stat-applications" />
        <StatCard label="Interviews scheduled" value={data.interviews} icon={CalendarClock} testid="stat-interviews" />
        <StatCard label="Offers received" value={data.offers} icon={Award} testid="stat-offers" />
      </StatGrid>
      <CareerCards />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Recent applications" actions={<Link to="/student/applications" className="text-xs text-[#2563eb]">View all</Link>}>
          {data.recent_applications.length === 0 ? <p className="text-sm text-muted-foreground">No applications yet. <Link className="text-[#2563eb]" to="/student/jobs">Browse jobs</Link></p> :
            data.recent_applications.map((a) => (
              <div key={a.id} className="flex items-center justify-between border-b py-2.5 text-sm last:border-0"><span><span className="font-medium">{a.job_title}</span><span className="block text-xs text-muted-foreground">{a.company_name}</span></span><StatusBadge status={a.status} /></div>
            ))}
        </Section>
        <Section title="Upcoming interviews">
          {data.upcoming_interviews.length === 0 ? <p className="text-sm text-muted-foreground">No interviews scheduled.</p> :
            data.upcoming_interviews.map((i) => (
              <div key={i.id} className="border-b py-2.5 text-sm last:border-0"><p className="font-medium">{i.job_title} · {i.round}</p><p className="text-xs text-muted-foreground">{fmtDate(i.date)} at {i.time} · {i.mode}</p></div>
            ))}
        </Section>
      </div>
    </div>
  );
}

export function MyAssessments() {
  const { data, loading, error } = useFetch("/student/attempts");
  return (
    <div>
      <PageHeader title="My Assessments" subtitle="Every attempt, its score and result — calculated on the server." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No assessments yet" emptyText="Open an eligible job and take its assessment to unlock applying.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Assessment</TableHead><TableHead>Job</TableHead><TableHead>Attempt</TableHead><TableHead>Score</TableHead><TableHead>Result</TableHead><TableHead>Submitted</TableHead></TableRow></TableHeader>
            <TableBody>
              {data?.map((a) => (
                <TableRow key={a.id} data-testid="attempt-row">
                  <TableCell className="font-medium">{a.assessment_title}</TableCell>
                  <TableCell><Link className="text-[#2563eb] hover:underline" to={`/student/jobs/${a.job_id}`}>{a.job_title}</Link></TableCell>
                  <TableCell>#{a.attempt_no}</TableCell>
                  <TableCell className="tabular-nums">{a.status === "submitted" ? `${a.score}/${a.total} (${a.pct}%)` : "—"}</TableCell>
                  <TableCell><StatusBadge status={a.malpractice_cleared ? "flag_cleared" : a.malpractice ? "malpractice" : a.status === "submitted" ? (a.passed ? "passed" : "failed") : a.status} /></TableCell>
                  <TableCell>{fmtDateTime(a.submitted_at)}{a.auto_submitted && <span className="ml-1 text-xs text-amber-600">(auto)</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export function MyApplications() {
  const { data, loading, error, reload } = useFetch("/student/applications");
  useEffect(() => {
    const t = setInterval(reload, 20000);
    return () => clearInterval(t);
  }, [reload]);
  return (
    <div>
      <PageHeader title="My Applications" subtitle="Status updates refresh automatically." />
      <DataState loading={loading && !data} error={error} empty={!data?.length} emptyTitle="No applications yet" emptyText="Pass a job's assessment to unlock Apply Now.">
        <div className="space-y-3">
          {data?.map((a) => (
            <div key={a.id} className="pm-card p-5" data-testid="application-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link to={`/student/jobs/${a.job_id}`} className="font-semibold text-[#0f1f4b] hover:underline">{a.job_title}</Link>
                  <p className="text-sm text-muted-foreground">{a.company_name} · Applied {fmtDate(a.created_at)}{a.score_pct != null && ` · Assessment ${a.score_pct}%`}</p>
                </div>
                <StatusBadge status={a.status} testid="application-status" />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {a.history.map((h, i) => <span key={i} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] capitalize text-slate-600">{h.status.replace(/_/g, " ")} · {fmtDate(h.at)}</span>)}
              </div>
              {a.offer && (
                <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900" data-testid="offer-details">
                  <p className="font-semibold">Offer: ₹{a.offer.package_lpa} LPA</p>
                  <p>{a.offer.location} {a.offer.joining_date && `· Joining ${fmtDate(a.offer.joining_date)}`}</p>
                  {a.offer.message && <p className="mt-1">{a.offer.message}</p>}
                </div>
              )}
            </div>
          ))}
        </div>
      </DataState>
    </div>
  );
}

export function MyInterviews() {
  const { data, loading, error } = useFetch("/student/interviews");
  return (
    <div>
      <PageHeader title="Interviews" subtitle="Your scheduled and past interview rounds." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No interviews yet" emptyText="Recruiters schedule interviews after shortlisting you.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Company</TableHead><TableHead>Round</TableHead><TableHead>Date & time</TableHead><TableHead>Mode</TableHead><TableHead>Link / venue</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {data?.map((i) => (
                <TableRow key={i.id} data-testid="interview-row">
                  <TableCell className="font-medium">{i.job_title}</TableCell><TableCell>{i.company_name}</TableCell><TableCell>{i.round}</TableCell>
                  <TableCell>{fmtDate(i.date)} · {i.time}</TableCell><TableCell>{i.mode}</TableCell>
                  <TableCell className="max-w-[200px] truncate">{/^https?:/.test(i.location) ? <a href={i.location} target="_blank" rel="noreferrer" className="text-[#2563eb]">Join link</a> : i.location || "—"}</TableCell>
                  <TableCell><StatusBadge status={i.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export const ProfileIcon = User;
