import { useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Field, StatusBadge, DataState, TableWrap, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate, lpa } from "@/lib/api";
import { useMe } from "@/context/MeContext";
import { APP_STATUSES } from "@/pages/company/Pipeline";

export function CollegeJobs() {
  const { data, loading, error } = useFetch("/college/jobs");
  return (
    <div>
      <PageHeader title="Job Opportunities" subtitle="Live openings and how many of your students qualify." />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No opportunities yet">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Company</TableHead><TableHead>Package</TableHead><TableHead>Criteria</TableHead><TableHead>Deadline</TableHead><TableHead>Eligible</TableHead><TableHead>Applied</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {data?.map((j) => (
                <TableRow key={j.id} data-testid="college-job-row">
                  <TableCell className="font-medium">{j.title}{j.assessment_required && <span className="block text-xs text-[#7c3aed]">Assessment required</span>}</TableCell>
                  <TableCell>{j.company_name}</TableCell><TableCell>{lpa(j.salary_min, j.salary_max)}</TableCell>
                  <TableCell className="text-xs">CGPA ≥ {j.min_cgpa} · {j.eligible_branches?.join(", ") || "All branches"} · ≤{j.max_backlogs} backlogs</TableCell>
                  <TableCell>{fmtDate(j.deadline)}</TableCell><TableCell className="tabular-nums">{j.eligible_students}</TableCell><TableCell className="tabular-nums">{j.applications}</TableCell>
                  <TableCell><StatusBadge status={j.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export function CollegeCompanies() {
  const { data, loading, error } = useFetch("/college/jobs");
  const companies = Object.values((data || []).reduce((acc, j) => {
    const c = acc[j.company_id] || { id: j.company_id, name: j.company_name, jobs: 0, live: 0, applications: 0 };
    c.jobs += 1;
    c.live += j.status === "published" ? 1 : 0;
    c.applications += j.applications;
    acc[j.company_id] = c;
    return acc;
  }, {}));
  return (
    <div>
      <PageHeader title="Company Management" subtitle="Approved companies recruiting on PlaceMate and your students' engagement." />
      <DataState loading={loading} error={error} empty={!companies.length} emptyTitle="No companies recruiting yet">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {companies.map((c) => (
            <div key={c.id} className="pm-card pm-lift p-5" data-testid="college-company-card">
              <p className="font-semibold text-[#0f1f4b]">{c.name}</p>
              <p className="mt-2 text-sm text-muted-foreground">{c.live} live of {c.jobs} jobs · {c.applications} applications from your students</p>
            </div>
          ))}
        </div>
      </DataState>
    </div>
  );
}

const EMPTY = { title: "", description: "", date: "", departments: [], graduation_year: "", min_cgpa: 0, max_backlogs: 0, job_ids: [], status: "upcoming" };

function DriveDialog({ drive, open, onClose, onSaved }) {
  const api = useApi();
  const { me } = useMe();
  const jobs = useFetch(open ? "/college/jobs" : null, [open]);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [lastKey, setLastKey] = useState(null);
  const key = open ? drive?.id || "new" : null;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) setF(drive ? { ...EMPTY, ...drive, graduation_year: drive.graduation_year || "" } : EMPTY);
  }
  const toggle = (k, v) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { title: f.title, description: f.description, date: f.date, departments: f.departments, graduation_year: f.graduation_year ? Number(f.graduation_year) : null,
        min_cgpa: Number(f.min_cgpa), max_backlogs: Number(f.max_backlogs), job_ids: f.job_ids, status: f.status };
      drive ? await api.put(`/college/drives/${drive.id}`, body) : await api.post("/college/drives", body);
      toast.success("Drive saved");
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{drive ? "Edit placement drive" : "New placement drive"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Field label="Title"><Input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="drive-title-input" /></Field></div>
          <Field label="Date"><Input required type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} data-testid="drive-date-input" /></Field>
          <Field label="Status"><Select value={f.status} onValueChange={(v) => setF({ ...f, status: v })}><SelectTrigger data-testid="drive-status-select"><SelectValue /></SelectTrigger><SelectContent>{["upcoming", "ongoing", "completed", "cancelled"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Graduation year"><Input type="number" value={f.graduation_year} onChange={(e) => setF({ ...f, graduation_year: e.target.value })} data-testid="drive-year-input" /></Field>
          <Field label="Min CGPA"><Input type="number" step="0.1" value={f.min_cgpa} onChange={(e) => setF({ ...f, min_cgpa: e.target.value })} data-testid="drive-cgpa-input" /></Field>
          <Field label="Max backlogs"><Input type="number" value={f.max_backlogs} onChange={(e) => setF({ ...f, max_backlogs: e.target.value })} data-testid="drive-backlogs-input" /></Field>
          <div className="col-span-2"><Field label="Eligible departments"><div className="flex flex-wrap gap-3">{(me.org?.departments || []).map((d) => <label key={d} className="flex items-center gap-1.5 text-sm"><Checkbox checked={f.departments.includes(d)} onCheckedChange={() => toggle("departments", d)} data-testid={`drive-dept-${d}`} />{d}</label>)}</div></Field></div>
          <div className="col-span-2"><Field label="Associated jobs"><div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border p-3">{(jobs.data || []).map((j) => <label key={j.id} className="flex items-center gap-2 text-sm"><Checkbox checked={f.job_ids.includes(j.id)} onCheckedChange={() => toggle("job_ids", j.id)} data-testid="drive-job-checkbox" />{j.title} · {j.company_name}</label>)}</div></Field></div>
          <div className="col-span-2"><Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
          <DialogFooter className="col-span-2"><Button type="submit" disabled={busy} className="bg-[#0f1f4b]" data-testid="drive-save-button">{busy && <Spinner />} Save drive</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Drives() {
  const api = useApi();
  const { data, loading, error, reload } = useFetch("/college/drives");
  const [dlg, setDlg] = useState({ open: false, drive: null });
  const [del, setDel] = useState(null);
  const remove = async () => {
    try {
      await api.delete(`/college/drives/${del.id}`);
      toast.success("Drive deleted");
      setDel(null);
      reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  return (
    <div>
      <PageHeader title="Placement Drives" actions={<Button className="bg-[#0f1f4b]" onClick={() => setDlg({ open: true, drive: null })} data-testid="drive-new-button"><Plus className="h-4 w-4" /> New drive</Button>} />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No drives yet" emptyText="Create a drive to group companies and track your students' participation.">
        <div className="grid gap-4 md:grid-cols-2">
          {data?.map((d) => (
            <div key={d.id} className="pm-card p-5" data-testid="drive-card">
              <div className="flex items-start justify-between gap-2">
                <div><p className="flex items-center gap-2 font-semibold text-[#0f1f4b]"><Rocket className="h-4 w-4 text-[#7c3aed]" />{d.title}</p><p className="text-xs text-muted-foreground">{fmtDate(d.date)} · {d.departments.join(", ") || "All departments"} · CGPA ≥ {d.min_cgpa}{d.graduation_year ? ` · Batch ${d.graduation_year}` : ""}</p></div>
                <StatusBadge status={d.status} />
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                {[["Eligible", d.eligible_students], ["Registered", d.registered], ["Applications", d.applications]].map(([l, v]) => <div key={l} className="rounded-lg bg-slate-50 py-2"><p className="text-lg font-semibold tabular-nums">{v}</p><p className="text-[11px] text-muted-foreground">{l}</p></div>)}
              </div>
              <p className="mt-3 text-xs text-slate-600">{d.jobs.map((j) => `${j.title} (${j.company_name})`).join(" · ") || "No jobs linked"}</p>
              <div className="mt-3 flex justify-end gap-1">
                <Button variant="ghost" size="sm" onClick={() => setDlg({ open: true, drive: d })} data-testid="drive-edit-button"><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="sm" className="text-red-600" onClick={() => setDel(d)} data-testid="drive-delete-button"><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
          ))}
        </div>
      </DataState>
      <DriveDialog open={dlg.open} drive={dlg.drive} onClose={() => setDlg({ open: false, drive: null })} onSaved={() => { setDlg({ open: false, drive: null }); reload(); }} />
      <AlertDialog open={!!del} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete "{del?.title}"?</AlertDialogTitle><AlertDialogDescription>Applications and jobs are not affected.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={remove} data-testid="drive-delete-confirm">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function CollegeApplications() {
  const { me } = useMe();
  const [status, setStatus] = useState("");
  const [dept, setDept] = useState("");
  const { data, loading, error } = useFetch(`/college/applications?status=${status}&department=${dept}`, [status, dept]);
  return (
    <div>
      <PageHeader title="Applications" subtitle="Every application from your students." />
      <div className="mb-5 flex flex-wrap gap-3">
        <Select value={status || "all"} onValueChange={(v) => setStatus(v === "all" ? "" : v)}><SelectTrigger className="w-56" data-testid="college-app-status-filter"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{APP_STATUSES.map((s) => <SelectItem key={s} value={s}>{s.replace(/_/g, " ")}</SelectItem>)}</SelectContent></Select>
        <Select value={dept || "all"} onValueChange={(v) => setDept(v === "all" ? "" : v)}><SelectTrigger className="w-48" data-testid="college-app-dept-filter"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All departments</SelectItem>{(me.org?.departments || []).map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent></Select>
      </div>
      <DataState loading={loading && !data} error={error} empty={!data?.length} emptyTitle="No applications">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Dept</TableHead><TableHead>Job</TableHead><TableHead>Company</TableHead><TableHead>Score</TableHead><TableHead>Status</TableHead><TableHead>Updated</TableHead></TableRow></TableHeader>
            <TableBody>{data?.map((a) => <TableRow key={a.id} data-testid="college-application-row"><TableCell className="font-medium">{a.student_name}</TableCell><TableCell>{a.department}</TableCell><TableCell>{a.job_title}</TableCell><TableCell>{a.company_name}</TableCell><TableCell className="tabular-nums">{a.score_pct ?? "—"}</TableCell><TableCell><StatusBadge status={a.status} /></TableCell><TableCell>{fmtDate(a.updated_at)}</TableCell></TableRow>)}</TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export function CollegeInterviews() {
  const { data, loading, error } = useFetch("/college/interviews");
  return (
    <div>
      <PageHeader title="Interview Tracking" />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No interviews scheduled for your students">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Company</TableHead><TableHead>Job</TableHead><TableHead>Round</TableHead><TableHead>When</TableHead><TableHead>Mode</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>{data?.map((i) => <TableRow key={i.id} data-testid="college-interview-row"><TableCell className="font-medium">{i.student_name}</TableCell><TableCell>{i.company_name}</TableCell><TableCell>{i.job_title}</TableCell><TableCell>{i.round}</TableCell><TableCell>{fmtDate(i.date)} {i.time}</TableCell><TableCell>{i.mode}</TableCell><TableCell><StatusBadge status={i.status} /></TableCell></TableRow>)}</TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}

export function CollegePlacements() {
  const { data, loading, error } = useFetch("/college/placements");
  return (
    <div>
      <PageHeader title="Offers & Placements" subtitle={data ? `${data.length} offers` : ""} />
      <DataState loading={loading} error={error} empty={!data?.length} emptyTitle="No offers yet">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Dept</TableHead><TableHead>Company</TableHead><TableHead>Role</TableHead><TableHead>Package</TableHead><TableHead>Joining</TableHead><TableHead>Offered</TableHead></TableRow></TableHeader>
            <TableBody>{data?.map((o) => <TableRow key={o.id} data-testid="college-offer-row"><TableCell className="font-medium">{o.student_name}</TableCell><TableCell>{o.department}</TableCell><TableCell>{o.company_name}</TableCell><TableCell>{o.job_title}</TableCell><TableCell className="tabular-nums">₹{o.package_lpa} LPA</TableCell><TableCell>{fmtDate(o.joining_date)}</TableCell><TableCell>{fmtDate(o.created_at)}</TableCell></TableRow>)}</TableBody>
          </Table>
        </TableWrap>
      </DataState>
    </div>
  );
}
