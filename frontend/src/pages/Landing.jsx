import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { Show } from "@clerk/react";
import { ArrowRight, CheckCircle2, ClipboardCheck, Lock, BarChart3, Users, Building2, GraduationCap, CalendarClock, Bell, ShieldCheck, Sparkles, Quote } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Logo } from "@/components/app/common";
import { API, inr } from "@/lib/api";

const NAVY = "#0f1f4b";

function Navbar() {
  const links = [["Features", "#features"], ["For Colleges", "#colleges"], ["For Companies", "#companies"], ["For Students", "#students"], ["Pricing", "#pricing"]];
  return (
    <header className="sticky top-0 z-40 border-b bg-white/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <nav className="hidden items-center gap-7 md:flex">
          {links.map(([l, h]) => <a key={h} href={h} className="text-sm text-slate-600 transition-colors hover:text-[#0f1f4b]" data-testid={`landing-nav-${h.slice(1)}`}>{l}</a>)}
        </nav>
        <div className="flex items-center gap-2">
          <Show when="signed-out">
            <Button asChild variant="ghost" size="sm" data-testid="landing-login-button"><Link to="/sign-in">Login</Link></Button>
            <Button asChild size="sm" className="rounded-full bg-[#0f1f4b] hover:bg-[#1a2f6b]" data-testid="landing-get-started-nav"><Link to="/sign-up">Get Started</Link></Button>
          </Show>
          <Show when="signed-in">
            <Button asChild size="sm" className="rounded-full bg-[#0f1f4b]" data-testid="landing-dashboard-button"><Link to="/app">Open dashboard</Link></Button>
          </Show>
        </div>
      </div>
    </header>
  );
}

