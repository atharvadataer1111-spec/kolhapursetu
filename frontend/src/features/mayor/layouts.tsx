import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, Outlet, ScrollRestoration, useLocation, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { Bell as BellIcon, Building2, ClipboardCheck, ClipboardList, Globe, House, Info, Lightbulb, LogOut, Megaphone, MessageSquareWarning, UserRound, type LucideIcon } from "lucide-react";
import { LanguageSwitch } from "~/components/layout/LanguageSwitch";
import { useAuth } from "~/features/auth/AuthProvider";
import { api, ApiError } from "~/lib/api";
import { useApi, type Badges, type CommissionerBadges, type DeputyBadges, type Profile, type ProfileState } from "./api";
import { useCommissionerStrings } from "./commissionerStrings";
import { homeOf, SwitchProfileButton, type DeniedState } from "./ProfileSwitcher";
import { Avatar, ErrorBox, Loading, useM, useProfileText, type MayorContext } from "./shared";

const TABS = [
  { key: "home", to: "/mayor", icon: House },
  { key: "complaints", to: "/mayor/complaints", icon: MessageSquareWarning },
  { key: "tasks", to: "/mayor/tasks", icon: ClipboardCheck },
  { key: "ideas", to: "/mayor/ideas", icon: Lightbulb },
  { key: "janAwaaz", to: "/mayor/jan-awaaz", icon: Megaphone },
] as const satisfies readonly { key: string; to: string; icon: LucideIcon }[];
type TabKey = (typeof TABS)[number]["key"];

const activeTab = (path: string): TabKey | null =>
  path === "/mayor" || path === "/mayor/" || path.startsWith("/mayor/announcements") ? "home" : (TABS.find((x) => x.key !== "home" && path.startsWith(x.to))?.key ?? null);

function Count({ value, urgent }: { value: number; urgent: boolean }) {
  const { n } = useM();
  return (
    <span aria-hidden="true" data-urgent={urgent} className={clsx("grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold leading-none text-white ring-1 ring-white", urgent ? "bg-alert" : "bg-brand-strong")}>
      {value > 99 ? `${n(99)}+` : n(value)}
    </span>
  );
}

type TabDef = { key: string; to: string; icon: LucideIcon; label: string; badge: number; urgent: boolean; badgeLabel: string };

