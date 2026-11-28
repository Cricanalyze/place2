import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Download, Pencil, Trash2, Sparkles, Save, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PageHeader, Section, Field, DataState, LoadingBlock, ErrorBox, EmptyState, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, downloadFile, fmtDateTime } from "@/lib/api";
import { useTools, UsageCounter, PurchaseDialog, Price } from "@/pages/student/career/tools";
import { ResumeFields, EMPTY } from "@/pages/student/career/ResumeFields";
import { TEMPLATES } from "@/pages/student/career/ResumePreview";

const blank = (v) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

function DetailsForm({ onSaved }) {
  const api = useApi();
  const { data, loading, error, reload } = useFetch("/student/career/resume/data");
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setC({ ...EMPTY, ...data.content });
  }, [data]);
  if (error) return <ErrorBox error={error} />;
  if (loading || !c) return <LoadingBlock rows={6} />;
  const save = async () => {
    setBusy(true);
    try {
      await api.put("/student/career/resume/data", c);
      toast.success("Details saved");
      reload();
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const importProfile = async () => {
    try {
      const { data: got } = await api.get("/student/career/resume/data/import");
      const p = got.content;
      const next = { ...c, personal: { ...c.personal } };
      Object.keys(p.personal).forEach((k) => { if (blank(next.personal[k])) next.personal[k] = p.personal[k]; });
      Object.keys(p).forEach((k) => { if (k !== "personal" && blank(next[k])) next[k] = p[k]; });
      setC(next);
      toast.success("Empty fields were filled from your PlaceMate profile. Review, then save.");
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="space-y-6" data-testid="resume-details-form">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600" data-testid="resume-details-state">{data.saved ? `Last saved ${fmtDateTime(data.updated_at)}` : "Pre-filled from your PlaceMate profile. Review it, add anything missing, then save."}</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={importProfile} data-testid="resume-import-profile">Import from my profile</Button>
          <Button className="bg-[#0f1f4b]" disabled={busy} onClick={save} data-testid="resume-details-save">{busy ? <Spinner /> : <Save className="h-4 w-4" />} Save details</Button>
        </div>
      </div>
      <ResumeFields value={c} onChange={setC} mode="data" />
    </div>
  );
}

function GeneratePanel({ t, saved, onBuy, onDone }) {
  const api = useApi();
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", mode: "professional", template: "modern", job_description: "" });
  const [busy, setBusy] = useState(false);
  const locked = t.enabled && t.access.reason === "purchase_required";
  const go = async () => {
    setBusy(true);
    try {
      const { data } = await api.post("/student/career/resume/generate", f);
      toast.success("Resume generated");
      onDone();
      navigate(`/student/career/resume/${data.id}`);
    } catch (e) {
      if (e.response?.status === 402) onBuy();
      else toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Generate a new resume" actions={<UsageCounter t={t} />}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Resume name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Software roles" data-testid="generate-name-input" /></Field>
        <Field label="Style">
          <Select value={f.mode} onValueChange={(v) => setF({ ...f, mode: v, template: v === "ats" ? "minimal_ats" : f.template })}>
            <SelectTrigger data-testid="generate-mode-select"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="professional">Professional</SelectItem><SelectItem value="ats">ATS-friendly</SelectItem></SelectContent>
          </Select>
        </Field>
        <Field label="Template">
          <Select value={f.template} onValueChange={(v) => setF({ ...f, template: v })}>
            <SelectTrigger data-testid="generate-template-select"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(TEMPLATES).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
      <div className="mt-4"><Field label="Job description (optional)" hint="Paste one to tailor the wording to that job. Only facts from your details are used."><Textarea rows={3} value={f.job_description} onChange={(e) => setF({ ...f, job_description: e.target.value })} data-testid="generate-jd-input" /></Field></div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {locked ? (
          <>
            <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={!t.quote.purchasable} onClick={onBuy} data-testid="generate-purchase-button">Purchase to generate</Button>
            <span data-testid="generate-paywall"><Price t={t} /></span>
          </>
        ) : (
          <Button className="bg-[#7c3aed] hover:bg-[#6d28d9]" disabled={busy || !saved || !t.access.can_use} onClick={go} data-testid="generate-resume-button">{busy ? <Spinner /> : <Sparkles className="h-4 w-4" />} {busy ? "Writing your resume…" : "Generate resume"}</Button>
        )}
        {!locked && <p className="text-xs text-muted-foreground">{!saved ? "Save your details in the My details tab first." : "Uses 1 resume generation. AI only rewords what you entered and never adds skills, marks or experience."}</p>}
      </div>
    </Section>
  );
}

export function ResumeBuilder() {
  const api = useApi();
  const tools = useTools();
  const resumes = useFetch("/student/career/resume");
  const details = useFetch("/student/career/resume/data");
  const [tab, setTab] = useState("resumes");
  const [buy, setBuy] = useState(false);
  const [rename, setRename] = useState(null);
  const [del, setDel] = useState(null);
  const t = tools.data?.tools.find((x) => x.tool === "resume");
  const act = async (fn, ok) => {
    try {
      await fn();
      toast.success(ok);
      resumes.reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title="AI Resume Builder" subtitle="Enter your details once, then generate, edit and download resumes." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="resumes" data-testid="resume-tab-resumes">My resumes</TabsTrigger><TabsTrigger value="details" data-testid="resume-tab-details">My details</TabsTrigger></TabsList>
      </Tabs>
      {tab === "details" ? <DetailsForm onSaved={details.reload} /> : (
        <DataState loading={(tools.loading && !tools.data) || (resumes.loading && !resumes.data)} error={tools.error || resumes.error}>
          {t && !t.enabled && <ErrorBox error="AI Resume Builder is switched off right now. You can still open and download your saved resumes." />}
          {t?.enabled && <GeneratePanel t={t} saved={!!details.data?.saved} onBuy={() => setBuy(true)} onDone={() => { tools.reload(); resumes.reload(); }} />}
          <div className="mt-6">
            {resumes.data?.length === 0 ? <EmptyState title="No resumes yet" text="Fill in My details, then generate your first resume." /> : (
              <div className="grid gap-4 md:grid-cols-2">
                {resumes.data?.map((r) => (
                  <div key={r.id} className="pm-card p-5" data-testid="resume-card">
                    <p className="font-semibold text-[#0f1f4b]" data-testid="resume-card-name">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{TEMPLATES[r.template]?.label} · updated {fmtDateTime(r.updated_at)}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button asChild size="sm" className="bg-[#0f1f4b]" data-testid="resume-open-button"><Link to={`/student/career/resume/${r.id}`}><FolderOpen className="h-4 w-4" /> Open</Link></Button>
                      <Button size="sm" variant="outline" onClick={() => downloadFile(api, `/student/career/resume/${r.id}/pdf`, `${r.name}.pdf`).catch((e) => toast.error(errMsg(e)))} data-testid="resume-download-button"><Download className="h-4 w-4" /> PDF</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRename({ id: r.id, name: r.name })} data-testid="resume-rename-button"><Pencil className="h-4 w-4" /> Rename</Button>
                      <Button size="sm" variant="ghost" className="text-red-600" onClick={() => setDel(r)} data-testid="resume-delete-button"><Trash2 className="h-4 w-4" /> Delete</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DataState>
      )}
      <PurchaseDialog tool={buy ? t : null} razorpay={tools.data?.razorpay_enabled} open={buy} onOpenChange={setBuy} onPaid={tools.reload} />
      <Dialog open={!!rename} onOpenChange={(o) => !o && setRename(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename resume</DialogTitle></DialogHeader>
          <Input value={rename?.name || ""} onChange={(e) => setRename({ ...rename, name: e.target.value })} data-testid="resume-rename-input" />
          <DialogFooter><Button variant="outline" onClick={() => setRename(null)}>Cancel</Button><Button className="bg-[#0f1f4b]" disabled={!rename?.name.trim()} onClick={() => { act(() => api.put(`/student/career/resume/${rename.id}`, { name: rename.name }), "Renamed"); setRename(null); }} data-testid="resume-rename-save">Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete "{del?.name}"?</AlertDialogTitle><AlertDialogDescription>The resume and all its saved versions are removed. This cannot be undone.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction onClick={() => act(() => api.delete(`/student/career/resume/${del.id}`), "Resume deleted")} data-testid="resume-delete-confirm">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
