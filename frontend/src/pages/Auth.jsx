import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { SignIn, SignUp, useClerk } from "@clerk/react";
import { GraduationCap, Building2, Briefcase } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Logo, Field, Spinner, LoadingBlock } from "@/components/app/common";
import { useApi, errMsg, useFetch } from "@/lib/api";
import { useMe, ROLE_BASE } from "@/context/MeContext";

const AuthLayout = ({ children }) => (
  <div className="grid min-h-screen lg:grid-cols-2">
    <div className="hidden flex-col justify-between bg-[#0f1f4b] p-12 text-white lg:flex">
      <Logo light />
      <div>
        <h2 className="text-4xl font-semibold leading-tight tracking-tight">Assessment → Pass → Apply.</h2>
        <p className="mt-4 max-w-md text-slate-300">The skill-first campus placement platform for students, colleges and companies.</p>
      </div>
      <p className="text-xs text-slate-400">© PlaceMate</p>
    </div>
    <div className="flex flex-col items-center justify-center gap-6 p-6">
      <div className="lg:hidden"><Logo /></div>
      {children}
    </div>
  </div>
);

export const SignInPage = () => <AuthLayout><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></AuthLayout>;
export const SignUpPage = () => <AuthLayout><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></AuthLayout>;

export function RoleHome() {
  const { me, loading, error } = useMe();
  if (loading || (!me && !error)) return <div className="p-10"><LoadingBlock /></div>;
  if (error) return <div className="p-10 text-sm text-red-600" data-testid="me-error">{error}</div>;
  if (!me.user.role) return <Navigate to="/onboarding" replace />;
  return <Navigate to={ROLE_BASE[me.user.role]} replace />;
}

const ROLES = [
  ["student", "Student", "Browse jobs, take assessments, apply", GraduationCap],
  ["college", "College / TPO", "Manage students and placements", Building2],
  ["company", "Company / Recruiter", "Post jobs and hire with assessments", Briefcase],
];

const FORMS = {
  college: [["name", "College name"], ["official_email", "Official email", "email"], ["contact_person", "Contact person"], ["phone", "Phone number"], ["address", "Address"], ["website", "Website"]],
  company: [["name", "Company name"], ["official_email", "Official email", "email"], ["industry", "Industry"], ["website", "Website"], ["contact_person", "Contact person"], ["phone", "Phone number"]],
  student: [["full_name", "Full name"], ["phone", "Phone number"], ["course", "Course (e.g. B.Tech)"], ["graduation_year", "Graduation year", "number"], ["cgpa", "Current CGPA (0–10)", "number"]],
};

function StudentCollegeFields({ form, set }) {
  const { data: colleges, loading } = useFetch("/colleges/options");
  const college = (colleges || []).find((c) => c.id === form.college_id);
  if (loading) return <LoadingBlock rows={1} />;
  return (
    <>
      <Field label="College">
        <Select value={form.college_id || ""} onValueChange={(v) => set({ ...form, college_id: v, department: "" })}>
          <SelectTrigger data-testid="onboarding-college-select"><SelectValue placeholder={colleges?.length ? "Select your college" : "No approved colleges yet"} /></SelectTrigger>
          <SelectContent>{(colleges || []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Department">
        <Select value={form.department || ""} onValueChange={(v) => set({ ...form, department: v })} disabled={!college}>
          <SelectTrigger data-testid="onboarding-department-select"><SelectValue placeholder="Select department" /></SelectTrigger>
          <SelectContent>{(college?.departments || []).map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
    </>
  );
}

export function Onboarding() {
  const { me, refresh } = useMe();
  const api = useApi();
  const navigate = useNavigate();
  const { signOut } = useClerk();
  const [role, setRole] = useState("student");
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  if (me?.user.role) return <Navigate to={ROLE_BASE[me.user.role]} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { ...form };
      if (role === "student") {
        payload.graduation_year = Number(payload.graduation_year);
        payload.cgpa = Number(payload.cgpa);
      }
      await api.post("/onboarding", { role, [role]: payload });
      await refresh();
      toast.success("Registration complete");
      navigate(ROLE_BASE[role]);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-5 py-10">
        <div className="flex items-center justify-between"><Logo /><Button variant="ghost" size="sm" onClick={() => signOut()} data-testid="onboarding-signout">Sign out</Button></div>
        <h1 className="mt-10 text-3xl font-semibold tracking-tight text-[#0f1f4b]">Complete your registration</h1>
        <p className="mt-1 text-sm text-muted-foreground">Signed in as {me?.user.email}. Choose how you'll use PlaceMate.</p>
        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          {ROLES.map(([k, l, d, Icon]) => (
            <button key={k} type="button" onClick={() => { setRole(k); setForm({}); }} data-testid={`onboarding-role-${k}`}
              className={`pm-card pm-lift p-4 text-left ${role === k ? "border-[#7c3aed] ring-1 ring-[#7c3aed]" : ""}`}>
              <Icon className="h-5 w-5 text-[#7c3aed]" />
              <p className="mt-3 font-medium text-[#0f1f4b]">{l}</p>
              <p className="text-xs text-muted-foreground">{d}</p>
            </button>
          ))}
        </div>
        {role !== "student" && <p className="mt-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-800">{role === "college" ? "College" : "Company"} accounts are reviewed by a PlaceMate Super Admin before restricted features unlock.</p>}
        <form onSubmit={submit} className="pm-card mt-6 grid gap-4 p-6 sm:grid-cols-2" data-testid="onboarding-form">
          {role === "student" && <StudentCollegeFields form={form} set={setForm} />}
          {FORMS[role].map(([k, l, type]) => (
            <Field key={k} label={l}>
              <Input required={k !== "website"} type={type || "text"} step={k === "cgpa" ? "0.01" : undefined} value={form[k] || ""}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`onboarding-${k}-input`} />
            </Field>
          ))}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy} className="w-full bg-[#0f1f4b] sm:w-auto" data-testid="onboarding-submit">{busy && <Spinner />} Complete registration</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
