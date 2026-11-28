import { Link } from "react-router-dom";
import { Inbox, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

export const Logo = ({ to = "/", light = false }) => (
  <Link to={to} className="flex items-center gap-2" data-testid="brand-logo">
    <span className="relative grid h-8 w-8 place-items-center rounded-lg bg-[#0f1f4b] text-white">
      <span className="text-sm font-bold">P</span>
      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#7c3aed]" />
    </span>
    <span className={`text-lg font-semibold tracking-tight ${light ? "text-white" : "text-[#0f1f4b]"}`}>PlaceMate</span>
  </Link>
);

export const PageHeader = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-[#0f1f4b] sm:text-3xl" data-testid="page-title">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

export const StatCard = ({ label, value, icon: Icon, hint, testid }) => (
  <div className="pm-card pm-lift p-5" data-testid={testid}>
    <div className="flex items-start justify-between">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      {Icon && <Icon className="h-4 w-4 text-[#7c3aed]" />}
    </div>
    <p className="mt-3 text-3xl font-semibold tabular-nums text-[#0f1f4b]">{value ?? "—"}</p>
    {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
  </div>
);

export const StatGrid = ({ children }) => <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{children}</div>;

const STATUS_STYLES = {
  applied: "bg-slate-100 text-slate-700",
  under_review: "bg-blue-50 text-blue-700",
  shortlisted: "bg-violet-50 text-violet-700",
  interview_scheduled: "bg-indigo-50 text-indigo-700",
  interview_completed: "bg-sky-50 text-sky-700",
  selected: "bg-emerald-50 text-emerald-700",
  offered: "bg-emerald-100 text-emerald-800",
  hired: "bg-emerald-600 text-white",
  rejected: "bg-red-50 text-red-700",
  published: "bg-emerald-50 text-emerald-700",
  approved: "bg-emerald-50 text-emerald-700",
  active: "bg-emerald-50 text-emerald-700",
  placed: "bg-emerald-50 text-emerald-700",
  passed: "bg-emerald-50 text-emerald-700",
  completed: "bg-emerald-50 text-emerald-700",
  draft: "bg-slate-100 text-slate-600",
  pending: "bg-amber-50 text-amber-700",
  paused: "bg-amber-50 text-amber-700",
  in_progress: "bg-amber-50 text-amber-700",
  scheduled: "bg-indigo-50 text-indigo-700",
  upcoming: "bg-indigo-50 text-indigo-700",
  closed: "bg-slate-200 text-slate-700",
  failed: "bg-red-50 text-red-700",
  malpractice: "bg-red-600 text-white",
  flag_cleared: "bg-slate-100 text-slate-600",
  paid: "bg-emerald-50 text-emerald-700",
  used_up: "bg-slate-100 text-slate-600",
  expired: "bg-slate-200 text-slate-700",
  suspended: "bg-red-50 text-red-700",
  cancelled: "bg-red-50 text-red-700",
  unplaced: "bg-slate-100 text-slate-600",
};

export const StatusBadge = ({ status, testid }) => (
  <Badge variant="outline" data-testid={testid} className={`whitespace-nowrap border-0 font-medium capitalize ${STATUS_STYLES[status] || "bg-slate-100 text-slate-700"}`}>
    {String(status || "—").replace(/_/g, " ")}
  </Badge>
);

export const EmptyState = ({ title, text, action, icon: Icon = Inbox }) => (
  <div className="pm-card flex flex-col items-center justify-center px-6 py-14 text-center" data-testid="empty-state">
    <div className="grid h-12 w-12 place-items-center rounded-full bg-violet-50"><Icon className="h-5 w-5 text-[#7c3aed]" /></div>
    <p className="mt-4 font-medium text-[#0f1f4b]">{title}</p>
    {text && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{text}</p>}
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const LoadingBlock = ({ rows = 4 }) => (
  <div className="space-y-3" data-testid="loading-skeleton">
    {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
  </div>
);

export const ErrorBox = ({ error }) => (
  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="error-box">{error}</div>
);

export const Spinner = () => <Loader2 className="h-4 w-4 animate-spin" />;

export const Section = ({ title, children, actions, className = "" }) => (
  <div className={`pm-card p-5 ${className}`}>
    {(title || actions) && (
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-[#0f1f4b]">{title}</h2>
        {actions}
      </div>
    )}
    {children}
  </div>
);

export const Field = ({ label, children, hint }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-medium text-slate-700">{label}</span>
    {children}
    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

export const DataState = ({ loading, error, empty, emptyTitle, emptyText, children }) => {
  if (loading) return <LoadingBlock />;
  if (error) return <ErrorBox error={error} />;
  if (empty) return <EmptyState title={emptyTitle} text={emptyText} />;
  return children;
};

export const TableWrap = ({ children }) => <div className="pm-card overflow-x-auto">{children}</div>;
