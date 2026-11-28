import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Plus, Trash2, Eye, Pencil, Send, ArrowLeft, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section, Field, StatusBadge, DataState, TableWrap, LoadingBlock, Spinner } from "@/components/app/common";
import { QuestionBody } from "@/pages/student/Assessment";
import { useApi, useFetch, errMsg, fmtDateTime, splitList } from "@/lib/api";

const TYPES = [["mcq", "Multiple choice"], ["msq", "Multiple select"], ["tf", "True / False"], ["short", "Short answer"], ["coding", "Coding (manual review)"]];
const CATS = ["Quantitative Aptitude", "Logical Reasoning", "Verbal Ability", "Technical Knowledge", "Programming", "Company-specific"];
const uid = () => Math.random().toString(36).slice(2, 8);
const newQ = () => ({ key: uid(), type: "mcq", category: "Technical Knowledge", text: "", marks: 1, options: [{ id: uid(), text: "" }, { id: uid(), text: "" }], correct: [], accepted: "" });
const toLocal = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

function QuestionEditor({ q, i, onChange, onRemove }) {
  const set = (patch) => onChange({ ...q, ...patch });
  const toggleCorrect = (id) => set({ correct: q.type === "msq" ? (q.correct.includes(id) ? q.correct.filter((x) => x !== id) : [...q.correct, id]) : [id] });
  return (
    <div className="pm-card p-5" data-testid={`question-editor-${i}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-xs text-slate-400">Q{i + 1}</span>
        <Select value={q.type} onValueChange={(v) => set({ type: v, correct: v === "tf" ? ["true"] : [] })}><SelectTrigger className="w-44" data-testid={`question-type-${i}`}><SelectValue /></SelectTrigger><SelectContent>{TYPES.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
        <Select value={q.category} onValueChange={(v) => set({ category: v })}><SelectTrigger className="w-52" data-testid={`question-category-${i}`}><SelectValue /></SelectTrigger><SelectContent>{CATS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
        <Input type="number" min="0.5" step="0.5" className="w-24" value={q.marks} onChange={(e) => set({ marks: e.target.value })} data-testid={`question-marks-${i}`} /><span className="text-xs text-muted-foreground">marks</span>
        <Button type="button" variant="ghost" size="icon" className="ml-auto text-red-600" onClick={onRemove} data-testid={`question-remove-${i}`}><Trash2 className="h-4 w-4" /></Button>
      </div>
      <Textarea className="mt-4" rows={2} placeholder="Question text" value={q.text} onChange={(e) => set({ text: e.target.value })} data-testid={`question-text-${i}`} />
      {(q.type === "mcq" || q.type === "msq") && (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-muted-foreground">Tick the correct option{q.type === "msq" ? "s" : ""}.</p>
          {q.options.map((o, oi) => (
            <div key={o.id} className="flex items-center gap-2">
              <Checkbox checked={q.correct.includes(o.id)} onCheckedChange={() => toggleCorrect(o.id)} data-testid={`question-${i}-correct-${oi}`} />
              <Input value={o.text} placeholder={`Option ${oi + 1}`} onChange={(e) => set({ options: q.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })} data-testid={`question-${i}-option-${oi}`} />
              <Button type="button" variant="ghost" size="icon" disabled={q.options.length <= 2} onClick={() => set({ options: q.options.filter((x) => x.id !== o.id), correct: q.correct.filter((x) => x !== o.id) })}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => set({ options: [...q.options, { id: uid(), text: "" }] })} data-testid={`question-${i}-add-option`}><Plus className="h-3.5 w-3.5" /> Option</Button>
        </div>
      )}
      {q.type === "tf" && (
        <div className="mt-4 flex gap-2">{["true", "false"].map((v) => <Button key={v} type="button" variant={q.correct[0] === v ? "default" : "outline"} size="sm" className={q.correct[0] === v ? "bg-[#0f1f4b]" : ""} onClick={() => set({ correct: [v] })} data-testid={`question-${i}-tf-${v}`}>{v === "true" ? "True" : "False"} is correct</Button>)}</div>
      )}
      {q.type === "short" && <div className="mt-4"><Field label="Accepted answers" hint="Comma separated; matching ignores case and extra spaces"><Input value={q.accepted} onChange={(e) => set({ accepted: e.target.value })} data-testid={`question-${i}-accepted`} /></Field></div>}
      {q.type === "coding" && <p className="mt-3 text-xs text-amber-700">Coding answers are stored for manual review and excluded from the auto score (judge integration can be added later).</p>}
    </div>
  );
}

export function AssessmentBuilder() {
  const { jobId } = useParams();
  const api = useApi();
  const [job, setJob] = useState(null);
  const [a, setA] = useState(null);
  const [qs, setQs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    Promise.all([api.get(`/company/jobs/${jobId}`), api.get(`/company/jobs/${jobId}/assessment`)]).then(([j, res]) => {
      setJob(j.data);
      const d = res.data;
      setA(d ? { ...d, start_at: toLocal(d.start_at), end_at: toLocal(d.end_at) } : { title: `${j.data.title} — Screening Test`, instructions: "", duration_min: 30, passing_pct: 60, negative_marking: false, negative_fraction: 0.25, attempt_limit: 1, start_at: "", end_at: "", status: "new" });
      setQs(d ? d.questions.map((q) => ({ ...q, key: q.id, accepted: (q.accepted_answers || []).join(", ") })) : [newQ()]);
    }).catch((e) => toast.error(errMsg(e)));
  }, [api, jobId]);
  if (!a) return <LoadingBlock rows={8} />;
  const set = (k) => (e) => setA({ ...a, [k]: e?.target ? e.target.value : e });
  const body = () => ({
    title: a.title, instructions: a.instructions, duration_min: Number(a.duration_min), passing_pct: Number(a.passing_pct), negative_marking: a.negative_marking,
    negative_fraction: Number(a.negative_fraction), attempt_limit: Number(a.attempt_limit), start_at: a.start_at ? new Date(a.start_at).toISOString() : null, end_at: a.end_at ? new Date(a.end_at).toISOString() : null,
    questions: qs.map((q) => ({ id: q.id, type: q.type, category: q.category, text: q.text, marks: Number(q.marks), options: q.options.filter((o) => o.text.trim()), correct: q.correct, accepted_answers: splitList(q.accepted) })),
  });
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/company/jobs/${jobId}/assessment`, body());
      setA({ ...a, ...data, start_at: toLocal(data.start_at), end_at: toLocal(data.end_at) });
      setQs(data.questions.map((q) => ({ ...q, key: q.id, accepted: (q.accepted_answers || []).join(", ") })));
      toast.success("Assessment saved as draft");
      return true;
    } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(false); }
  };
  const publish = async () => {
    if (!(await save())) return;
    try {
      await api.post(`/company/jobs/${jobId}/assessment/publish`);
      setA((x) => ({ ...x, status: "published" }));
      toast.success("Assessment published — you can now publish the job");
    } catch (e) { toast.error(errMsg(e)); }
  };
  const total = qs.filter((q) => q.type !== "coding").reduce((s, q) => s + Number(q.marks || 0), 0);
  return (
    <div className="space-y-6">
      <Link to="/company/jobs" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-[#0f1f4b]"><ArrowLeft className="h-4 w-4" /> Manage jobs</Link>
      <PageHeader title="Assessment builder" subtitle={job?.title}
        actions={<>
          <StatusBadge status={a.status === "new" ? "draft" : a.status} testid="assessment-status" />
          <Button variant="outline" onClick={() => setPreview(true)} data-testid="assessment-preview-button"><Eye className="h-4 w-4" /> Preview</Button>
          <Button variant="outline" disabled={busy} onClick={save} data-testid="assessment-save-button">{busy ? <Spinner /> : <Pencil className="h-4 w-4" />} Save draft</Button>
          <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={busy} onClick={publish} data-testid="assessment-publish-button"><Send className="h-4 w-4" /> Publish</Button>
        </>} />
      <Section title="Settings">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Assessment title"><Input value={a.title} onChange={set("title")} data-testid="assessment-title-input" /></Field>
          <Field label="Duration (minutes)"><Input type="number" value={a.duration_min} onChange={set("duration_min")} data-testid="assessment-duration-input" /></Field>
          <Field label="Passing percentage"><Input type="number" value={a.passing_pct} onChange={set("passing_pct")} data-testid="assessment-passing-input" /></Field>
          <Field label="Attempt limit"><Input type="number" min="1" value={a.attempt_limit} onChange={set("attempt_limit")} data-testid="assessment-attempts-input" /></Field>
          <Field label="Available from (optional)"><Input type="datetime-local" value={a.start_at} onChange={set("start_at")} data-testid="assessment-start-input" /></Field>
          <Field label="Available until (optional)"><Input type="datetime-local" value={a.end_at} onChange={set("end_at")} data-testid="assessment-end-input" /></Field>
          <label className="flex items-center gap-3 pt-6 text-sm"><Switch checked={a.negative_marking} onCheckedChange={set("negative_marking")} data-testid="assessment-negative-toggle" /> Negative marking</label>
          {a.negative_marking && <Field label="Deduction (fraction of marks)"><Input type="number" step="0.05" value={a.negative_fraction} onChange={set("negative_fraction")} data-testid="assessment-negative-fraction" /></Field>}
        </div>
        <div className="mt-4"><Field label="Instructions"><Textarea rows={3} value={a.instructions} onChange={set("instructions")} data-testid="assessment-instructions-input" /></Field></div>
        <p className="mt-4 text-sm text-slate-600">{qs.length} questions · <span data-testid="assessment-total-marks">{total}</span> auto-scored marks</p>
      </Section>
      <div className="space-y-4">
        {qs.map((q, i) => <QuestionEditor key={q.key} q={q} i={i} onChange={(nq) => setQs(qs.map((x) => (x.key === q.key ? nq : x)))} onRemove={() => setQs(qs.filter((x) => x.key !== q.key))} />)}
        <Button variant="outline" onClick={() => setQs([...qs, newQ()])} data-testid="assessment-add-question"><Plus className="h-4 w-4" /> Add question</Button>
      </div>
      <Sheet open={preview} onOpenChange={setPreview}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader><SheetTitle>Student preview</SheetTitle></SheetHeader>
          <div className="mt-6 space-y-6" data-testid="assessment-preview">
            {qs.map((q, i) => (
              <div key={q.key} className="border-b pb-5">
                <p className="text-xs text-muted-foreground">Q{i + 1} · {q.category} · {q.marks} mark(s)</p>
                <p className="mb-3 mt-1 font-medium text-[#0f1f4b]">{q.text || <em className="text-slate-400">No text</em>}</p>
                <QuestionBody q={{ ...q, options: q.type === "tf" ? [{ id: "true", text: "True" }, { id: "false", text: "False" }] : q.options }} disabled onChange={() => {}} />
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function MalpracticeNote({ t, onCleared }) {
  const api = useApi();
  const [src, setSrc] = useState(null);
  const [asking, setAsking] = useState(false);
  const clear = async () => {
    try {
      await api.post(`/company/attempts/${t.id}/malpractice/clear`);
      toast.success("Flag cleared. The student can retake the test.");
      onCleared();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const show = async () => {
    try {
      const res = await api.get(`/company/attempts/${t.id}/malpractice-photo`, { responseType: "blob" });
      setSrc(URL.createObjectURL(res.data));
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="mt-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800" data-testid="attempt-malpractice-note">
      <p className="flex items-center gap-1.5 font-medium"><ShieldAlert className="h-3.5 w-3.5" /> {t.malpractice_reason} · {fmtDateTime(t.malpractice_at)}</p>
      {t.malpractice_photo && !src && <Button variant="link" size="sm" className="h-auto p-0 text-xs text-red-800 underline" onClick={show} data-testid="attempt-malpractice-photo-button">View photo of the moment</Button>}
      {!t.malpractice_photo && <p className="mt-1">No photo was captured.</p>}
      {src && <img src={src} alt={`${t.student_name} when the test was stopped`} className="mt-2 w-full rounded-md" data-testid="attempt-malpractice-photo" />}
      {t.malpractice_cleared ? <p className="mt-2 font-medium text-slate-700" data-testid="attempt-flag-cleared">Flag cleared by {t.malpractice_cleared_by} on {fmtDateTime(t.malpractice_cleared_at)}. This attempt no longer counts.</p>
        : asking ? (
          <div className="mt-2 rounded-md bg-white p-2 text-slate-700" data-testid="attempt-clear-confirm">
            <p>Clear this flag? The attempt will stop counting and the student can retake the test.</p>
            <div className="mt-2 flex gap-2"><Button size="sm" className="h-7 bg-[#0f1f4b] text-xs" onClick={clear} data-testid="attempt-clear-flag-confirm">Yes, clear flag</Button><Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAsking(false)}>Cancel</Button></div>
          </div>
        ) : <Button variant="outline" size="sm" className="mt-2 h-7 text-xs" onClick={() => setAsking(true)} data-testid="attempt-clear-flag-button">Clear flag after review</Button>}
    </div>
  );
}

function AttemptsSheet({ a, onClose }) {
  const { data, loading, error, reload } = useFetch(a ? `/company/assessments/${a.id}/attempts` : null, [a?.id]);
  return (
    <Sheet open={!!a} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader><SheetTitle>{a?.title}</SheetTitle></SheetHeader>
        <div className="mt-6"><DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No attempts yet">
          <div className="divide-y rounded-lg border">{data?.map((t) => (
            <div key={t.id} className="px-4 py-2.5 text-sm" data-testid="company-attempt-row">
              <div className="flex items-center justify-between"><span>{t.student_name}<span className="block text-xs text-muted-foreground">#{t.attempt_no} · {fmtDateTime(t.submitted_at || t.started_at)}</span></span><span className="flex items-center gap-2 tabular-nums">{t.pct ?? "—"}% <StatusBadge status={t.malpractice_cleared ? "flag_cleared" : t.malpractice ? "malpractice" : t.status === "submitted" ? (t.passed ? "passed" : "failed") : t.status} /></span></div>
              {t.malpractice && <MalpracticeNote t={t} onCleared={reload} />}
            </div>
          ))}</div>
        </DataState></div>
      </SheetContent>
    </Sheet>
  );
}

export function CompanyAssessments() {
  const { data, loading, error } = useFetch("/company/assessments");
  const [sel, setSel] = useState(null);
  return (
    <div>
      <PageHeader title="Assessments" subtitle="Every job's screening test and how candidates performed." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No assessments yet" emptyText="Create a job with a mandatory assessment to get started.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Assessment</TableHead><TableHead>Questions</TableHead><TableHead>Duration</TableHead><TableHead>Pass mark</TableHead><TableHead>Attempts</TableHead><TableHead>Passed</TableHead><TableHead>Malpractice</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {data?.map((a) => (
                <TableRow key={a.id} data-testid="company-assessment-row">
                  <TableCell><p className="font-medium">{a.title}</p><p className="text-xs text-muted-foreground">{a.job_title}</p></TableCell>
                  <TableCell>{a.num_questions}</TableCell><TableCell>{a.duration_min} min</TableCell><TableCell>{a.passing_pct}%</TableCell>
                  <TableCell className="tabular-nums">{a.attempts}</TableCell><TableCell className="tabular-nums">{a.passed} {a.attempts ? `(${Math.round((a.passed / a.attempts) * 100)}%)` : ""}</TableCell>
                  <TableCell className={`tabular-nums ${a.flagged ? "font-medium text-red-700" : ""}`} data-testid="assessment-flagged-count">{a.flagged}</TableCell>
                  <TableCell><StatusBadge status={a.status} /></TableCell>
                  <TableCell className="whitespace-nowrap"><Button variant="ghost" size="sm" onClick={() => setSel(a)} data-testid="assessment-view-attempts">Results</Button><Button asChild variant="ghost" size="sm"><Link to={`/company/jobs/${a.job_id}/assessment`}>Edit</Link></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
      <AttemptsSheet a={sel} onClose={() => setSel(null)} />
    </div>
  );
}
