import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Download, Save, Sparkles, CheckCircle2, XCircle, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Section, Field, LoadingBlock, ErrorBox, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, downloadFile, fmtDateTime } from "@/lib/api";
import { useTools, UsageCounter, PurchaseDialog } from "@/pages/student/career/tools";
import { ResumeFields, EMPTY } from "@/pages/student/career/ResumeFields";
import { ResumePreview, TEMPLATES } from "@/pages/student/career/ResumePreview";

const ACTIONS = [
  ["summary", "Write professional summary"], ["objective", "Write career objective"], ["grammar", "Fix grammar and sentences"],
  ["projects", "Improve project descriptions"], ["skills", "Polish skill wording"], ["suggest", "Suggest improvements"],
];

const Chips = ({ items, tone, testid }) => (
  <div className="flex flex-wrap gap-1.5" data-testid={testid}>
    {items.length === 0 ? <span className="text-xs text-muted-foreground">None</span> : items.map((x) => <span key={x} className={`rounded-md px-2 py-0.5 text-xs ${tone}`}>{x}</span>)}
  </div>
);

function AtsReport({ r }) {
  return (
    <div className="space-y-5" data-testid="ats-report">
      <div className="flex items-end gap-4">
        <p className="text-5xl font-semibold tabular-nums text-[#0f1f4b]" data-testid="ats-match">{r.match_estimate}%</p>
        <p className="pb-1 text-sm text-slate-600">estimated match<span className="block text-xs text-muted-foreground">Keyword coverage {r.coverage_pct}% · structure {r.structure_pct}% · readability {r.readability.pct}%</span></p>
      </div>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="ats-disclaimer">{r.disclaimer}</p>
      <div><p className="mb-1.5 text-sm font-medium text-[#0f1f4b]">Relevant skills found in your resume</p><Chips items={r.matched_skills} tone="bg-emerald-50 text-emerald-700" testid="ats-matched-skills" /></div>
      <div><p className="mb-1.5 text-sm font-medium text-[#0f1f4b]">Skills in the job description that are missing</p><Chips items={r.missing_skills} tone="bg-red-50 text-red-700" testid="ats-missing-skills" /><p className="mt-1 text-xs text-muted-foreground">Add a missing skill only if you really have it.</p></div>
      <div><p className="mb-1.5 text-sm font-medium text-[#0f1f4b]">Other keywords</p><Chips items={[...r.matched_keywords.map((k) => `✓ ${k}`), ...r.missing_keywords.map((k) => `✗ ${k}`)]} tone="bg-slate-100 text-slate-700" /></div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-[#0f1f4b]">Resume structure</p>
        <ul className="space-y-1.5">{r.structure.map((s) => <li key={s.label} className="flex items-start gap-2 text-sm">{s.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}<span>{s.label}{!s.ok && <span className="block text-xs text-slate-500">{s.tip}</span>}</span></li>)}</ul>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-[#0f1f4b]">Readability</p>
        <p className="text-sm text-slate-600">{r.readability.words} words · average bullet {r.readability.avg_bullet_words} words</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-600">{r.readability.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </div>
      {r.suggestions.length > 0 && <div><p className="mb-1.5 text-sm font-medium text-[#0f1f4b]">Suggestions</p><ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700" data-testid="ats-suggestions">{r.suggestions.map((s) => <li key={s}>{s}</li>)}</ul></div>}
    </div>
  );
}

export function ResumeEditor() {
  const { id } = useParams();
  const api = useApi();
  const tools = useTools();
  const { data, loading, error, reload } = useFetch(`/student/career/resume/${id}`);
  const [c, setC] = useState(null);
  const [meta, setMeta] = useState({ name: "", template: "modern" });
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState("edit");
  const [busy, setBusy] = useState(null);
  const [tips, setTips] = useState(null);
  const [jd, setJd] = useState("");
  const [report, setReport] = useState(null);
  const [buy, setBuy] = useState(false);
  const t = tools.data?.tools.find((x) => x.tool === "resume");
  useEffect(() => {
    if (!data) return;
    setC({ ...EMPTY, ...data.content });
    setMeta({ name: data.name, template: data.template });
    setDirty(false);
  }, [data]);
  if (error) return <ErrorBox error={error} />;
  if (loading && !c) return <LoadingBlock rows={8} />;
  if (!c) return null;
  const change = (next) => { setC(next); setDirty(true); };
  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      if (e.response?.status === 402) setBuy(true);
      else toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const persist = () => api.put(`/student/career/resume/${id}`, { name: meta.name, template: meta.template, content: c }).then(() => setDirty(false));
  const save = () => run("save", async () => { await persist(); toast.success("Resume saved"); });
  const download = () => run("pdf", async () => { await persist(); await downloadFile(api, `/student/career/resume/${id}/pdf`, `${meta.name}.pdf`); });
  const ai = (action) => run(action, async () => {
    const { data: out } = await api.post(`/student/career/resume/${id}/ai`, { action, content: c, job_description: jd });
    if (out.suggestions) {
      setTips(out.suggestions);
    } else {
      change({ ...EMPTY, ...out.content });
      toast.success("Updated. Review the changes in the preview, then save.");
    }
  });
  const analyse = () => run("ats", async () => {
    const { data: out } = await api.post(`/student/career/resume/${id}/analysis`, { job_description: jd, content: c });
    setReport(out.report);
  });
  const saveVersion = () => run("version", async () => { await persist(); await api.post(`/student/career/resume/${id}/versions`, { label: "" }); toast.success("Version saved"); reload(); });
  const restore = (v) => run(v.id, async () => { await api.post(`/student/career/resume/${id}/versions/${v.id}/restore`); toast.success(`Version ${v.version_no} restored`); reload(); });
  return (
    <div>
      <Link to="/student/career/resume" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-[#0f1f4b]"><ArrowLeft className="h-4 w-4" /> All resumes</Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Resume name"><Input className="w-56" value={meta.name} onChange={(e) => { setMeta({ ...meta, name: e.target.value }); setDirty(true); }} data-testid="editor-name-input" /></Field>
          <Field label="Template">
            <Select value={meta.template} onValueChange={(v) => { setMeta({ ...meta, template: v }); setDirty(true); }}>
              <SelectTrigger className="w-52" data-testid="editor-template-select"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(TEMPLATES).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && <span className="text-xs text-amber-700" data-testid="editor-unsaved">Unsaved changes</span>}
          <Button variant="outline" disabled={!!busy || !meta.name.trim()} onClick={save} data-testid="editor-save-button">{busy === "save" ? <Spinner /> : <Save className="h-4 w-4" />} Save</Button>
          <Button className="bg-[#0f1f4b]" disabled={!!busy || !meta.name.trim()} onClick={download} data-testid="editor-download-button">{busy === "pdf" ? <Spinner /> : <Download className="h-4 w-4" />} Download PDF</Button>
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-5">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="edit" data-testid="editor-tab-edit">Edit</TabsTrigger><TabsTrigger value="ai" data-testid="editor-tab-ai">AI tools</TabsTrigger>
              <TabsTrigger value="ats" data-testid="editor-tab-ats">ATS check</TabsTrigger><TabsTrigger value="versions" data-testid="editor-tab-versions">Versions</TabsTrigger>
            </TabsList>
          </Tabs>
          {tab === "edit" && <ResumeFields value={c} onChange={change} mode="content" />}
          {tab === "ai" && (
            <Section title="AI wording help" actions={t && <UsageCounter t={t} />}>
              <p className="text-sm text-slate-600">AI only rewords what is already in your resume. It never adds skills, marks, projects or experience. These tools are free to use while you have a credit or an active plan.</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {ACTIONS.map(([k, label]) => <Button key={k} variant="outline" className="justify-start" disabled={!!busy} onClick={() => ai(k)} data-testid={`ai-${k}-button`}>{busy === k ? <Spinner /> : <Sparkles className="h-4 w-4 text-[#7c3aed]" />} {label}</Button>)}
              </div>
              <div className="mt-5"><Field label="Tailor to a job description" hint="Paste the job description, then tailor the wording to it."><Textarea rows={4} value={jd} onChange={(e) => setJd(e.target.value)} data-testid="ai-jd-input" /></Field></div>
              <Button className="mt-3 bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={!!busy || jd.trim().length < 30} onClick={() => ai("tailor")} data-testid="ai-tailor-button">{busy === "tailor" ? <Spinner /> : <Sparkles className="h-4 w-4" />} Tailor resume to this job</Button>
              {tips && <ul className="mt-5 space-y-2" data-testid="ai-suggestions">{tips.length === 0 ? <li className="text-sm text-muted-foreground">No suggestions right now.</li> : tips.map((s, i) => <li key={i} className="rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="font-medium text-[#0f1f4b]">{s.area}: </span>{s.tip}</li>)}</ul>}
            </Section>
          )}
          {tab === "ats" && (
            <Section title="ATS resume analysis">
              <Field label="Job description" hint="Paste the full job description you want to apply for."><Textarea rows={6} value={jd} onChange={(e) => setJd(e.target.value)} data-testid="ats-jd-input" /></Field>
              <Button className="mt-3 bg-[#0f1f4b]" disabled={!!busy || jd.trim().length < 30} onClick={analyse} data-testid="ats-analyse-button">{busy === "ats" && <Spinner />} Analyse my resume</Button>
              {busy === "ats" && <Progress value={60} className="mt-4 h-1.5" />}
              {report && <div className="mt-6 border-t pt-5"><AtsReport r={report} /></div>}
            </Section>
          )}
          {tab === "versions" && (
            <Section title="Saved versions" actions={<Button size="sm" variant="outline" disabled={!!busy} onClick={saveVersion} data-testid="version-save-button">{busy === "version" ? <Spinner /> : <History className="h-4 w-4" />} Save current as a version</Button>}>
              <div className="divide-y rounded-lg border">
                {data.versions.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm" data-testid="version-row">
                    <span>Version {v.version_no}<span className="block text-xs text-muted-foreground">{v.label || v.source} · {fmtDateTime(v.created_at)}</span></span>
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => restore(v)} data-testid="version-restore-button">Restore</Button>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>
        <div className="xl:sticky xl:top-24 xl:h-fit"><ResumePreview content={c} template={meta.template} /></div>
      </div>
      <PurchaseDialog tool={buy ? t : null} razorpay={tools.data?.razorpay_enabled} open={buy} onOpenChange={setBuy} onPaid={tools.reload} />
    </div>
  );
}