/** The five sections: bar under the header on large screens, fixed at the bottom on phones. */
function Tabs({ tabs, active, bottom, testid, label }: { tabs: TabDef[]; active: string | null; bottom: boolean; testid: string; label: string }) {
  return (
    <nav
      aria-label={label}
      data-testid={bottom ? `${testid}-bottom-nav` : `${testid}-nav`}
      className={bottom ? "fixed inset-x-0 bottom-0 z-40 border-t border-brand-border bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(41,41,41,0.08)] lg:hidden" : "hidden border-t border-brand-border lg:block"}
    >
      <ul className={bottom ? "mx-auto grid h-16 max-w-xl grid-cols-5" : "container-page flex h-14 items-center gap-2"}>
        {tabs.map(({ key, to, icon: Icon, label: text, badge, urgent, badgeLabel }) => {
          const on = active === key;
          return (
            <li key={key} className="min-w-0">
              <Link
                to={to}
                data-testid={`tab-${key}`}
                aria-current={on ? "page" : undefined}
                aria-label={text + (badge ? `, ${badgeLabel}` : "")}
                className={clsx(
                  "relative flex items-center transition-colors",
                  bottom ? "h-full flex-col justify-center gap-1 text-[11px] leading-tight" : "h-10 gap-2 rounded-full px-4 text-sm",
                  bottom ? (on ? "font-bold text-brand-strong" : "font-medium text-brand-muted") : on ? "bg-brand-strong font-semibold text-white" : "font-medium text-brand-text hover:bg-brand-light",
                )}
              >
                {bottom && <span aria-hidden="true" className={clsx("absolute top-0 h-[3px] w-10 rounded-b-full", on && "bg-brand-primary")} />}
                <span className={clsx("relative grid place-items-center", bottom && "h-7 w-12 rounded-full", bottom && on && "bg-brand-light")}>
                  <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={on ? 2.4 : 2} />
                  {bottom && badge > 0 && <span className="absolute -top-1.5 right-0"><Count value={badge} urgent={urgent} /></span>}
                </span>
                <span className="block max-w-full truncate px-0.5">{text}</span>
                {!bottom && badge > 0 && <Count value={badge} urgent={urgent} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function useMayorTabs(badges: Badges | null): TabDef[] {
  const { s, f } = useM();
  const count: Record<TabKey, number> = { home: 0, complaints: badges?.complaints ?? 0, tasks: badges?.tasks ?? 0, ideas: badges?.ideas ?? 0, janAwaaz: badges?.vimp ?? 0 };
  return TABS.map((x) => ({ ...x, label: s.tabs[x.key], badge: count[x.key], urgent: x.key === "janAwaaz", badgeLabel: f(x.key === "janAwaaz" ? s.activeAlerts : s.unread, { n: count[x.key] }) }));
}

function Bell({ to, unread, urgent }: { to: string; unread: number; urgent: boolean }) {
  const { s, f } = useM();
  return (
    <Link to={to} data-testid="notifications-bell" aria-label={`${s.notifications.title}${unread ? `, ${f(s.unread, { n: unread })}` : ""}`} className="relative grid h-11 w-11 place-items-center rounded-full text-brand-strong hover:bg-brand-light">
      <BellIcon className="h-5 w-5" aria-hidden="true" />
      {unread > 0 && <span className="absolute right-0 top-0"><Count value={unread} urgent={urgent} /></span>}
    </Link>
  );
}
function Shell({ state, onSwitched, title, right, nav, bottomNav, children }: { state: ProfileState & { active: Profile }; onSwitched: (s: ProfileState) => void; title: string; right?: ReactNode; nav?: ReactNode; bottomNav?: ReactNode; children: ReactNode }) {
  const { s, t } = useM();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const text = useProfileText();
  const p = state.active;
  const [leaving, setLeaving] = useState(false);
  // Ends the official profile on the server for this session, then shows the citizen account.
  const returnToCitizen = () => {
    setLeaving(true);
    void api<ProfileState>("/profiles/switch", { method: "POST", json: { profile_id: null } })
      .then(() => navigate("/my-account", { replace: true }))
      .finally(() => setLeaving(false));
  };
  const quiet = "inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-brand-strong hover:underline";
  return (
    <div className={clsx("flex min-h-screen flex-col bg-brand-background", bottomNav && "pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0")}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-semibold focus:text-brand-strong focus:shadow-lg">{t.a11y.skipToContent}</a>
      {p.is_demo && (
        <p role="note" data-testid="demo-access" className="bg-brand-strong px-4 py-1.5 text-center text-xs font-semibold text-white sm:text-sm">{s.demoAccess}</p>
      )}
      <header className="border-b border-brand-border bg-white shadow-sm lg:sticky lg:top-0 lg:z-30">
        <div className="container-page flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
          <div data-testid="my-account" className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
            <Avatar code={p.code} className="h-14 w-14 ring-2 ring-brand-primary" />
            <span className="min-w-0 leading-tight">
              <span className="block text-xs font-semibold text-brand-strong" data-testid="active-workspace">{s.profile.activeWorkspace}: {s.profile.types[p.type]}</span>
              <span className="block font-bold text-brand-text" data-testid="active-profile" data-type={p.type}>{text.name(p)}</span>
              <span className="block text-xs text-brand-muted">{text.designation(p)}</span>
              <span className="mt-0.5 block text-xs text-brand-text" data-testid="signed-in-account">{s.profile.signedInAccount}: <span className="font-semibold">{state.account_name}</span></span>
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <SwitchProfileButton state={state} onSwitched={onSwitched} />
            <button type="button" data-testid="return-citizen" disabled={leaving} onClick={returnToCitizen} className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-brand-strong hover:bg-brand-light disabled:opacity-60">
              <UserRound className="h-4 w-4" aria-hidden="true" />{s.profile.returnCitizen}
            </button>
          </div>
          <div className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:ml-auto sm:w-auto sm:justify-end">
            <span className="hidden text-sm font-bold text-brand-text xl:block">{title}</span>
            <LanguageSwitch tone="onWhite" />
            <div className="flex items-center">
              <Link to="/" className={quiet} aria-label={s.citizenSite} title={s.citizenSite}><Globe className="h-5 w-5" aria-hidden="true" /></Link>
              <button type="button" data-testid="mayor-logout" className={quiet} aria-label={s.logout} title={s.logout} onClick={() => void logout().finally(() => navigate("/"))}><LogOut className="h-5 w-5" aria-hidden="true" /></button>
              {right}
            </div>
          </div>
        </div>
        {nav}
      </header>
      <main id="main-content" tabIndex={-1} className="container-page flex-1 py-6 focus:outline-none md:py-8">{children}</main>
      <footer className="border-t border-brand-border bg-white">
        <p className="container-page flex items-start gap-2 py-4 text-sm font-semibold text-brand-text" data-testid="independence">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />{s.disclaimer}
        </p>
      </footer>
      {bottomNav}
      <ScrollRestoration />
    </div>
  );
}

/** Loads the server's view of this session's profile and sends everybody else away. */
const HOME = { mayor: "/mayor", deputy: "/deputy-mayor", commissioner: "/commissioner", official: "/official" } as const;

function useOfficialState(area: keyof typeof HOME) {
  const { data, error, loading, reload, setData } = useApi<ProfileState>("/profiles");
  const navigate = useNavigate();
  const onSwitched = useCallback(
    (next: ProfileState) => {
      // Same workspace, another person (e.g. Deputy Mayor -> Commissioner): show it here. Otherwise only leave.
      if (next.active && homeOf(next.active) === HOME[area]) setData(next);
      navigate(homeOf(next.active), { replace: true });
    },
    [area, setData, navigate],
  );
  const ok = data?.active && homeOf(data.active) === HOME[area];
  let blocked: ReactNode = null;
  if (loading) blocked = <Loading />;
  else if (error !== null || !data) blocked = error instanceof ApiError && error.status === 401 ? <Navigate to="/login" replace /> : <div className="container-page py-10"><ErrorBox error={error} onRetry={reload} /></div>;
  else if (!ok) blocked = <Navigate to="/switch-profile" replace state={{ denied: area } satisfies DeniedState} />;
  return { state: ok ? (data as ProfileState & { active: Profile }) : null, blocked, reload, onSwitched };
}

export function MayorLayout() {
  const { s } = useM();
  const { state, blocked, reload, onSwitched } = useOfficialState("mayor");
  const { pathname } = useLocation();
  const [badges, setBadges] = useState<Badges | null>(null);
  const activeId = state?.active.id;
  const refreshBadges = useCallback(() => {
    api<Badges>("/mayor/badges")
      .then(setBadges)
      .catch((e: unknown) => {
        // Access withdrawn, or the session ended, while the page was open: ask the server again who this is.
        if (e instanceof ApiError && (e.status === 403 || e.status === 401)) reload();
      });
  }, [reload]);
  useEffect(() => {
    if (activeId === undefined) return;
    refreshBadges();
    const timer = setInterval(() => document.visibilityState === "visible" && refreshBadges(), 60_000);
    return () => clearInterval(timer);
  }, [activeId, pathname, refreshBadges]);

  const tabs = useMayorTabs(badges);
  const active = activeTab(pathname);
  if (!state) return blocked;
  return (
    <Shell
      state={state}
      onSwitched={onSwitched}
      title={s.title}
      nav={<Tabs tabs={tabs} active={active} bottom={false} testid="mayor" label={s.menu} />}
      bottomNav={<Tabs tabs={tabs} active={active} bottom testid="mayor" label={s.menu} />}
      right={<Bell to="/mayor/notifications" unread={badges?.notifications ?? 0} urgent={(badges?.vimp ?? 0) > 0 && (badges?.jan_awaaz ?? 0) > 0} />}
    >
      <Outlet key={activeId} context={{ profile: state.active, badges, refreshBadges, base: "/mayor" } satisfies MayorContext} />
    </Shell>
  );
}

const DEPUTY_TABS = [
  { key: "home", to: "/deputy-mayor", icon: House },
  { key: "tasks", to: "/deputy-mayor/tasks", icon: ClipboardList },
  { key: "complaints", to: "/deputy-mayor/complaints", icon: MessageSquareWarning },
  { key: "ideas", to: "/deputy-mayor/ideas", icon: Lightbulb },
  { key: "janAwaaz", to: "/deputy-mayor/jan-awaaz", icon: Megaphone },
] as const;

/** The Deputy Mayor's own workspace. The server refuses every /deputy-mayor request unless this session uses the authorised Deputy Mayor profile. */
export function DeputyLayout() {
  const { s, f } = useM();
  const { state, blocked, reload, onSwitched } = useOfficialState("deputy");
  const { pathname } = useLocation();
  const [badges, setBadges] = useState<DeputyBadges | null>(null);
  const activeId = state?.active.id;
  const refreshBadges = useCallback(() => {
    api<DeputyBadges>("/deputy-mayor/badges")
      .then(setBadges)
      .catch((e: unknown) => {
        if (e instanceof ApiError && (e.status === 403 || e.status === 401)) reload();
      });
  }, [reload]);
  useEffect(() => {
    if (activeId === undefined) return;
    refreshBadges();
    const timer = setInterval(() => document.visibilityState === "visible" && refreshBadges(), 60_000);
    return () => clearInterval(timer);
  }, [activeId, pathname, refreshBadges]);
  if (!state) return blocked;
  const d = s.deputy;
  const count = { home: 0, tasks: badges?.tasks ?? 0, complaints: 0, ideas: 0, janAwaaz: badges?.vimp ?? 0 };
  const tabs: TabDef[] = DEPUTY_TABS.map((x) => ({ ...x, label: d.tabs[x.key], badge: count[x.key], urgent: x.key === "janAwaaz", badgeLabel: f(x.key === "janAwaaz" ? s.activeAlerts : s.unread, { n: count[x.key] }) }));
  const active = pathname === "/deputy-mayor" || pathname === "/deputy-mayor/" || /^\/deputy-mayor\/(notifications|submissions)/.test(pathname) ? "home" : pathname.startsWith("/deputy-mayor/sent") ? "tasks" : (DEPUTY_TABS.find((x) => x.key !== "home" && pathname.startsWith(x.to))?.key ?? null);
  const shared: Badges = { complaints: 0, tasks: badges?.tasks ?? 0, ideas: 0, jan_awaaz: badges?.vimp ?? 0, vimp: badges?.vimp ?? 0, notifications: badges?.notifications ?? 0 };
  return (
    <Shell
      state={state}
      onSwitched={onSwitched}
      title={d.title}
      nav={<Tabs tabs={tabs} active={active} bottom={false} testid="deputy" label={d.menu} />}
      bottomNav={<Tabs tabs={tabs} active={active} bottom testid="deputy" label={d.menu} />}
      right={<Bell to="/deputy-mayor/notifications" unread={badges?.notifications ?? 0} urgent={false} />}
    >
      <Outlet key={activeId} context={{ profile: state.active, badges: shared, refreshBadges, base: "/deputy-mayor" } satisfies MayorContext} />
    </Shell>
  );
}

const COMMISSIONER_TABS = [
  { key: "home", to: "/commissioner", icon: House },
  { key: "tasks", to: "/commissioner/tasks", icon: ClipboardList },
  { key: "complaints", to: "/commissioner/complaints", icon: MessageSquareWarning },
  { key: "departments", to: "/commissioner/departments", icon: Building2 },
  { key: "civic", to: "/commissioner/civic", icon: Megaphone },
] as const;

/** Which of the five tabs a Commissioner page belongs to. Funds sit under Departments, reports under Home. */
function commissionerTab(path: string): (typeof COMMISSIONER_TABS)[number]["key"] | null {
  const rest = path.replace(/^\/commissioner\/?/, "");
  const first = rest.split("/")[0];
  if (first === "" || ["notifications", "submissions", "reports", "audit"].includes(first)) return "home";
  if (first === "tasks" || first === "leadership") return "tasks";
  if (first === "complaints") return "complaints";
  if (first === "departments" || first === "funds") return "departments";
  if (first === "civic" || first === "ideas" || first === "jan-awaaz") return "civic";
  return null;
}

/** The Commissioner's own workspace. The server refuses every /commissioner request unless this session uses the authorised Commissioner profile. */
export function CommissionerLayout() {
  const { s, f } = useM();
  const c = useCommissionerStrings();
  const { state, blocked, reload, onSwitched } = useOfficialState("commissioner");
  const { pathname } = useLocation();
  const [badges, setBadges] = useState<CommissionerBadges | null>(null);
  const activeId = state?.active.id;
  const refreshBadges = useCallback(() => {
    api<CommissionerBadges>("/commissioner/badges")
      .then(setBadges)
      .catch((e: unknown) => {
        if (e instanceof ApiError && (e.status === 403 || e.status === 401)) reload();
      });
  }, [reload]);
  useEffect(() => {
    if (activeId === undefined) return;
    refreshBadges();
    const timer = setInterval(() => document.visibilityState === "visible" && refreshBadges(), 60_000);
    return () => clearInterval(timer);
  }, [activeId, pathname, refreshBadges]);
  if (!state) return blocked;
  const count = { home: 0, tasks: badges?.tasks ?? 0, complaints: 0, departments: badges?.departments ?? 0, civic: badges?.vimp ?? 0 };
  const tabs: TabDef[] = COMMISSIONER_TABS.map((x) => ({ ...x, label: c.tabs[x.key], badge: count[x.key], urgent: x.key === "civic", badgeLabel: f(x.key === "civic" ? s.activeAlerts : s.unread, { n: count[x.key] }) }));
  const active = commissionerTab(pathname);
  const shared: Badges = { complaints: 0, tasks: badges?.tasks ?? 0, ideas: 0, jan_awaaz: badges?.vimp ?? 0, vimp: badges?.vimp ?? 0, notifications: badges?.notifications ?? 0 };
  return (
    <Shell
      state={state}
      onSwitched={onSwitched}
      title={c.title}
      nav={<Tabs tabs={tabs} active={active} bottom={false} testid="commissioner" label={c.menu} />}
      bottomNav={<Tabs tabs={tabs} active={active} bottom testid="commissioner" label={c.menu} />}
      right={<Bell to="/commissioner/notifications" unread={badges?.notifications ?? 0} urgent={(badges?.vimp ?? 0) > 0} />}
    >
      <Outlet key={activeId} context={{ profile: state.active, badges: shared, refreshBadges, base: "/commissioner" } satisfies MayorContext} />
    </Shell>
  );
}

/** Workspace of the officials who receive requests: Nagarsevak and the demonstration department desks. */
export function OfficialLayout() {
  const { s } = useM();
  const { state, blocked, onSwitched } = useOfficialState("official");
  if (!state) return blocked;
  return (
    <Shell state={state} onSwitched={onSwitched} title={s.workspace.title}>
      <Outlet key={state.active.id} context={{ profile: state.active }} />
    </Shell>
  );
}
