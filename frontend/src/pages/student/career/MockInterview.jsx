import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Bot, Send, Timer, Play, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PageHeader, Section, Field, DataState, LoadingBlock, ErrorBox, StatusBadge, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDateTime } from "@/lib/api";
import { useTools, UsageCounter, PurchaseDialog, Price } from "@/pages/student/career/tools";

const DURATIONS = [10, 15, 20, 30, 45, 60, 90];
const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const Pick = ({ label, value, onChange, items, testid }) => (
  <Field label={label}>
    <Select value={String(value)} onValueChange={onChange}>
      <SelectTrigger data-testid={testid}><SelectValue /></SelectTrigger>
      <SelectContent>{items.map(([v, l]) => <SelectItem key={v} value={String(v)}>{l}</SelectItem>)}</SelectContent>
    </Select>
  </Field>
);

export function MockInterview() {
  const api = useApi();
  const navigate = useNavigate();
  const tools = useTools();
  const opts = useFetch("/student/career/interviews/options");
  const hist = useFetch("/student/career/interviews");
  const [f, setF] = useState({ role: "", type: "", level: "Fresher", difficulty: "Medium", num_questions: 5, duration_min: 15, company: "" });
  const [busy, setBusy] = useState(false);
  const [buy, setBuy] = useState(false);
  const t = tools.data?.tools.find((x) => x.tool === "interview");
  const o = opts.data;
  useEffect(() => {
    if (o) setF((x) => ({ ...x, type: x.type || o.types[0]?.id || "", duration_min: Math.min(x.duration_min, o.max_duration_min) }));
  }, [o]);
  const locked = t?.enabled && t.access.reason === "purchase_required";
  const durations = o ? [...new Set([...DURATIONS.filter((d) => d <= o.max_duration_min), o.max_duration_min])].sort((a, b) => a - b) : [];
  const start = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/student/career/interviews", f);
      navigate(`/student/career/interview/${data.interview.id}`);
    } catch (e) {
      if (e.response?.status === 402) setBuy(true);
      else toast.error(errMsg(e));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="AI Mock Interview" subtitle="Practise in text with an AI interviewer and get a feedback report." />
      <DataState loading={(tools.loading && !tools.data) || opts.loading} error={tools.error || opts.error}>
        {t && o && (!t.enabled ? <ErrorBox error="AI Mock Interview is switched off right now. Your past interviews are still available below." /> : (
          <Section title="Set up your interview" actions={<UsageCounter t={t} />}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Job role"><Input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="e.g. Software Engineer" data-testid="interview-role-input" /></Field>
              <Pick label="Interview type" value={f.type} onChange={(v) => setF({ ...f, type: v })} items={o.types.map((x) => [x.id, x.label])} testid="interview-type-select" />
              {f.type === "company" && <Field label="Company name"><Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} data-testid="interview-company-input" /></Field>}
              <Pick label="Experience level" value={f.level} onChange={(v) => setF({ ...f, level: v })} items={o.levels.map((x) => [x, x])} testid="interview-level-select" />
              <Pick label="Difficulty" value={f.difficulty} onChange={(v) => setF({ ...f, difficulty: v })} items={o.difficulties.map((x) => [x, x])} testid="interview-difficulty-select" />
              <Pick label="Number of questions" value={f.num_questions} onChange={(v) => setF({ ...f, num_questions: Number(v) })} items={o.question_counts.map((x) => [x, `${x} questions`])} testid="interview-questions-select" />
              <Pick label="Interview duration" value={f.duration_min} onChange={(v) => setF({ ...f, duration_min: Number(v) })} items={durations.map((x) => [x, `${x} minutes`])} testid="interview-duration-select" />
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {locked ? (
                <>
                  <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={!t.quote.purchasable} onClick={() => setBuy(true)} data-testid="interview-purchase-button">Purchase to start</Button>
                  <span data-testid="interview-paywall"><Price t={t} /></span>
                </>
              ) : (
                <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={busy || !t.access.can_use || f.role.trim().length < 2 || !f.type || (f.type === "company" && !f.company.trim())} onClick={start} data-testid="interview-start-button">{busy ? <Spinner /> : <Play className="h-4 w-4" />} {busy ? "Preparing your interviewer…" : "Start interview"}</Button>
              )}
              {!locked && <p className="text-xs text-muted-foreground">Uses 1 mock interview. Text only for now.</p>}
            </div>
          </Section>
        ))}
      </DataState>
      <Section title="Interview history">
        <DataState loading={hist.loading} error={hist.error}>
          {hist.data?.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="interview-history-empty">No interviews yet. Your reports will be saved here so you can track your progress.</p> : (
            <div className="divide-y rounded-lg border">
              {hist.data?.map((iv) => (
                <Link key={iv.id} to={`/student/career/interview/${iv.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50" data-testid="interview-history-row">
                  <span><span className="font-medium text-[#0f1f4b]">{iv.role} · {iv.type_label}</span><span className="block text-xs text-muted-foreground">{iv.difficulty} · {iv.level} · {fmtDateTime(iv.started_at)}</span></span>
                  <span className="flex items-center gap-3">{iv.status === "completed" && <span className="font-semibold tabular-nums text-[#0f1f4b]" data-testid="interview-history-score">{iv.overall ?? 0}/100</span>}<StatusBadge status={iv.status} /></span>
                </Link>
              ))}
            </div>
          )}
        </DataState>
      </Section>
      <PurchaseDialog tool={buy ? t : null} razorpay={tools.data?.razorpay_enabled} open={buy} onOpenChange={setBuy} onPaid={tools.reload} />
    </div>
  );
}

const Answer = ({ x, tone }) => (
  <div className={`rounded-lg border p-4 ${tone}`} data-testid="report-answer">
    <p className="text-sm font-medium text-[#0f1f4b]">{x.question}</p>
    <p className="mt-1 text-xs text-slate-500">Your answer ({x.score}/100): {x.answer}</p>
    <p className="mt-2 text-sm text-slate-700">{x.feedback}</p>
    {x.better_answer && <p className="mt-2 rounded-md bg-white/70 p-2 text-sm text-slate-700"><span className="font-medium">A stronger answer: </span>{x.better_answer}</p>}
  </div>
);

function Report({ r }) {
  return (
    <div className="space-y-6" data-testid="interview-report">
      <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800" data-testid="report-note"><Info className="mt-0.5 h-4 w-4 shrink-0" /> {r.note}</p>
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <div className="pm-card p-6 text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Overall practice score</p>
          <p className="mt-2 text-6xl font-semibold tabular-nums text-[#0f1f4b]" data-testid="report-overall">{r.overall}</p>
          <p className="text-sm text-muted-foreground">out of 100 · {r.answered} answer(s)</p>
        </div>
        <Section title="Scores by area">
          <div className="space-y-3">
            {r.categories.map((c) => <div key={c.key} data-testid={`report-category-${c.key}`}><div className="flex justify-between text-sm"><span>{c.label}</span><span className="tabular-nums">{c.score}</span></div><Progress value={c.score} className="mt-1 h-1.5" /></div>)}
          </div>
        </Section>
      </div>
      {r.summary && <p className="text-sm text-slate-700" data-testid="report-summary">{r.summary}</p>}
      {r.strong.length > 0 && <Section title="Strong answers"><div className="space-y-3">{r.strong.map((x, i) => <Answer key={i} x={x} tone="border-emerald-200 bg-emerald-50/50" />)}</div></Section>}
      {r.weak.length > 0 && <Section title="Answers to improve"><div className="space-y-3">{r.weak.map((x, i) => <Answer key={i} x={x} tone="border-red-200 bg-red-50/40" />)}</div></Section>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Areas for improvement"><ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700" data-testid="report-improvements">{r.improvements.map((x) => <li key={x}>{x}</li>)}</ul></Section>
        <Section title="Recommended practice topics">{r.topics.length === 0 ? <p className="text-sm text-muted-foreground">No topics suggested.</p> : <div className="flex flex-wrap gap-2" data-testid="report-topics">{r.topics.map((x) => <span key={x} className="rounded-md bg-violet-50 px-2.5 py-1 text-xs text-[#6d28d9]">{x}</span>)}</div>}</Section>
      </div>
    </div>
  );
}

export function InterviewRoom() {
  const { id } = useParams();
  const api = useApi();
  const { data, loading, error, setData, reload } = useFetch(`/student/career/interviews/${id}`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const bottom = useRef(null);
  const ending = useRef(false);
  const iv = data?.interview;
  const live = iv?.status === "in_progress";

  const end = async () => {
    if (ending.current) return;
    ending.current = true;
    setBusy(true);
    try {
      await api.post(`/student/career/interviews/${id}/end`);
    } catch (e) {
      toast.error(errMsg(e));
    }
    setBusy(false);
    reload();
  };

  useEffect(() => {
    if (!live) return undefined;
    const offset = new Date(data.server_now).getTime() - Date.now();
    const deadline = new Date(iv.deadline_at).getTime();
    const tick = () => {
      const s = Math.max(0, Math.round((deadline - Date.now() - offset) / 1000));
      setLeft(s);
      if (s === 0) end();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, iv?.deadline_at]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [data?.thread.length, busy]);

  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <LoadingBlock rows={6} />;
  if (!data) return null;
  const asked = data.thread.filter((q) => !q.is_followup).length;
  const send = async () => {
    const mine = text.trim();
    if (!mine || busy) return;
    setBusy(true);
    try {
      const { data: res } = await api.post(`/student/career/interviews/${id}/answer`, { text: mine });
      setText("");
      if (res.done) reload();
      else setData((d) => ({ ...d, thread: [...d.thread.map((q, i) => (i === d.thread.length - 1 ? { ...q, answer: mine } : q)), { ...res.question, answer: null, review: null }] }));
    } catch (e) {
      toast.error(errMsg(e));
      if (e.response?.status === 409) reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Link to="/student/career/interview" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-[#0f1f4b]"><ArrowLeft className="h-4 w-4" /> All interviews</Link>
      <PageHeader title={`${iv.role} · ${iv.type_label}`} subtitle={`${iv.difficulty} · ${iv.level} · ${iv.num_questions} questions · text interview`}
        actions={live && <><span className={`flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono tabular-nums ${left !== null && left < 60 ? "bg-red-50 text-red-600" : "bg-slate-100 text-[#0f1f4b]"}`} data-testid="interview-timer"><Timer className="h-4 w-4" />{clock(left ?? 0)}</span><Button variant="outline" disabled={busy} onClick={() => setConfirm(true)} data-testid="interview-end-button">End interview</Button></>} />
      {live && <div className="mb-4"><div className="mb-1 flex justify-between text-xs text-muted-foreground"><span data-testid="interview-progress">Question {Math.min(asked, iv.num_questions)} of {iv.num_questions}</span><span>Practice only, not an employer evaluation</span></div><Progress value={(Math.min(asked, iv.num_questions) / iv.num_questions) * 100} className="h-1.5" /></div>}
      {data.report && <div className="mb-8"><Report r={data.report} /></div>}
      <Section title={live ? "Interview" : "Transcript"}>
        <div className="space-y-4" data-testid="interview-thread">
          {iv.intro && <div className="flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#0f1f4b] text-white"><Bot className="h-4 w-4" /></span><p className="rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-2.5 text-sm text-slate-700" data-testid="interview-intro">{iv.intro}</p></div>}
          {data.thread.map((q) => (
            <div key={q.id} className="space-y-3">
              <div className="flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#0f1f4b] text-white"><Bot className="h-4 w-4" /></span>
                <p className="whitespace-pre-line rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-2.5 text-sm text-[#0f1f4b]" data-testid="interview-question">{q.is_followup && <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#7c3aed]">Follow-up</span>}{q.text}</p></div>
              {q.answer && <div className="flex justify-end"><p className="max-w-[85%] whitespace-pre-line rounded-2xl rounded-tr-sm bg-[#7c3aed] px-4 py-2.5 text-sm text-white" data-testid="interview-answer">{q.answer}</p></div>}
              {q.review && <p className="ml-11 rounded-lg border border-dashed px-3 py-2 text-xs text-slate-600" data-testid="interview-review">{q.review.feedback}</p>}
            </div>
          ))}
          {busy && <p className="ml-11 flex items-center gap-2 text-sm text-muted-foreground" data-testid="interview-thinking"><Spinner /> The interviewer is reviewing your answer…</p>}
          <div ref={bottom} />
        </div>
        {live && (
          <div className="mt-5 border-t pt-4">
            <Textarea rows={4} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && send()} placeholder="Type your answer. Press Ctrl + Enter to send." data-testid="interview-answer-input" />
            <div className="mt-3 flex justify-end"><Button className="bg-[#0f1f4b]" disabled={busy || !text.trim()} onClick={send} data-testid="interview-send-button"><Send className="h-4 w-4" /> Send answer</Button></div>
          </div>
        )}
      </Section>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>End the interview now?</AlertDialogTitle><AlertDialogDescription>Your report is built from the answers you have given so far. This interview credit is already used.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep going</AlertDialogCancel><AlertDialogAction onClick={end} data-testid="interview-end-confirm">End and see report</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
