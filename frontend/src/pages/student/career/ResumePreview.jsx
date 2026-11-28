const MAIN = ["summary", "objective", "skills", "experience", "internships", "projects", "education", "certifications", "achievements", "languages"];
export const TEMPLATES = {
  modern: { label: "Modern Professional", font: "Helvetica, Arial, sans-serif", accent: "#0f1f4b", rule: "#7c3aed", center: false, upper: true, order: MAIN },
  minimal_ats: { label: "Minimal ATS", font: "Helvetica, Arial, sans-serif", accent: "#000000", rule: "#000000", center: true, upper: true, order: MAIN },
  fresher: { label: "Fresher Resume", font: "'Times New Roman', Times, serif", accent: "#1e3a8a", rule: "#1e3a8a", center: true, upper: false,
    order: ["objective", "summary", "education", "skills", "projects", "internships", "experience", "certifications", "achievements", "languages"] },
  technical: { label: "Technical Resume", font: "Helvetica, Arial, sans-serif", accent: "#0f766e", rule: "#0f766e", center: false, upper: true,
    order: ["summary", "objective", "skills", "projects", "experience", "internships", "education", "certifications", "achievements", "languages"] },
};
const TITLES = { summary: "Professional Summary", objective: "Career Objective", skills: "Skills", experience: "Work Experience", internships: "Internships",
  projects: "Projects", education: "Education", certifications: "Certifications", achievements: "Achievements", languages: "Languages" };
const join = (parts, sep = ", ") => parts.filter(Boolean).join(sep);

export function ResumePreview({ content: c, template }) {
  const t = TEMPLATES[template] || TEMPLATES.modern;
  const p = c.personal || {};
  const Head = ({ k }) => (
    <h3 className="mb-1 mt-3 border-b pb-0.5 text-[11px] font-bold" style={{ color: t.accent, borderColor: t.rule, letterSpacing: t.upper ? "0.06em" : 0 }}>{t.upper ? TITLES[k].toUpperCase() : TITLES[k]}</h3>
  );
  const Line = ({ left, right }) => <div className="mt-1 flex justify-between gap-3"><span className="font-bold">{left}</span>{right && <span className="shrink-0 text-slate-500">{right}</span>}</div>;
  const Bullets = ({ items }) => <ul className="ml-4 list-disc">{items.map((b, i) => <li key={i}>{b}</li>)}</ul>;
  const entries = (k) => c[k]?.length > 0 && (
    <div key={k}><Head k={k} />
      {c[k].map((e, i) => {
        const bullets = (e.bullets || []).filter(Boolean);
        return (
          <div key={e.id || i}>
            {k === "projects" ? <Line left={<>{e.title}{e.tech && <span className="font-normal">  |  {e.tech}</span>}</>} right={e.link} /> : <Line left={join([e.role, e.company])} right={join([e.start, e.end], " - ")} />}
            {bullets.length > 0 ? <Bullets items={bullets} /> : e.description && <p>{e.description}</p>}
          </div>
        );
      })}
    </div>
  );
  const render = {
    summary: () => c.summary && <div key="summary"><Head k="summary" /><p>{c.summary}</p></div>,
    objective: () => c.objective && <div key="objective"><Head k="objective" /><p>{c.objective}</p></div>,
    skills: () => (c.technical_skills?.length > 0 || c.soft_skills?.length > 0) && (
      <div key="skills"><Head k="skills" />
        {c.technical_skills?.length > 0 && <p><span className="font-bold">Technical:</span> {c.technical_skills.join(", ")}</p>}
        {c.soft_skills?.length > 0 && <p><span className="font-bold">Soft skills:</span> {c.soft_skills.join(", ")}</p>}
      </div>
    ),
    education: () => c.education?.length > 0 && (
      <div key="education"><Head k="education" />
        {c.education.map((e, i) => <div key={e.id || i}><Line left={join([e.degree, e.department])} right={join([e.start, e.end], " - ")} /><p>{join([e.institution, e.cgpa && `CGPA / %: ${e.cgpa}`], "  |  ")}</p></div>)}
      </div>
    ),
    experience: () => entries("experience"),
    internships: () => entries("internships"),
    projects: () => entries("projects"),
    certifications: () => c.certifications?.length > 0 && <div key="certifications"><Head k="certifications" /><Bullets items={c.certifications.map((x) => join([x.name, x.issuer, x.year]))} /></div>,
    achievements: () => c.achievements?.length > 0 && <div key="achievements"><Head k="achievements" /><Bullets items={c.achievements} /></div>,
    languages: () => c.languages?.length > 0 && <div key="languages"><Head k="languages" /><p>{c.languages.join(", ")}</p></div>,
  };
  return (
    <div className="mx-auto w-full max-w-[680px] bg-white p-8 text-[11px] leading-[1.45] text-slate-900 shadow-md ring-1 ring-slate-200" style={{ fontFamily: t.font }} data-testid="resume-preview">
      <div className={t.center ? "text-center" : ""}>
        <h2 className="text-[22px] font-bold leading-tight" style={{ color: t.accent }} data-testid="resume-preview-name">{p.name || "Your name"}</h2>
        <p className="mt-1 break-words text-[10px] text-slate-600">{join([p.email, p.phone, p.location, p.linkedin, p.github, p.portfolio], "  |  ")}</p>
      </div>
      {t.order.map((k) => render[k]())}
    </div>
  );
}
