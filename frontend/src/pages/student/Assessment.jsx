import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Flag, ChevronLeft, ChevronRight, Timer, CheckCircle2, XCircle, ShieldAlert } from "lucide-react";
import { ProctorGate, ProctorTile } from "@/pages/student/Proctor";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Logo, LoadingBlock, ErrorBox, Spinner } from "@/components/app/common";
import { useApi, errMsg, useFetch } from "@/lib/api";

const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function QuestionBody({ q, value, onChange, disabled }) {
  if (q.type === "short") return <Input value={value || ""} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="Type your answer" data-testid="answer-short-input" />;
  if (q.type === "coding") return (
    <div>
      <Textarea rows={10} className="font-mono text-sm" value={value || ""} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="// Write your solution" data-testid="answer-code-input" />
      <p className="mt-2 text-xs text-muted-foreground">Coding answers are saved for recruiter review and are not auto-scored.</p>
    </div>
  );
  const multi = q.type === "msq";
  const sel = multi ? value || [] : value;
  return (
    <div className="space-y-2.5">
      {multi && <p className="text-xs text-muted-foreground">Select all that apply.</p>}
      {q.options.map((o) => {
        const on = multi ? sel.includes(o.id) : sel === o.id;
        return (
          <button key={o.id} type="button" disabled={disabled} data-testid={`option-${o.id}`}
            onClick={() => onChange(multi ? (on ? sel.filter((x) => x !== o.id) : [...sel, o.id]) : o.id)}
            className={`flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors ${on ? "border-[#7c3aed] bg-violet-50" : "hover:bg-slate-50"}`}>
            {multi ? <Checkbox checked={on} className="pointer-events-none" /> : <span className={`h-4 w-4 rounded-full border-2 ${on ? "border-[#7c3aed] bg-[#7c3aed] shadow-[inset_0_0_0_2px_white]" : "border-slate-300"}`} />}
            {o.text}
          </button>
        );
      })}
    </div>
  );
}

const answered = (v) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);

