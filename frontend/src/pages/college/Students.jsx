import { useRef, useState } from "react";
import { toast } from "sonner";
import { Plus, Upload, Search, BadgeCheck, Pencil, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, Section, Field, StatusBadge, DataState, TableWrap, LoadingBlock, Spinner } from "@/components/app/common";
import { useApi, useFetch, errMsg, fmtDate } from "@/lib/api";
import { useMe } from "@/context/MeContext";

const EMPTY = { name: "", email: "", phone: "", department: "", course: "B.Tech", graduation_year: new Date().getFullYear() + 1, cgpa: "", backlogs: 0, placement_status: "unplaced" };

function StudentDialog({ open, student, onClose, onSaved, departments }) {
  const api = useApi();
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [lastKey, setLastKey] = useState(null);
  const key = open ? student?.id || "new" : null;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) setF(student ? { ...EMPTY, ...student } : EMPTY);
  }
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f, graduation_year: Number(f.graduation_year), cgpa: Number(f.cgpa), backlogs: Number(f.backlogs) };
      student ? await api.put(`/college/students/${student.id}`, body) : await api.post("/college/students", body);
      toast.success(student ? "Student updated" : "Student added");
      onSaved();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const inp = (k, l, type = "text") => <Field label={l}><Input required={k !== "phone"} type={type} step={k === "cgpa" ? "0.01" : undefined} value={f[k] ?? ""} disabled={k === "email" && !!student?.user_id} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`student-form-${k}`} /></Field>;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>{student ? "Edit student" : "Add student"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid grid-cols-2 gap-3">
          {inp("name", "Full name")}{inp("email", "Email", "email")}{inp("phone", "Phone")}
          <Field label="Department"><Select value={f.department} onValueChange={(v) => setF({ ...f, department: v })}><SelectTrigger data-testid="student-form-department"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent></Select></Field>
          {inp("course", "Course")}{inp("graduation_year", "Graduation year", "number")}{inp("cgpa", "CGPA", "number")}{inp("backlogs", "Active backlogs", "number")}
          <Field label="Placement status"><Select value={f.placement_status} onValueChange={(v) => setF({ ...f, placement_status: v })}><SelectTrigger data-testid="student-form-placement"><SelectValue /></SelectTrigger><SelectContent>{["unplaced", "placed", "opted_out"].map((s) => <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>)}</SelectContent></Select></Field>
          <DialogFooter className="col-span-2"><Button type="submit" disabled={busy || !f.department} className="bg-[#0f1f4b]" data-testid="student-form-submit">{busy && <Spinner />} Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const TEMPLATE = "name,email,phone,department,course,graduation_year,cgpa,backlogs\nAsha Verma,asha@example.com,9876543210,CSE,B.Tech,2027,8.4,0\n";

function BulkDialog({ open, onClose, onDone }) {
  const api = useApi();
  const ref = useRef();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { data } = await api.post("/college/students/bulk", fd);
      setResult(data);
      toast.success(`${data.created} added, ${data.updated} updated`);
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); ref.current.value = ""; }
  };
  const tpl = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv" }));
    a.download = "placemate_students_template.csv";
    a.click();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setResult(null); onClose(); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Bulk upload students</DialogTitle><DialogDescription>CSV or Excel (.xlsx) with columns: name, email, department, course, graduation_year, cgpa (phone and backlogs optional). Existing emails are updated.</DialogDescription></DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={tpl} data-testid="bulk-template-download"><Download className="h-4 w-4" /> Template</Button>
          <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => upload(e.target.files[0])} data-testid="bulk-file-input" />
          <Button className="bg-[#0f1f4b]" disabled={busy} onClick={() => ref.current.click()} data-testid="bulk-upload-button">{busy ? <Spinner /> : <Upload className="h-4 w-4" />} Choose file</Button>
        </div>
        {result && (
          <div className="rounded-lg border p-3 text-sm" data-testid="bulk-result">
            <p>{result.created} created · {result.updated} updated · {result.errors.length} errors</p>
            {result.errors.slice(0, 8).map((e) => <p key={e.row} className="text-xs text-red-600">Row {e.row}: {e.error}</p>)}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HistorySheet({ sid, onClose }) {
  const { data, loading } = useFetch(sid ? `/college/students/${sid}` : null, [sid]);
  return (
    <Sheet open={!!sid} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="student-history-sheet">
        {loading || !data ? <LoadingBlock /> : (
          <div className="space-y-5">
            <SheetHeader><SheetTitle>{data.student.name}</SheetTitle><p className="text-sm text-muted-foreground">{data.student.email} · {data.student.department} · CGPA {data.student.cgpa}</p></SheetHeader>
            <Section title={`Applications (${data.applications.length})`}>{data.applications.length === 0 ? <p className="text-sm text-muted-foreground">None</p> : data.applications.map((a) => <div key={a.id} className="flex justify-between border-b py-2 text-sm last:border-0"><span>{a.job_title}<span className="block text-xs text-muted-foreground">{a.company_name} · {fmtDate(a.created_at)}</span></span><StatusBadge status={a.status} /></div>)}</Section>
            <Section title={`Assessments (${data.attempts.length})`}>{data.attempts.map((t) => <div key={t.id} className="flex justify-between border-b py-2 text-sm last:border-0"><span>Attempt #{t.attempt_no}</span><span className="flex gap-2">{t.pct}% <StatusBadge status={t.passed ? "passed" : "failed"} /></span></div>)}</Section>
            <Section title={`Interviews (${data.interviews.length})`}>{data.interviews.map((i) => <div key={i.id} className="flex justify-between border-b py-2 text-sm last:border-0"><span>{i.company_name} · {i.round}</span><StatusBadge status={i.status} /></div>)}</Section>
            <Section title={`Offers (${data.offers.length})`}>{data.offers.map((o) => <p key={o.id} className="text-sm">{o.company_name} — ₹{o.package_lpa} LPA</p>)}</Section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function CollegeStudents() {
  const api = useApi();
  const { me } = useMe();
  const departments = me.org?.departments || [];
  const [f, setF] = useState({ q: "", department: "", graduation_year: "", min_cgpa: "", placement_status: "" });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, loading, error, reload } = useFetch(`/college/students?${qs}`, [qs]);
  const [edit, setEdit] = useState({ open: false, student: null });
  const [bulk, setBulk] = useState(false);
  const [hist, setHist] = useState(null);
  const verify = async (s) => {
    try {
      await api.post(`/college/students/${s.id}/verify`, { verified: !s.verified });
      reload();
    } catch (e) { toast.error(errMsg(e)); }
  };
  const sel = (k, opts, ph) => <Select value={f[k] || "all"} onValueChange={(v) => setF({ ...f, [k]: v === "all" ? "" : v })}><SelectTrigger data-testid={`students-filter-${k}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{ph}</SelectItem>{opts.map((o) => <SelectItem key={o} value={String(o)}>{String(o).replace("_", " ")}</SelectItem>)}</SelectContent></Select>;
  return (
    <div>
      <PageHeader title="Student Management" subtitle={data ? `${data.length} students` : ""}
        actions={<><Button variant="outline" onClick={() => setBulk(true)} data-testid="students-bulk-button"><Upload className="h-4 w-4" /> Bulk upload</Button><Button className="bg-[#0f1f4b]" onClick={() => setEdit({ open: true, student: null })} data-testid="students-add-button"><Plus className="h-4 w-4" /> Add student</Button></>} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input className="pl-9" placeholder="Name or email" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} data-testid="students-search" /></div>
        {sel("department", departments, "All departments")}
        <Input type="number" placeholder="Graduation year" value={f.graduation_year} onChange={(e) => setF({ ...f, graduation_year: e.target.value })} data-testid="students-filter-year" />
        <Input type="number" step="0.1" placeholder="Min CGPA" value={f.min_cgpa} onChange={(e) => setF({ ...f, min_cgpa: e.target.value })} data-testid="students-filter-cgpa" />
        {sel("placement_status", ["unplaced", "placed", "opted_out"], "Any placement status")}
      </div>
      <DataState loading={loading && !data} error={error} empty={!data?.length} emptyTitle="No students found" emptyText="Add students manually or bulk upload a CSV/Excel file.">
        <TableWrap>
          <Table>
            <TableHeader><TableRow><TableHead>Student</TableHead><TableHead>Dept</TableHead><TableHead>Batch</TableHead><TableHead>CGPA</TableHead><TableHead>Backlogs</TableHead><TableHead>Account</TableHead><TableHead>Verified</TableHead><TableHead>Placement</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {data?.map((s) => (
                <TableRow key={s.id} data-testid="student-row">
                  <TableCell><button className="text-left" onClick={() => setHist(s.id)} data-testid="student-open-history"><p className="font-medium text-[#0f1f4b] hover:underline">{s.name}</p><p className="text-xs text-muted-foreground">{s.email}</p></button></TableCell>
                  <TableCell>{s.department}</TableCell><TableCell>{s.graduation_year}</TableCell><TableCell className="tabular-nums">{s.cgpa}</TableCell><TableCell>{s.backlogs}</TableCell>
                  <TableCell>{s.user_id ? <span className="text-xs text-emerald-700">Registered</span> : <span className="text-xs text-slate-400">Not yet</span>}</TableCell>
                  <TableCell><button onClick={() => verify(s)} data-testid="student-verify-toggle" className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${s.verified ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}><BadgeCheck className="h-3.5 w-3.5" />{s.verified ? "Verified" : "Verify"}</button></TableCell>
                  <TableCell><StatusBadge status={s.placement_status} /></TableCell>
                  <TableCell><Button variant="ghost" size="icon" onClick={() => setEdit({ open: true, student: s })} data-testid="student-edit-button"><Pencil className="h-4 w-4" /></Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      </DataState>
      <StudentDialog open={edit.open} student={edit.student} departments={departments} onClose={() => setEdit({ open: false, student: null })} onSaved={() => { setEdit({ open: false, student: null }); reload(); }} />
      <BulkDialog open={bulk} onClose={() => setBulk(false)} onDone={reload} />
      <HistorySheet sid={hist} onClose={() => setHist(null)} />
    </div>
  );
}
