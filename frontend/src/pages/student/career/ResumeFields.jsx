import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Section, Field } from "@/components/app/common";

export const EMPTY = {
  personal: { name: "", email: "", phone: "", location: "", linkedin: "", github: "", portfolio: "" }, summary: "", objective: "",
  education: [], technical_skills: [], soft_skills: [], projects: [], internships: [], experience: [], certifications: [], achievements: [], languages: [],
};
const PERSONAL = [["name", "Full name"], ["email", "Email"], ["phone", "Phone"], ["location", "City"], ["linkedin", "LinkedIn URL"], ["github", "GitHub URL"], ["portfolio", "Portfolio URL"]];
const WORK = [["role", "Role"], ["company", "Organisation"], ["start", "From"], ["end", "To"]];
export const LISTS = {
  education: { title: "Education", add: "Add education", fields: [["degree", "Degree / course"], ["institution", "College / school"], ["department", "Department"], ["start", "From"], ["end", "To"], ["cgpa", "CGPA / %"]] },
  projects: { title: "Projects", add: "Add project", text: true, fields: [["title", "Project title"], ["tech", "Technologies used"], ["link", "Link"]] },
  internships: { title: "Internships", add: "Add internship", text: true, fields: WORK },
  experience: { title: "Work experience", add: "Add work experience", text: true, fields: WORK },
  certifications: { title: "Certifications", add: "Add certification", fields: [["name", "Certificate"], ["issuer", "Issued by"], ["year", "Year"]] },
};
const newId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function ListText({ value, onChange, lines, rows = 3, placeholder, testid }) {
  const sep = lines ? "\n" : ", ";
  const parse = (s) => s.split(lines ? "\n" : ",").map((x) => x.trim()).filter(Boolean);
  const [text, setText] = useState((value || []).join(sep));
  useEffect(() => {
    setText((cur) => (parse(cur).join("|") === (value || []).join("|") ? cur : (value || []).join(sep)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const change = (e) => {
    setText(e.target.value);
    onChange(parse(e.target.value));
  };
  return lines ? <Textarea rows={rows} value={text} onChange={change} placeholder={placeholder} data-testid={testid} />
    : <Input value={text} onChange={change} placeholder={placeholder} data-testid={testid} />;
}

function Entries({ k, items, onChange, mode }) {
  const cfg = LISTS[k];
  const patch = (i, p) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Section title={cfg.title} actions={<Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, { id: newId() }])} data-testid={`resume-add-${k}`}><Plus className="h-4 w-4" /> {cfg.add}</Button>}>
      {items.length === 0 && <p className="text-sm text-muted-foreground">Nothing added yet.</p>}
      <div className="space-y-4">
        {items.map((it, i) => (
          <div key={it.id || i} className="rounded-lg border p-4" data-testid={`resume-${k}-item`}>
            <div className="grid gap-3 sm:grid-cols-2">
              {cfg.fields.map(([f, label]) => <Field key={f} label={label}><Input value={it[f] || ""} onChange={(e) => patch(i, { [f]: e.target.value })} data-testid={`resume-${k}-${f}-${i}`} /></Field>)}
            </div>
            {cfg.text && (mode === "data"
              ? <div className="mt-3"><Field label="What you did, in your own words"><Textarea rows={3} value={it.description || ""} onChange={(e) => patch(i, { description: e.target.value })} data-testid={`resume-${k}-description-${i}`} /></Field></div>
              : <div className="mt-3"><Field label="Bullet points" hint="One per line"><ListText lines rows={4} value={it.bullets || []} onChange={(v) => patch(i, { bullets: v })} testid={`resume-${k}-bullets-${i}`} /></Field></div>)}
            <Button type="button" variant="ghost" size="sm" className="mt-2 text-red-600" onClick={() => onChange(items.filter((_, j) => j !== i))} data-testid={`resume-${k}-delete-${i}`}><Trash2 className="h-4 w-4" /> Remove</Button>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function ResumeFields({ value: c, onChange, mode }) {
  const set = (k, v) => onChange({ ...c, [k]: v });
  return (
    <div className="space-y-6">
      <Section title="Personal details">
        <div className="grid gap-4 sm:grid-cols-2">
          {PERSONAL.map(([k, label]) => <Field key={k} label={label}><Input value={c.personal[k] || ""} onChange={(e) => set("personal", { ...c.personal, [k]: e.target.value })} data-testid={`resume-personal-${k}`} /></Field>)}
        </div>
      </Section>
      <Section title="Summary and objective">
        <div className="space-y-4">
          <Field label="Professional summary" hint={mode === "data" ? "Optional. AI can write this from your details." : undefined}><Textarea rows={3} value={c.summary} onChange={(e) => set("summary", e.target.value)} data-testid="resume-summary" /></Field>
          <Field label="Career objective" hint={mode === "data" ? "Optional. AI can write this from your details." : undefined}><Textarea rows={2} value={c.objective} onChange={(e) => set("objective", e.target.value)} data-testid="resume-objective" /></Field>
        </div>
      </Section>
      <Entries k="education" items={c.education} onChange={(v) => set("education", v)} mode={mode} />
      <Section title="Skills">
        <div className="space-y-4">
          <Field label="Technical skills" hint="Comma separated"><ListText value={c.technical_skills} onChange={(v) => set("technical_skills", v)} testid="resume-technical-skills" /></Field>
          <Field label="Soft skills" hint="Comma separated"><ListText value={c.soft_skills} onChange={(v) => set("soft_skills", v)} testid="resume-soft-skills" /></Field>
        </div>
      </Section>
      {["projects", "internships", "experience", "certifications"].map((k) => <Entries key={k} k={k} items={c[k]} onChange={(v) => set(k, v)} mode={mode} />)}
      <Section title="Achievements and languages">
        <div className="space-y-4">
          <Field label="Achievements" hint="One per line"><ListText lines value={c.achievements} onChange={(v) => set("achievements", v)} testid="resume-achievements" /></Field>
          <Field label="Languages" hint="Comma separated"><ListText value={c.languages} onChange={(v) => set("languages", v)} testid="resume-languages" /></Field>
        </div>
      </Section>
    </div>
  );
}
