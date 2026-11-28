import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { MoreHorizontal, Pencil, ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section, Field, StatusBadge, DataState, TableWrap, LoadingBlock, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, lpa, splitList } from "@/lib/api";

const OPTS = {
  job_type: ["Full-time Job", "Internship", "Internship + PPO"],
  employment_type: ["Permanent", "Contract", "Part-time"],
  work_mode: ["On-site", "Remote", "Hybrid"],
};
const EMPTY = { title: "", description: "", job_type: "Full-time Job", employment_type: "Permanent", location: "", work_mode: "On-site", salary_min: "", salary_max: "", openings: 1,
  skills: "", eligible_courses: "B.Tech", eligible_branches: "", min_cgpa: 6, max_backlogs: 0, graduation_years: String(new Date().getFullYear() + 1), deadline: "", assessment_required: true };

export function JobForm() {
  const { id } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const [f, setF] = useState(id ? null : EMPTY);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) return;
    api.get(`/company/jobs/${id}`).then(({ data }) => setF({ ...data, ...Object.fromEntries(["skills", "eligible_courses", "eligible_branches", "graduation_years"].map((k) => [k, (data[k] || []).join(", ")])) }))
      .catch((e) => toast.error(errMsg(e)));
  }, [api, id]);
  if (!f) return <LoadingBlock rows={8} />;
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f, skills: splitList(f.skills), eligible_courses: splitList(f.eligible_courses), eligible_branches: splitList(f.eligible_branches).map((b) => b.toUpperCase()),
        graduation_years: splitList(f.graduation_years).map(Number), salary_min: Number(f.salary_min), salary_max: Number(f.salary_max || f.salary_min), openings: Number(f.openings),
        min_cgpa: Number(f.min_cgpa), max_backlogs: Number(f.max_backlogs) };
      const res = id ? await api.put(`/company/jobs/${id}`, body) : await api.post("/company/jobs", body);
      toast.success(id ? "Job updated" : "Job created as draft");
      const jid = id || res.data.id;
      navigate(f.assessment_required ? `/company/jobs/${jid}/assessment` : "/company/jobs");
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const inp = (k, l, type = "text", hint) => <Field label={l} hint={hint}><Input required={!["skills", "eligible_branches"].includes(k)} type={type} step={type === "number" ? "0.01" : undefined} value={f[k]} onChange={set(k)} data-testid={`job-${k}-input`} /></Field>;
  const sel = (k, l) => (
    <Field label={l}><Select value={f[k]} onValueChange={set(k)}><SelectTrigger data-testid={`job-${k}-select`}><SelectValue /></SelectTrigger><SelectContent>{OPTS[k].map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select></Field>
  );
  return (
    <form onSubmit={save} className="space-y-6">
      <PageHeader title={id ? "Edit job" : "Post a Job"} subtitle="Jobs start as drafts. Publish once the assessment is ready." actions={<Button type="submit" disabled={busy} className="bg-[#0f1f4b]" data-testid="job-save-button">{busy && <Spinner />} {f.assessment_required ? "Save & set up assessment" : "Save job"}</Button>} />
      <Section title="Role">
        <div className="grid gap-4 sm:grid-cols-2">
          {inp("title", "Job title")}{inp("location", "Location")}{sel("job_type", "Job type")}{sel("employment_type", "Employment type")}{sel("work_mode", "Work mode")}{inp("openings", "Number of openings", "number")}
          {inp("salary_min", "Package min (LPA)", "number")}{inp("salary_max", "Package max (LPA)", "number")}{inp("deadline", "Application deadline", "date")}{inp("skills", "Required skills", "text", "Comma separated")}
        </div>
        <div className="mt-4"><Field label="Job description"><Textarea required rows={6} value={f.description} onChange={set("description")} data-testid="job-description-input" /></Field></div>
      </Section>
      <Section title="Eligibility">
        <div className="grid gap-4 sm:grid-cols-2">
          {inp("eligible_courses", "Eligible courses", "text", "Comma separated, e.g. B.Tech, MCA")}{inp("eligible_branches", "Eligible branches", "text", "Comma separated, e.g. CSE, IT — leave empty for all")}
          {inp("min_cgpa", "Minimum CGPA", "number")}{inp("max_backlogs", "Maximum active backlogs", "number")}{inp("graduation_years", "Graduation year(s)", "text", "Comma separated")}
        </div>
      </Section>
      <Section title="Assessment">
        <label className="flex items-center justify-between gap-4">
          <span><span className="block text-sm font-medium">Mandatory written assessment</span><span className="text-xs text-muted-foreground">Students must pass it before they can apply.</span></span>
          <Switch checked={f.assessment_required} onCheckedChange={set("assessment_required")} data-testid="job-assessment-toggle" />
        </label>
      </Section>
    </form>
  );
}

export function CompanyJobs() {
  const api = useApi();
  const { data, loading, error, reload } = useFetch("/company/jobs");
  const setStatus = async (j, status) => {
    try {
      await api.patch(`/company/jobs/${j.id}/status`, { status });
      toast.success(`Job ${status}`);
      reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div>
      <PageHeader title="Manage Jobs" actions={<Button asChild className="bg-[#0f1f4b]" data-testid="jobs-new-button"><Link to="/company/jobs/new">Post a job</Link></Button>} />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No jobs yet" emptyText="Create your first job posting to start receiving candidates.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Package</TableHead><TableHead>Deadline</TableHead><TableHead>Assessment</TableHead><TableHead>Applications</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {data?.map((j) => (
                <TableRow key={j.id} data-testid="company-job-row">
                  <TableCell><p className="font-medium">{j.title}</p><p className="text-xs text-muted-foreground">{j.location} · {j.work_mode}</p></TableCell>
                  <TableCell>{lpa(j.salary_min, j.salary_max)}</TableCell><TableCell>{fmtDate(j.deadline)}</TableCell>
                  <TableCell>{j.assessment_required ? <StatusBadge status={j.assessment_status || "pending"} /> : <span className="text-xs text-muted-foreground">Not required</span>}</TableCell>
                  <TableCell className="tabular-nums">{j.applications}</TableCell>
                  <TableCell><StatusBadge status={j.status} testid="company-job-status" /></TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" data-testid="company-job-actions"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild><Link to={`/company/jobs/${j.id}/edit`}><Pencil className="mr-2 h-4 w-4" />Edit</Link></DropdownMenuItem>
                        {j.assessment_required && <DropdownMenuItem asChild><Link to={`/company/jobs/${j.id}/assessment`} data-testid="job-action-assessment"><ClipboardCheck className="mr-2 h-4 w-4" />Assessment</Link></DropdownMenuItem>}
                        {j.status !== "published" && j.status !== "closed" && <DropdownMenuItem onClick={() => setStatus(j, "published")} data-testid="job-action-publish">Publish</DropdownMenuItem>}
                        {j.status === "published" && <DropdownMenuItem onClick={() => setStatus(j, "paused")} data-testid="job-action-pause">Pause</DropdownMenuItem>}
                        {j.status !== "closed" && <DropdownMenuItem onClick={() => setStatus(j, "closed")} className="text-red-600" data-testid="job-action-close">Close</DropdownMenuItem>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}
