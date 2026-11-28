import { useState } from "react";
import { toast } from "sonner";
import { FileText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section, Field, StatusBadge, DataState, TableWrap, LoadingBlock, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, downloadFile } from "@/lib/api";

export const APP_STATUSES = ["applied", "under_review", "shortlisted", "interview_scheduled", "interview_completed", "selected", "offered", "hired", "rejected"];
const label = (s) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

function StatusForm({ app, onDone }) {
  const api = useApi();
  const [status, setStatus] = useState(app.status);
  const [note, setNote] = useState("");
  const [offer, setOffer] = useState({ package_lpa: "", joining_date: "", location: "", message: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/company/applications/${app.id}/status`, { status, note, offer: status === "offered" ? { ...offer, package_lpa: Number(offer.package_lpa) } : null });
      toast.success("Status updated");
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <Select value={status} onValueChange={setStatus}><SelectTrigger data-testid="applicant-status-select"><SelectValue /></SelectTrigger><SelectContent>{APP_STATUSES.map((s) => <SelectItem key={s} value={s}>{label(s)}</SelectItem>)}</SelectContent></Select>
      {status === "offered" && (
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-emerald-50/60 p-3">
          <Field label="Package (LPA)"><Input type="number" step="0.1" value={offer.package_lpa} onChange={(e) => setOffer({ ...offer, package_lpa: e.target.value })} data-testid="offer-package-input" /></Field>
          <Field label="Joining date"><Input type="date" value={offer.joining_date} onChange={(e) => setOffer({ ...offer, joining_date: e.target.value })} data-testid="offer-joining-input" /></Field>
          <div className="col-span-2"><Field label="Location"><Input value={offer.location} onChange={(e) => setOffer({ ...offer, location: e.target.value })} data-testid="offer-location-input" /></Field></div>
          <div className="col-span-2"><Field label="Offer message"><Textarea rows={2} value={offer.message} onChange={(e) => setOffer({ ...offer, message: e.target.value })} data-testid="offer-message-input" /></Field></div>
        </div>
      )}
      <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} data-testid="applicant-status-note" />
      <Button className="w-full bg-[#0f1f4b]" disabled={busy} onClick={save} data-testid="applicant-status-save">{busy && <Spinner />} Update status</Button>
    </div>
  );
}

function ScheduleForm({ app, onDone }) {
  const api = useApi();
  const [f, setF] = useState({ round: "Technical", date: "", time: "10:00", mode: "Online", location: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post("/company/interviews", { ...f, application_id: app.id });
      toast.success("Interview scheduled");
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const sel = (k, opts) => <Select value={f[k]} onValueChange={(v) => setF({ ...f, [k]: v })}><SelectTrigger data-testid={`schedule-${k}-select`}><SelectValue /></SelectTrigger><SelectContent>{opts.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select>;
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Round">{sel("round", ["Aptitude", "Technical", "HR", "Final"])}</Field>
      <Field label="Mode">{sel("mode", ["Online", "In-person", "Telephonic"])}</Field>
      <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} data-testid="schedule-date-input" /></Field>
      <Field label="Time"><Input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} data-testid="schedule-time-input" /></Field>
      <div className="col-span-2"><Field label="Meeting link or venue"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} data-testid="schedule-location-input" /></Field></div>
      <Button className="col-span-2 bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={busy || !f.date} onClick={save} data-testid="schedule-submit">{busy && <Spinner />} Schedule interview</Button>
    </div>
  );
}

function ApplicantSheet({ appId, onClose, onChanged }) {
  const api = useApi();
  const { data, loading, reload } = useFetch(appId ? `/company/applicants/${appId}` : null, [appId]);
  const done = () => { reload(); onChanged(); };
  const s = data?.student;
  return (
    <Sheet open={!!appId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" data-testid="applicant-sheet">
        {loading || !data ? <LoadingBlock /> : (
          <div className="space-y-5">
            <SheetHeader><SheetTitle>{s.name}</SheetTitle><p className="text-sm text-muted-foreground">{data.college?.name} · {s.department} · {s.course} {s.graduation_year}</p></SheetHeader>
            <div className="flex flex-wrap items-center gap-3"><StatusBadge status={data.application.status} testid="applicant-sheet-status" /><span className="text-sm">Assessment: <b className="tabular-nums">{data.application.score_pct ?? "—"}%</b></span><span className="text-sm">CGPA <b>{s.cgpa}</b> · Backlogs <b>{s.backlogs}</b></span>{s.verified && <span className="text-xs text-emerald-700">College verified</span>}</div>
            <Section title="Profile">
              <div className="space-y-2 text-sm">
                <p><span className="text-muted-foreground">Email:</span> {s.email} · <span className="text-muted-foreground">Phone:</span> {s.phone || "—"}</p>
                <p><span className="text-muted-foreground">Skills:</span> {s.skills?.join(", ") || "—"}</p>
                {["projects", "internships", "certifications"].map((k) => s[k] && <p key={k} className="whitespace-pre-line"><span className="capitalize text-muted-foreground">{k}:</span> {s[k]}</p>)}
                <p className="flex gap-4">{s.linkedin && <a className="text-[#2563eb]" href={s.linkedin} target="_blank" rel="noreferrer">LinkedIn</a>}{s.github && <a className="text-[#2563eb]" href={s.github} target="_blank" rel="noreferrer">GitHub</a>}</p>
                {s.resume ? <Button variant="outline" size="sm" onClick={() => downloadFile(api, `/files/resume/${s.id}`, s.resume.filename, true).catch((e) => toast.error(errMsg(e)))} data-testid="applicant-resume-button"><FileText className="h-4 w-4" /> View resume</Button> : <p className="text-muted-foreground">No resume uploaded</p>}
              </div>
            </Section>
            <Section title="Update status"><StatusForm key={data.application.status} app={data.application} onDone={done} /></Section>
            <Section title="Schedule interview"><ScheduleForm app={data.application} onDone={done} /></Section>
            {data.interviews.length > 0 && <Section title="Interviews">{data.interviews.map((i) => <div key={i.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0"><span>{i.round} · {fmtDate(i.date)} {i.time}{i.feedback && <span className="block text-xs text-muted-foreground">{i.feedback}</span>}</span><StatusBadge status={i.status} /></div>)}</Section>}
            {data.offer && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Offer sent: ₹{data.offer.package_lpa} LPA</p>}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function Applicants({ preset = "" }) {
  const [f, setF] = useState({ job_id: "", status: preset, min_score: "", q: "" });
  const jobs = useFetch("/company/jobs");
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, loading, error, reload } = useFetch(`/company/applicants?${qs}`, [qs]);
  const [sel, setSel] = useState(null);
  const shortlist = preset !== "";
  return (
    <div>
      <PageHeader title={shortlist ? "Shortlisted Candidates" : "Applicants"} subtitle="Only students who passed the assessment can appear here." />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input className="pl-9" placeholder="Search name" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} data-testid="applicants-search" /></div>
        <Select value={f.job_id || "all"} onValueChange={(v) => setF({ ...f, job_id: v === "all" ? "" : v })}><SelectTrigger data-testid="applicants-job-filter"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All jobs</SelectItem>{(jobs.data || []).map((j) => <SelectItem key={j.id} value={j.id}>{j.title}</SelectItem>)}</SelectContent></Select>
        {!shortlist && <Select value={f.status || "all"} onValueChange={(v) => setF({ ...f, status: v === "all" ? "" : v })}><SelectTrigger data-testid="applicants-status-filter"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{APP_STATUSES.map((s) => <SelectItem key={s} value={s}>{label(s)}</SelectItem>)}</SelectContent></Select>}
        <Input type="number" placeholder="Min assessment score %" value={f.min_score} onChange={(e) => setF({ ...f, min_score: e.target.value })} data-testid="applicants-min-score" />
      </div>
      <DataState loading={loading && !data} error={error} empty={!data?.length} emptyTitle="No candidates match" emptyText="Candidates appear once they pass your assessment and apply.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Candidate</TableHead><TableHead>Job</TableHead><TableHead>College</TableHead><TableHead>CGPA</TableHead><TableHead>Score</TableHead><TableHead>Status</TableHead><TableHead>Applied</TableHead></TableRow></TableHeader>
            <TableBody>
              {data?.map((a) => (
                <TableRow key={a.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSel(a.id)} data-testid="applicant-row">
                  <TableCell><p className="font-medium">{a.student_name}</p><p className="text-xs text-muted-foreground">{a.department}</p></TableCell>
                  <TableCell>{a.job_title}</TableCell><TableCell className="max-w-[180px] truncate">{a.college_name}</TableCell><TableCell>{a.cgpa}</TableCell>
                  <TableCell className="font-medium tabular-nums">{a.score_pct ?? "—"}{a.score_pct != null && "%"}</TableCell>
                  <TableCell><StatusBadge status={a.status} /></TableCell><TableCell>{fmtDate(a.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
      <ApplicantSheet appId={sel} onClose={() => setSel(null)} onChanged={reload} />
    </div>
  );
}

export const Shortlisted = () => <Applicants preset="shortlisted,interview_scheduled,interview_completed,selected" />;

function FeedbackDialog({ iv, onClose, onSaved }) {
  const api = useApi();
  const [f, setF] = useState(null);
  const cur = f || (iv && { status: iv.status === "scheduled" ? "completed" : iv.status, feedback: iv.feedback || "", rating: iv.rating || 3, result: iv.result || "pass" });
  const save = async () => {
    try {
      await api.patch(`/company/interviews/${iv.id}`, { ...cur, rating: Number(cur.rating) });
      toast.success("Interview updated");
      setF(null);
      onSaved();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const sel = (k, opts) => <Select value={String(cur[k])} onValueChange={(v) => setF({ ...cur, [k]: v })}><SelectTrigger data-testid={`feedback-${k}-select`}><SelectValue /></SelectTrigger><SelectContent>{opts.map((o) => <SelectItem key={o} value={String(o)}>{String(o).replace("_", " ")}</SelectItem>)}</SelectContent></Select>;
  return (
    <Dialog open={!!iv} onOpenChange={(o) => { if (!o) { setF(null); onClose(); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{iv?.student_name} · {iv?.round} round</DialogTitle></DialogHeader>
        {cur && <div className="grid grid-cols-3 gap-3">
          <Field label="Status">{sel("status", ["scheduled", "completed", "cancelled", "no_show"])}</Field>
          <Field label="Result">{sel("result", ["pass", "fail", "hold"])}</Field>
          <Field label="Rating">{sel("rating", [1, 2, 3, 4, 5])}</Field>
          <div className="col-span-3"><Field label="Feedback"><Textarea rows={4} value={cur.feedback} onChange={(e) => setF({ ...cur, feedback: e.target.value })} data-testid="feedback-text-input" /></Field></div>
        </div>}
        <DialogFooter><Button className="bg-[#0f1f4b]" onClick={save} data-testid="feedback-save">Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CompanyInterviews() {
  const { data, loading, error, reload } = useFetch("/company/interviews");
  const [sel, setSel] = useState(null);
  return (
    <div>
      <PageHeader title="Interviews" subtitle="Schedule rounds from the Applicants page; record feedback here." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No interviews scheduled" emptyText="Open an applicant to schedule an interview round.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Candidate</TableHead><TableHead>Job</TableHead><TableHead>Round</TableHead><TableHead>When</TableHead><TableHead>Mode</TableHead><TableHead>Status</TableHead><TableHead>Result</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {data?.map((i) => (
                <TableRow key={i.id} data-testid="company-interview-row">
                  <TableCell className="font-medium">{i.student_name}</TableCell><TableCell>{i.job_title}</TableCell><TableCell>{i.round}</TableCell>
                  <TableCell>{fmtDate(i.date)} {i.time}</TableCell><TableCell>{i.mode}</TableCell><TableCell><StatusBadge status={i.status} /></TableCell>
                  <TableCell className="capitalize">{i.result || "—"}{i.rating ? ` · ${i.rating}/5` : ""}</TableCell>
                  <TableCell><Button size="sm" variant="outline" onClick={() => setSel(i)} data-testid="interview-feedback-button">Feedback</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
      <FeedbackDialog iv={sel} onClose={() => setSel(null)} onSaved={() => { setSel(null); reload(); }} />
    </div>
  );
}
