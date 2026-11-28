import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { MapPin, Search, Lock, CheckCircle2, XCircle, Clock, ClipboardCheck, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, Section, StatusBadge, DataState, LoadingBlock, ErrorBox, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, lpa } from "@/lib/api";

export function StudentJobs() {
  const [q, setQ] = useState("");
  const [eligible, setEligible] = useState(false);
  const { data, loading, error } = useFetch(`/student/jobs?q=${encodeURIComponent(q)}&eligible_only=${eligible}`, [q, eligible]);
  return (
    <div>
      <PageHeader title="Browse Jobs" subtitle="Eligibility is checked against your profile." />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input className="pl-9" placeholder="Search by title or skill" value={q} onChange={(e) => setQ(e.target.value)} data-testid="jobs-search-input" /></div>
        <label className="flex items-center gap-2 text-sm"><Switch checked={eligible} onCheckedChange={setEligible} data-testid="jobs-eligible-toggle" /> Eligible only</label>
      </div>
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No jobs found" emptyText="New openings will appear here when companies publish them.">
        <div className="grid gap-4 md:grid-cols-2">
          {data?.map((j) => (
            <Link key={j.id} to={`/student/jobs/${j.id}`} className="pm-card pm-lift block p-5" data-testid="job-card">
              <div className="flex items-start justify-between gap-3">
                <div><p className="font-semibold text-[#0f1f4b]">{j.title}</p><p className="text-sm text-muted-foreground">{j.company?.name}</p></div>
                {j.applied ? <StatusBadge status="applied" /> : j.eligible ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Eligible</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Not eligible</span>}
              </div>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{j.location} · {j.work_mode}</span>
                <span>{lpa(j.salary_min, j.salary_max)}</span><span>{j.job_type}</span><span>Apply by {fmtDate(j.deadline)}</span>
              </div>
              {j.assessment_required && <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-[#7c3aed]"><ClipboardCheck className="h-3.5 w-3.5" /> Assessment required to apply</p>}
            </Link>
          ))}
        </div>
      </DataState>
    </div>
  );
}

const Info = ({ k, v }) => <div><p className="text-xs uppercase tracking-wider text-muted-foreground">{k}</p><p className="mt-0.5 text-sm font-medium text-[#0f1f4b]">{v || "—"}</p></div>;

function GatePanel({ d, onStart, onApply, busy }) {
  const { eligibility, assessment, attempts, passed, application, attempts_left, in_progress_attempt } = d;
  if (application) return <div className="space-y-2" data-testid="gate-applied"><p className="flex items-center gap-2 font-medium text-emerald-700"><CheckCircle2 className="h-5 w-5" /> Application submitted</p><StatusBadge status={application.status} /></div>;
  if (!eligibility.eligible) return (
    <div data-testid="gate-ineligible">
      <p className="flex items-center gap-2 font-medium text-red-700"><XCircle className="h-5 w-5" /> You're not eligible</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">{eligibility.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
    </div>
  );
  if (!assessment || passed) return (
    <div className="space-y-3">
      {passed && <p className="flex items-center gap-2 font-medium text-emerald-700" data-testid="gate-passed"><CheckCircle2 className="h-5 w-5" /> Assessment passed — Apply unlocked</p>}
      <Button className="w-full bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={busy} onClick={onApply} data-testid="apply-now-button">{busy && <Spinner />} Apply Now</Button>
    </div>
  );
  const last = attempts[attempts.length - 1];
  const failed = last?.status === "submitted" && !last.passed;
  return (
    <div className="space-y-3">
      {failed && <p className="flex items-center gap-2 font-medium text-red-700" data-testid="gate-failed"><XCircle className="h-5 w-5" /> {last.malpractice_cleared ? "The company cleared the malpractice flag. That attempt no longer counts." : last.malpractice ? `Stopped for malpractice: ${last.malpractice_reason}` : `Assessment Failed (${last.pct}%)`}</p>}
      <p className="flex items-center gap-2 text-sm text-slate-600"><Lock className="h-4 w-4" /> Pass the assessment to unlock Apply Now</p>
      {assessment.unavailable_reason ? <p className="text-sm text-amber-700" data-testid="gate-unavailable">{assessment.unavailable_reason}</p>
        : in_progress_attempt ? <Button className="w-full bg-[#0f1f4b]" onClick={onStart} data-testid="resume-assessment-button">Resume assessment</Button>
        : attempts_left > 0 ? <Button className="w-full bg-[#0f1f4b]" onClick={onStart} data-testid="take-assessment-button">{failed ? "Retake assessment" : "Take Assessment"}</Button>
        : <p className="text-sm text-red-600" data-testid="gate-no-attempts">No attempts left.</p>}
      <Button className="w-full" variant="outline" disabled data-testid="apply-now-locked">Apply Now (locked)</Button>
      <p className="text-xs text-muted-foreground">{attempts_left} attempt(s) left</p>
    </div>
  );
}

export function StudentJobDetail() {
  const { id } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch(`/student/jobs/${id}`);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  if (loading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorBox error={error} />;
  const { job, assessment } = data;
  const apply = async () => {
    setBusy(true);
    try {
      await api.post(`/student/jobs/${id}/apply`);
      toast.success("Application submitted");
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Link to="/student/jobs" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-[#0f1f4b]"><ArrowLeft className="h-4 w-4" /> All jobs</Link>
      <PageHeader title={job.title} subtitle={`${job.company?.name} · ${job.location} · ${job.work_mode}`} actions={<StatusBadge status={job.status} />} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Section title="Overview">
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
              <Info k="Package" v={lpa(job.salary_min, job.salary_max)} /><Info k="Job type" v={job.job_type} /><Info k="Employment" v={job.employment_type} />
              <Info k="Openings" v={job.openings} /><Info k="Deadline" v={fmtDate(job.deadline)} /><Info k="Industry" v={job.company?.industry} />
            </div>
            <p className="mt-6 whitespace-pre-line text-sm leading-relaxed text-slate-700" data-testid="job-description">{job.description}</p>
            {job.skills?.length > 0 && <div className="mt-5 flex flex-wrap gap-2">{job.skills.map((s) => <span key={s} className="rounded-md bg-slate-100 px-2 py-1 text-xs">{s}</span>)}</div>}
          </Section>
          <Section title="Eligibility criteria">
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
              <Info k="Courses" v={job.eligible_courses?.join(", ") || "Any"} /><Info k="Branches" v={job.eligible_branches?.join(", ") || "Any"} />
              <Info k="Min CGPA" v={job.min_cgpa || "None"} /><Info k="Max backlogs" v={job.max_backlogs} /><Info k="Batch" v={job.graduation_years?.join(", ") || "Any"} />
            </div>
          </Section>
          {assessment && (
            <Section title="Assessment">
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
                <Info k="Title" v={assessment.title} /><Info k="Duration" v={`${assessment.duration_min} min`} /><Info k="Questions" v={assessment.num_questions} />
                <Info k="Total marks" v={assessment.total_marks} /><Info k="Pass mark" v={`${assessment.passing_pct}%`} /><Info k="Negative marking" v={assessment.negative_marking ? `Yes (−${assessment.negative_fraction * 100}%)` : "No"} />
              </div>
              {data.attempts.length > 0 && (
                <div className="mt-5 divide-y rounded-lg border">
                  {data.attempts.map((a) => <div key={a.id} className="flex items-center justify-between px-4 py-2.5 text-sm" data-testid="job-attempt-row"><span>Attempt #{a.attempt_no}</span><span className="flex items-center gap-3 tabular-nums">{a.status === "submitted" ? `${a.pct}%` : <Clock className="h-4 w-4" />}<StatusBadge status={a.malpractice_cleared ? "flag_cleared" : a.malpractice ? "malpractice" : a.status === "submitted" ? (a.passed ? "passed" : "failed") : a.status} /></span></div>)}
                </div>
              )}
            </Section>
          )}
        </div>
        <div className="pm-card h-fit p-5 lg:sticky lg:top-24" data-testid="gate-panel"><GatePanel d={data} busy={busy} onApply={apply} onStart={() => (data.in_progress_attempt ? navigate(`/assessment/${assessment.id}`) : setRules(true))} /></div>
      </div>
      <Dialog open={rules} onOpenChange={setRules}>
        <DialogContent>
          <DialogHeader><DialogTitle>{assessment?.title}</DialogTitle><DialogDescription>Read the instructions before you start.</DialogDescription></DialogHeader>
          <div className="space-y-3 text-sm text-slate-700">
            {assessment?.instructions && <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3">{assessment.instructions}</p>}
            <ul className="list-disc space-y-1 pl-5">
              <li>{assessment?.num_questions} questions · {assessment?.duration_min} minutes · pass mark {assessment?.passing_pct}%</li>
              <li>The timer runs on the server and continues even if you close the page.</li>
              <li>The test auto-submits when the time runs out.</li>
              <li>Your camera and microphone must stay on. Without them the test cannot start.</li>
              <li>Your face is checked against your profile photo before the test starts.</li>
              <li>A second person or a phone in view, looking away, leaving the frame or any voice stops the test as malpractice.</li>
              <li>The test runs in full screen. Switching tabs or leaving full screen also stops it.</li>
              {assessment?.negative_marking && <li>Wrong answers deduct {assessment.negative_fraction * 100}% of the question's marks.</li>}
              <li>You have {data.attempts_left} attempt(s) left.</li>
            </ul>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setRules(false)}>Cancel</Button><Button className="bg-[#0f1f4b]" onClick={() => navigate(`/assessment/${assessment.id}`)} data-testid="start-assessment-confirm">Start assessment</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
