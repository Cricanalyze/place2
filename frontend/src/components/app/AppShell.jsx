import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { Bell, Menu, Clock, Ban } from "lucide-react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Logo, StatusBadge } from "@/components/app/common";
import { NAV, ROLE_LABEL } from "@/components/app/nav";
import { useMe, ROLE_BASE } from "@/context/MeContext";
import { useApi, fmtDateTime } from "@/lib/api";

const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, "-");

function SideNav({ role, onNavigate }) {
  const base = ROLE_BASE[role];
  return (
    <nav className="flex flex-col gap-0.5 px-3">
      {NAV[role].map(([label, to, Icon]) => (!to ? (
        <p key={label} className="mb-1 mt-5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400" data-testid={`nav-section-${slug(label)}`}>{label}</p>
      ) : (
        <NavLink key={to} to={to} end={[base, "/company/jobs", "/student/career"].includes(to)} onClick={onNavigate} data-testid={`nav-${slug(label)}`}
          className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? "bg-[#0f1f4b] text-white" : "text-slate-600 hover:bg-slate-100 hover:text-[#0f1f4b]"}`}>
          <Icon className="h-4 w-4 shrink-0" />
          {label}
        </NavLink>
      )))}
    </nav>
  );
}

function NotificationBell({ role }) {
  const { me, refresh } = useMe();
  const api = useApi();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const load = async () => setItems((await api.get("/notifications")).data.items.slice(0, 8));
  const open = async (n) => {
    await api.post(`/notifications/${n.id}/read`);
    refresh();
    if (n.link && n.link !== "/") navigate(n.link);
  };
  return (
    <Popover onOpenChange={(o) => o && load()}>
      <PopoverTrigger asChild>
        <button className="relative grid h-9 w-9 place-items-center rounded-lg border bg-white hover:bg-slate-50" data-testid="notification-bell">
          <Bell className="h-4 w-4 text-slate-600" />
          {me?.unread > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#7c3aed] px-1 text-[10px] font-semibold text-white" data-testid="notification-unread-count">{me.unread}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          <button className="text-xs text-[#2563eb] hover:underline" data-testid="notification-mark-all" onClick={async () => { await api.post("/notifications/read-all"); refresh(); load(); }}>Mark all read</button>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {items.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted-foreground">You're all caught up</p>}
          {items.map((n) => (
            <button key={n.id} onClick={() => open(n)} className={`block w-full border-b px-4 py-3 text-left hover:bg-slate-50 ${n.read ? "" : "bg-violet-50/50"}`} data-testid="notification-item">
              <p className="text-sm font-medium text-[#0f1f4b]">{n.title}</p>
              <p className="text-xs text-muted-foreground">{n.body}</p>
              <p className="mt-1 text-[10px] text-slate-400">{fmtDateTime(n.created_at)}</p>
            </button>
          ))}
        </div>
        <button className="w-full py-2.5 text-center text-xs font-medium text-[#2563eb] hover:bg-slate-50" onClick={() => navigate(`${ROLE_BASE[role]}/notifications`)} data-testid="notification-view-all">View all</button>
      </PopoverContent>
    </Popover>
  );
}

function PendingGate({ org }) {
  const blocked = ["rejected", "suspended"].includes(org.status);
  const Icon = blocked ? Ban : Clock;
  return (
    <div className="mx-auto max-w-lg py-16 text-center" data-testid="pending-approval">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50"><Icon className="h-6 w-6 text-amber-600" /></div>
      <h1 className="mt-5 text-2xl font-semibold text-[#0f1f4b]">{blocked ? `Account ${org.status}` : "Awaiting Super Admin approval"}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {blocked ? org.status_reason || "Contact PlaceMate support for details." : `${org.name} has been registered. You can edit your profile while a PlaceMate admin reviews your account. Restricted features unlock after approval.`}
      </p>
      <div className="mt-4"><StatusBadge status={org.status} testid="org-status-badge" /></div>
    </div>
  );
}

export default function AppShell() {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const role = me.user.role;
  const org = me.org;
  const gated = ["college", "company"].includes(role) && org?.status !== "approved" && !/\/(profile|settings|notifications)$/.test(loc.pathname);
  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-white py-5 lg:flex">
        <div className="mb-6 px-6"><Logo to={ROLE_BASE[role]} /></div>
        <div className="flex-1 overflow-y-auto"><SideNav role={role} /></div>
        <div className="mx-3 mt-4 rounded-lg bg-slate-50 px-3 py-2.5">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{ROLE_LABEL[role]}</p>
          <p className="truncate text-sm font-medium text-[#0f1f4b]" data-testid="sidebar-org-name">{org?.name || me.user.email}</p>
        </div>
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-64 p-0 pt-6">
          <div className="mb-6 px-6"><Logo to={ROLE_BASE[role]} /></div>
          <SideNav role={role} onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-white/80 px-4 backdrop-blur-xl sm:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} data-testid="mobile-menu-button"><Menu className="h-5 w-5" /></Button>
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">{ROLE_LABEL[role]} workspace</p>
            <p className="text-sm font-medium text-[#0f1f4b]" data-testid="topbar-user-name">{me.user.name}</p>
          </div>
          <NotificationBell role={role} />
          <UserButton />
        </header>
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">{gated ? <PendingGate org={org} /> : <Outlet />}</main>
      </div>
    </div>
  );
}