export function TakeAssessment() {
  const { id } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [answers, setAnswers] = useState({});
  const [marked, setMarked] = useState([]);
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const offset = useRef(0);
  const latest = useRef({ answers: {}, marked: [] });
  const done = useRef(false);
  const started = useRef(false);
  const [proctor, setProctor] = useState(null);
  const [stopped, setStopped] = useState(null);
  const onFlag = useRef(null);
  latest.current = { answers, marked };

  useEffect(() => {
    if (!proctor || started.current) return;
    started.current = true;
    proctor.snapshot().then((photo) => {
      const body = new FormData();
      body.append("photo", photo, "me.jpg");
      return api.post(`/student/assessments/${id}/start`, body);
    }).then(({ data }) => {
      offset.current = new Date(data.server_now).getTime() - Date.now();
      setState(data);
      setAnswers(data.answers || {});
      setMarked(data.marked || []);
    }).catch((e) => {
      proctor.stop();
      setError(errMsg(e));
    });
  }, [api, id, proctor]);

  useEffect(() => () => proctor?.stop(), [proctor]);

  onFlag.current = async (reason, photo) => {
    if (done.current || !state) return;
    done.current = true;
    setStopped("Saving your result…");
    const body = new FormData();
    body.append("reason", reason);
    body.append("answers", JSON.stringify(latest.current.answers));
    if (photo) body.append("photo", photo, "moment.jpg");
    for (let tries = 1; ; tries += 1) {
      try {
        const { data } = await api.post(`/student/attempts/${state.attempt.id}/malpractice`, body);
        navigate(`/student/attempts/${data.id}`, { replace: true });
        return;
      } catch (e) {
        if (tries === 5) {
          setStopped(`The result could not be saved: ${errMsg(e)}`);
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };

  useEffect(() => {
    if (state && proctor) proctor.arm((reason, photo) => onFlag.current(reason, photo));
  }, [state, proctor]);

  const submit = useCallback(async (auto = false) => {
    if (done.current || !state) return;
    done.current = true;
    setSubmitting(true);
    try {
      const { data } = await api.post(`/student/attempts/${state.attempt.id}/submit`, latest.current);
      if (auto) toast.info("Time's up — your assessment was submitted automatically");
      navigate(`/student/attempts/${data.id}`, { replace: true });
    } catch (e) {
      done.current = false;
      setSubmitting(false);
      toast.error(errMsg(e));
    }
  }, [api, state, navigate]);

  useEffect(() => {
    if (!state) return undefined;
    const deadline = new Date(state.attempt.deadline_at).getTime();
    const tick = () => {
      const s = Math.max(0, Math.round((deadline - (Date.now() + offset.current)) / 1000));
      setLeft(s);
      if (s === 0) submit(true);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [state, submit]);

  useEffect(() => {
    if (!state) return undefined;
    const t = setInterval(() => {
      if (!done.current) api.post(`/student/attempts/${state.attempt.id}/save`, latest.current).catch(() => {});
    }, 15000);
    return () => clearInterval(t);
  }, [api, state]);

  if (error) return (
    <div className="mx-auto max-w-xl p-10" data-testid="assessment-start-error">
      <ErrorBox error={error} />
      <div className="mt-4 flex gap-3">
        <Button variant="outline" onClick={() => navigate(-1)}>Go back</Button>
        {/profile photo/i.test(error) && <Button asChild className="bg-[#0f1f4b]" data-testid="assessment-open-profile"><Link to="/student/profile">Open my profile</Link></Button>}
      </div>
    </div>
  );
  if (!proctor) return <ProctorGate onReady={setProctor} onCancel={() => navigate(-1)} />;
  if (!state) return <div className="mx-auto max-w-3xl p-10"><LoadingBlock rows={6} /></div>;
  const qs = state.assessment.questions;
  const q = qs[idx];
  const isMarked = marked.includes(q.id);
  const count = qs.filter((x) => answered(answers[x.id])).length;
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-4"><Logo to="#" /><span className="hidden text-sm text-slate-600 md:block">{state.assessment.title}</span></div>
          <div className={`flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-lg tabular-nums ${left < 60 ? "bg-red-50 text-red-600" : "bg-slate-100 text-[#0f1f4b]"}`} data-testid="assessment-timer"><Timer className="h-4 w-4" />{fmt(left ?? 0)}</div>
          <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" onClick={() => setConfirm(true)} disabled={submitting} data-testid="assessment-submit-button">{submitting && <Spinner />} Submit</Button>
        </div>
      </header>
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[1fr_260px]">
        <div className="pm-card p-6" data-testid="question-panel">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Question {idx + 1} of {qs.length} · {q.category}</span><span>{q.marks} mark(s)</span>
          </div>
          <p className="mt-4 whitespace-pre-line text-lg font-medium text-[#0f1f4b]" data-testid="question-text">{q.text}</p>
          <div className="mt-6"><QuestionBody q={q} value={answers[q.id]} onChange={(v) => setAnswers({ ...answers, [q.id]: v })} /></div>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <Button variant="outline" onClick={() => setIdx(idx - 1)} disabled={idx === 0} data-testid="question-prev"><ChevronLeft className="h-4 w-4" /> Previous</Button>
            <Button variant="ghost" onClick={() => setMarked(isMarked ? marked.filter((x) => x !== q.id) : [...marked, q.id])} className={isMarked ? "text-amber-600" : ""} data-testid="question-mark-review"><Flag className="h-4 w-4" /> {isMarked ? "Marked for review" : "Mark for review"}</Button>
            <Button className="bg-[#0f1f4b]" onClick={() => setIdx(idx + 1)} disabled={idx === qs.length - 1} data-testid="question-next">Next <ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="pm-card h-fit p-5 lg:sticky lg:top-24">
          <p className="text-sm font-medium text-[#0f1f4b]">Questions</p>
          <p className="text-xs text-muted-foreground">{count}/{qs.length} answered</p>
          <div className="mt-4 grid grid-cols-6 gap-2 lg:grid-cols-5" data-testid="question-navigator">
            {qs.map((x, i) => (
              <button key={x.id} onClick={() => setIdx(i)} data-testid={`nav-question-${i + 1}`}
                className={`relative h-9 rounded-md border text-sm tabular-nums transition-colors ${i === idx ? "ring-2 ring-[#2563eb]" : ""} ${answered(answers[x.id]) ? "border-[#0f1f4b] bg-[#0f1f4b] text-white" : "bg-white hover:bg-slate-50"}`}>
                {i + 1}{marked.includes(x.id) && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-500" />}
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-1 text-xs text-slate-500">
            <p className="flex items-center gap-2"><span className="h-3 w-3 rounded bg-[#0f1f4b]" /> Answered</p>
            <p className="flex items-center gap-2"><span className="h-3 w-3 rounded border" /> Not answered</p>
            <p className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Marked for review</p>
          </div>
        </div>
      </div>
      <ProctorTile proctor={proctor} />
      {stopped && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0f1f4b]/95 p-6 text-center text-white" data-testid="malpractice-overlay">
          <div>
            <ShieldAlert className="mx-auto h-12 w-12 text-red-300" />
            <p className="mt-4 text-2xl font-semibold">Test stopped: malpractice detected</p>
            <p className="mt-2 text-sm text-slate-200" data-testid="malpractice-overlay-status">{stopped}</p>
          </div>
        </div>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit assessment?</AlertDialogTitle>
            <AlertDialogDescription>You've answered {count} of {qs.length} questions{marked.length ? ` and ${marked.length} are marked for review` : ""}. You can't change answers after submitting.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel data-testid="submit-cancel">Keep working</AlertDialogCancel><AlertDialogAction onClick={() => submit(false)} data-testid="submit-confirm">Submit now</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AttemptResult() {
  const { id } = useParams();
  const { data, loading, error } = useFetch(`/student/attempts/${id}`);
  if (loading) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;
  const passed = data.passed;
  const flagged = data.malpractice;
  return (
    <div className="mx-auto max-w-lg py-10 text-center" data-testid="attempt-result">
      <div className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${passed ? "bg-emerald-50" : "bg-red-50"}`}>{flagged ? <ShieldAlert className="h-8 w-8 text-red-600" /> : passed ? <CheckCircle2 className="h-8 w-8 text-emerald-600" /> : <XCircle className="h-8 w-8 text-red-600" />}</div>
      <h1 className="mt-5 text-3xl font-semibold text-[#0f1f4b]" data-testid="attempt-result-status">{flagged ? "Test stopped for malpractice" : passed ? "Assessment Passed" : "Assessment Failed"}</h1>
      <p className="mt-2 text-muted-foreground">{data.assessment_title}</p>
      {flagged && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700" data-testid="attempt-malpractice-reason">{data.malpractice_reason}</p>}
      <p className="mt-6 text-5xl font-semibold tabular-nums text-[#0f1f4b]" data-testid="attempt-result-score">{data.pct}%</p>
      <p className="mt-1 text-sm text-muted-foreground">{data.score} / {data.total} marks · pass mark {data.passing_pct}%{flagged ? " · scored on your answers so far, marked failed" : data.auto_submitted ? " · auto-submitted" : ""}</p>
      {data.pending_manual > 0 && <p className="mt-2 text-xs text-amber-700">{data.pending_manual} coding answer(s) saved for recruiter review.</p>}
      <Button asChild className="mt-8 bg-[#0f1f4b]" data-testid="attempt-back-to-job"><Link to={`/student/jobs/${data.job_id}`}>{passed ? "Continue to Apply" : "Back to job"}</Link></Button>
    </div>
  );
}
