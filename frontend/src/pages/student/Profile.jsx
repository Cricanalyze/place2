import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, Upload, BadgeCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, Section, Field, LoadingBlock, ErrorBox, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, downloadFile, fmtDateTime, splitList } from "@/lib/api";

const TEXT = [["name", "Full name"], ["phone", "Phone"], ["dob", "Date of birth", "date"], ["address", "Address"]];
const EDU = [["course", "Course"], ["graduation_year", "Graduation year", "number"], ["cgpa", "CGPA", "number"], ["backlogs", "Active backlogs", "number"], ["tenth_pct", "10th %", "number"], ["twelfth_pct", "12th %", "number"]];
const NUMS = ["graduation_year", "cgpa", "backlogs", "tenth_pct", "twelfth_pct"];

export function StudentProfile() {
  const api = useApi();
  const { data, loading, error, reload } = useFetch("/student/profile");
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setF({ ...data, skills: (data.skills || []).join(", ") });
  }, [data]);
  if (loading || !f) return error ? <ErrorBox error={error} /> : <LoadingBlock rows={8} />;
  const inp = ([k, l, type]) => (
    <Field key={k} label={l}>
      <Input type={type || "text"} step={k === "cgpa" ? "0.01" : undefined} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`profile-${k}-input`} />
    </Field>
  );
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f, skills: splitList(f.skills) };
      NUMS.forEach((k) => { body[k] = body[k] === "" || body[k] == null ? (k.includes("pct") ? null : 0) : Number(body[k]); });
      await api.put("/student/profile", body);
      toast.success("Profile saved");
      reload();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title="My Profile" subtitle={`${data.college?.name || ""} · ${data.completion}% complete`}
        actions={<Button type="submit" disabled={busy} className="bg-[#0f1f4b]" data-testid="profile-save-button">{busy && <Spinner />} Save profile</Button>} />
      {data.verified ? <p className="flex items-center gap-2 text-sm text-emerald-700" data-testid="profile-verified"><BadgeCheck className="h-4 w-4" /> Verified by your college</p>
        : <p className="text-sm text-amber-700" data-testid="profile-unverified">Not yet verified by your college. Changing CGPA, backlogs, department or batch resets verification.</p>}
      <Section title="Personal details"><div className="grid gap-4 sm:grid-cols-2">{TEXT.map(inp)}<Field label="Email"><Input value={f.email} disabled /></Field></div></Section>
      <Section title="Education">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="College"><Input value={data.college?.name || ""} disabled /></Field>
          <Field label="Department">
            <Select value={f.department} onValueChange={(v) => setF({ ...f, department: v })}>
              <SelectTrigger data-testid="profile-department-select"><SelectValue /></SelectTrigger>
              <SelectContent>{[...new Set([...(data.college?.departments || []), f.department])].map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {EDU.map(inp)}
        </div>
      </Section>
      <Section title="Skills & experience">
        <div className="space-y-4">
          <Field label="Skills" hint="Comma separated, e.g. Python, React, SQL"><Input value={f.skills} onChange={(e) => setF({ ...f, skills: e.target.value })} data-testid="profile-skills-input" /></Field>
          {[["projects", "Projects"], ["internships", "Internships"], ["certifications", "Certifications"]].map(([k, l]) => (
            <Field key={k} label={l}><Textarea rows={3} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`profile-${k}-input`} /></Field>
          ))}
          <div className="grid gap-4 sm:grid-cols-2">{[["linkedin", "LinkedIn URL"], ["github", "GitHub URL"]].map(inp)}</div>
        </div>
      </Section>
      <ResumeCard resume={data.resume} studentId={data.id} onChange={reload} />
    </form>
  );
}

export function ResumeCard({ resume, studentId, onChange }) {
  const api = useApi();
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      await api.post("/student/resume", fd);
      toast.success("Resume uploaded");
      onChange();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
      ref.current.value = "";
    }
  };
  return (
    <Section title="Resume">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {resume ? (
          <button type="button" onClick={() => downloadFile(api, `/files/resume/${studentId}`, resume.filename, true)} className="flex items-center gap-3 text-left" data-testid="resume-view-button">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-violet-50"><FileText className="h-5 w-5 text-[#7c3aed]" /></span>
            <span><span className="block text-sm font-medium text-[#0f1f4b]">{resume.filename}</span><span className="text-xs text-muted-foreground">Uploaded {fmtDateTime(resume.uploaded_at)} · click to view</span></span>
          </button>
        ) : <p className="text-sm text-muted-foreground">No resume uploaded yet. PDF, DOC or DOCX up to 5 MB.</p>}
        <input ref={ref} type="file" accept=".pdf,.doc,.docx" className="hidden" onChange={(e) => upload(e.target.files[0])} data-testid="resume-file-input" />
        <Button type="button" variant="outline" disabled={busy} onClick={() => ref.current.click()} data-testid="resume-upload-button">{busy ? <Spinner /> : <Upload className="h-4 w-4" />} {resume ? "Replace resume" : "Upload resume"}</Button>
      </div>
    </Section>
  );
}

export function ResumePage() {
  const { data, loading, error, reload } = useFetch("/student/profile");
  if (loading) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;
  return (
    <div>
      <PageHeader title="Resume" subtitle="Recruiters you apply to and your college can view this file." />
      <ResumeCard resume={data.resume} studentId={data.id} onChange={reload} />
    </div>
  );
}