function DashboardPreview() {
  const rows = [["Ananya R.", "CSE", 92, "Passed"], ["Vikram S.", "IT", 84, "Passed"], ["Meera K.", "ECE", 58, "Failed"], ["Arjun P.", "CSE", 77, "Passed"]];
  return (
    <div className="pm-card relative overflow-hidden p-0 shadow-[0_30px_80px_-30px_rgba(15,31,75,0.35)]" data-testid="hero-dashboard-preview">
      <div className="flex items-center gap-1.5 border-b bg-slate-50 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-slate-300" /><span className="h-2.5 w-2.5 rounded-full bg-slate-300" /><span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
        <span className="ml-3 text-[11px] text-slate-400">Recruiter · SDE Screening — illustrative preview</span>
      </div>
      <div className="grid grid-cols-3 gap-3 p-4">
        {[["Attempted", "412"], ["Passed", "268"], ["Shortlisted", "64"]].map(([l, v]) => (
          <div key={l} className="rounded-lg border p-3"><p className="text-[10px] uppercase tracking-wider text-slate-400">{l}</p><p className="mt-1 text-xl font-semibold text-[#0f1f4b]">{v}</p></div>
        ))}
      </div>
      <div className="px-4 pb-4">
        {rows.map(([n, d, s, st]) => (
          <div key={n} className="flex items-center justify-between border-t py-2.5 text-sm">
            <span className="font-medium text-slate-700">{n} <span className="ml-1 text-xs text-slate-400">{d}</span></span>
            <span className="flex items-center gap-3">
              <span className="font-mono text-xs text-slate-500">{s}%</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] ${st === "Passed" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"}`}>{st}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="pm-grid-bg absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
      <div className="relative mx-auto grid max-w-7xl gap-14 px-5 pb-20 pt-16 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pt-24">
        <div className="pm-fade-up">
          <span className="inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1 text-xs text-slate-600"><Sparkles className="h-3.5 w-3.5 text-[#7c3aed]" /> Assessment → Pass → Apply</span>
          <h1 className="mt-6 text-4xl font-semibold leading-[1.05] tracking-tight text-[#0f1f4b] sm:text-5xl lg:text-6xl" data-testid="hero-heading">Smarter Campus Placements Start Here.</h1>
          <p className="mt-6 max-w-xl text-base text-slate-600 md:text-lg">One platform connecting colleges, students, and companies through skill-based assessments and smarter recruitment.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg" className="rounded-full bg-[#0f1f4b] px-7 hover:bg-[#1a2f6b]" data-testid="hero-get-started"><Link to="/sign-up">Get Started <ArrowRight className="ml-1 h-4 w-4" /></Link></Button>
            <Button asChild size="lg" variant="outline" className="rounded-full px-7" data-testid="hero-explore"><a href="#how">Explore Platform</a></Button>
          </div>
          <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-500">
            {["Server-side scoring", "College-level data isolation", "Free for students"].map((t) => <span key={t} className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-[#2563eb]" />{t}</span>)}
          </div>
        </div>
        <div className="pm-fade-up [animation-delay:150ms]"><DashboardPreview /></div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    ["Company posts a job", "Set eligibility (CGPA, branches, backlogs, batch) and attach a mandatory assessment.", Building2],
    ["Student takes the test", "Timed assessment with question navigator, review marks and auto-submit.", ClipboardCheck],
    ["Pass to unlock Apply", "Scores are computed on the server. Only students who pass can apply.", Lock],
    ["Interview & offer", "Recruiters shortlist, schedule rounds and send offers. Colleges track it all.", CalendarClock],
  ];
  return (
    <section id="how" className="border-y bg-white py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <p className="text-sm font-medium text-[#7c3aed]">How it works</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-[#0f1f4b]">A recruitment pipeline where skill comes first.</h2>
        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {steps.map(([t, d, Icon], i) => (
            <div key={t} className="pm-card pm-lift p-6" data-testid={`how-step-${i + 1}`}>
              <div className="flex items-center justify-between"><Icon className="h-5 w-5 text-[#2563eb]" /><span className="font-mono text-xs text-slate-400">0{i + 1}</span></div>
              <p className="mt-6 font-semibold text-[#0f1f4b]">{t}</p>
              <p className="mt-2 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Features() {
  const f = [
    [ClipboardCheck, "Assessment builder", "MCQ, multi-select, true/false, short answer and coding questions across six categories."],
    [ShieldCheck, "Pass-to-apply gate", "Enforced on the backend — direct API calls can't skip the assessment."],
    [Users, "Applicant pipeline", "Filter by score, view resumes, shortlist, interview and offer in one place."],
    [CalendarClock, "Interview rounds", "Aptitude, Technical, HR and Final rounds with feedback and ratings."],
    [BarChart3, "Placement analytics", "Department-wise stats, conversion funnels and package insights with CSV export."],
    [Bell, "In-app notifications", "Students, recruiters and TPOs get notified at every step."],
  ];
  return (
    <section id="features" className="py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <p className="text-sm font-medium text-[#7c3aed]">Features</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#0f1f4b]">Everything a placement season needs.</h2>
        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {f.map(([Icon, t, d]) => (
            <div key={t} className="bg-white p-7 transition-colors hover:bg-slate-50">
              <Icon className="h-5 w-5 text-[#7c3aed]" />
              <p className="mt-5 font-semibold text-[#0f1f4b]">{t}</p>
              <p className="mt-2 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Audience({ id, icon: Icon, eyebrow, title, points, flip }) {
  return (
    <section id={id} className="py-14">
      <div className={`mx-auto grid max-w-7xl items-center gap-10 px-5 sm:px-8 lg:grid-cols-2 ${flip ? "lg:[&>*:first-child]:order-2" : ""}`}>
        <div>
          <span className="inline-flex items-center gap-2 text-sm font-medium text-[#2563eb]"><Icon className="h-4 w-4" />{eyebrow}</span>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#0f1f4b]">{title}</h2>
        </div>
        <ul className="pm-card divide-y">
          {points.map((p) => <li key={p} className="flex items-start gap-3 px-6 py-4 text-sm text-slate-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#7c3aed]" />{p}</li>)}
        </ul>
      </div>
    </section>
  );
}

const SAMPLE_CHART = [{ d: "CSE", v: 86 }, { d: "IT", v: 78 }, { d: "ECE", v: 64 }, { d: "EEE", v: 52 }, { d: "MECH", v: 41 }];

function AnalyticsPreview() {
  return (
    <section className="bg-[#0f1f4b] py-24 text-white">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-2">
        <div>
          <p className="text-sm font-medium text-violet-300">Placement analytics</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">See your season at a glance.</h2>
          <p className="mt-4 text-slate-300">Department-wise placement rates, assessment pass percentages, interview-to-offer conversion and package insights — exportable to CSV.</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/5 p-6" data-testid="analytics-preview">
          <p className="mb-4 text-xs text-slate-400">Placement % by department · illustrative data</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={SAMPLE_CHART}>
                <CartesianGrid stroke="rgba(255,255,255,0.08)" vertical={false} />
                <XAxis dataKey="d" stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: "rgba(255,255,255,0.05)" }} />
                <Bar dataKey="v" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
}

function Testimonials() {
  const t = [["The pass-to-apply gate cut our screening time dramatically.", "Sample HR Lead", "Sample Tech Company"],
    ["Every drive, every student, every offer — finally in one dashboard.", "Sample Placement Officer", "Sample Engineering College"],
    ["I knew exactly where I stood after every assessment.", "Sample Student", "B.Tech CSE"]];
  return (
    <section className="py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <p className="text-sm font-medium text-[#7c3aed]">Testimonials</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#0f1f4b]">What teams could say</h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {t.map(([q, n, r]) => (
            <figure key={n} className="pm-card p-6" data-testid="testimonial-card">
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-700">Sample testimonial</span>
              <Quote className="mt-4 h-5 w-5 text-slate-300" />
              <blockquote className="mt-2 text-slate-700">{q}</blockquote>
              <figcaption className="mt-5 text-sm"><span className="font-medium text-[#0f1f4b]">{n}</span> · <span className="text-slate-500">{r}</span></figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  const [plans, setPlans] = useState([]);
  const [aud, setAud] = useState("college");
  useEffect(() => {
    fetch(`${API}/billing/plans`).then((r) => r.json()).then(setPlans).catch(() => setPlans([]));
  }, []);
  const list = plans.filter((p) => p.audience === aud);
  return (
    <section id="pricing" className="border-y bg-white py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-sm font-medium text-[#7c3aed]">Pricing</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#0f1f4b]">Simple plans. Free for students.</h2>
          </div>
          <div className="inline-flex rounded-full border p-1">
            {["college", "company"].map((a) => (
              <button key={a} onClick={() => setAud(a)} data-testid={`pricing-toggle-${a}`} className={`rounded-full px-4 py-1.5 text-sm capitalize transition-colors ${aud === a ? "bg-[#0f1f4b] text-white" : "text-slate-600"}`}>{a === "college" ? "Colleges" : "Companies"}</button>
            ))}
          </div>
        </div>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {list.map((p, i) => (
            <div key={p.id} className={`pm-card pm-lift flex flex-col p-7 ${i === 1 ? "border-[#7c3aed] ring-1 ring-[#7c3aed]" : ""}`} data-testid={`pricing-plan-${p.id}`}>
              <p className="font-semibold text-[#0f1f4b]">{p.name}</p>
              <p className="mt-4 text-3xl font-semibold text-[#0f1f4b]">{p.price ? inr(p.price) : "Free"}<span className="text-sm font-normal text-slate-500">{p.price ? ` / ${p.period}` : ""}</span></p>
              <ul className="mt-6 flex-1 space-y-2.5">
                {p.features.map((f) => <li key={f} className="flex gap-2 text-sm text-slate-600"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" />{f}</li>)}
              </ul>
              <Button asChild className={`mt-7 rounded-full ${i === 1 ? "bg-[#7c3aed] hover:bg-[#6d28d9]" : "bg-[#0f1f4b]"}`}><Link to="/sign-up">Choose {p.name}</Link></Button>
            </div>
          ))}
        </div>
        <p className="mt-6 text-xs text-slate-500">Students always get free access to job browsing, assessments and applications. Prices in INR, payments via Razorpay.</p>
      </div>
    </section>
  );
}

function FAQ() {
  const qs = [
    ["Can a student apply without passing the assessment?", "No. The backend verifies eligibility and a passed attempt before accepting any application — even direct API requests are rejected."],
    ["Who scores the assessment?", "Objective questions and short answers are scored automatically on the server. Correct answers are never sent to the student's browser."],
    ["Can colleges see other colleges' students?", "No. Each college only sees and manages its own students and placement data."],
    ["Do colleges and companies need approval?", "Yes. A PlaceMate Super Admin reviews every college and company registration before restricted features unlock."],
    ["Is PlaceMate free for students?", "Yes — browsing jobs, taking assessments and applying are always free for students."],
  ];
  return (
    <section className="py-24">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 sm:px-8 lg:grid-cols-[1fr_1.4fr]">
        <div><p className="text-sm font-medium text-[#7c3aed]">FAQ</p><h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#0f1f4b]">Questions, answered.</h2></div>
        <Accordion type="single" collapsible className="pm-card px-6">
          {qs.map(([q, a], i) => (
            <AccordionItem key={q} value={`q${i}`} className={i === qs.length - 1 ? "border-b-0" : ""}>
              <AccordionTrigger className="text-left text-[#0f1f4b]" data-testid={`faq-item-${i}`}>{q}</AccordionTrigger>
              <AccordionContent className="text-slate-600">{a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="border-t bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-center md:justify-between">
        <div><Logo /><p className="mt-2 text-sm text-slate-500">Contact: [contact@placemate.example]</p></div>
        <div className="flex gap-6 text-sm text-slate-600">
          <Link to="/privacy" data-testid="footer-privacy">Privacy Policy</Link>
          <Link to="/terms" data-testid="footer-terms">Terms</Link>
        </div>
        <p className="text-xs text-slate-400">© {new Date().getFullYear()} PlaceMate</p>
      </div>
    </footer>
  );
}

export function LegalPage({ title }) {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="mx-auto max-w-3xl px-5 py-16">
        <h1 className="text-3xl font-semibold text-[#0f1f4b]">{title}</h1>
        <p className="mt-4 text-slate-600">[Placeholder] Your official {title.toLowerCase()} text goes here. Replace this with the policy approved by your legal team.</p>
      </div>
      <Footer />
    </div>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen bg-background" style={{ color: NAVY }}>
      <Navbar />
      <Hero />
      <HowItWorks />
      <Features />
      <Audience id="students" icon={GraduationCap} eyebrow="For Students" title="Prove your skills. Unlock the jobs you deserve."
        points={["See exactly which jobs you're eligible for and why", "Take timed assessments with instant, fair results", "Apply in one click once you pass", "Track every application, interview and offer live"]} />
      <Audience id="colleges" icon={Building2} eyebrow="For Colleges" title="Run your entire placement season from one portal." flip
        points={["Add students manually or bulk-import from CSV/Excel", "Verify profiles and track placement status", "Create placement drives with eligibility rules", "Department-wise analytics and CSV reports"]} />
      <Audience id="companies" icon={Users} eyebrow="For Companies" title="Meet only candidates who've already proven themselves."
        points={["Post jobs with precise eligibility criteria", "Build assessments with six question categories", "Filter applicants by score and review resumes", "Schedule multi-round interviews and send offers"]} />
      <AnalyticsPreview />
      <Testimonials />
      <Pricing />
      <FAQ />
      <Footer />
    </div>
  );
}
