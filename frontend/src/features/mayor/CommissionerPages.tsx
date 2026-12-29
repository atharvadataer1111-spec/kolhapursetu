/**
 * The Commissioner Command Centre: administrative coordination of the departments.
 * Every figure comes from this portal's own records (the server counts them); every action is checked again on the server.
 * The Commissioner answers the Mayor and the Deputy Mayor in their own task records and sends tasks only to department desks.
 */
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import {
  Bell, Building2, ClipboardList, Download, FileWarning, GitBranch, History, Landmark, Lightbulb, Megaphone, Plus, Printer, Send, ShieldCheck, Siren, Wallet,
} from "lucide-react";
import { rupeesShort } from "~/features/funds/format";
import {
  COMMISSIONER_TASK_TYPES, DEPUTY_VIEWS, TASK_STATUSES, TASK_VIEWS, useApi, type AttentionItem, type CivicRow, type CommissionerOverview, type CommissionerReport,
  type DepartmentDetail, type DepartmentRow, type DepartmentTaskRow, type FundsMonitor, type LeadershipList, type SubmissionKind, type SubmissionList, type TaskDetail,
  type TaskList, type TaskRow,
} from "./api";
import { AnnouncementCard } from "./AnnouncementsPage";
import { useCommissionerStrings } from "./commissionerStrings";
import { DeputyTaskCard, HierarchyNote, LeadershipTaskPage, SubmissionCard, SubmitToMayor } from "./DeputyPages";
import { useNotificationLabel, useNotificationText } from "./NotificationsPage";
import { LinkedTasks, SenderTaskForm, SenderTaskPage, useEventTitle, type SenderCfg } from "./TaskPages";
import {
  ActionLink, CARD, Empty, ErrorBox, Facts, Field, Files, Loading, OverduePill, PageTitle, Pager, PriorityPill, SearchBox, Section, Select, SubTabs, Tag, TaskItem,
  TaskStatusBadge, Timeline, useFilters, useM, useWardOptions, VimpCard,
} from "./shared";

export const COMMISSIONER = "/commissioner";
export const COMMISSIONER_SENDER: SenderCfg = {
  api: `${COMMISSIONER}/tasks`, ui: `${COMMISSIONER}/tasks`, records: COMMISSIONER, types: COMMISSIONER_TASK_TYPES, recipients: `${COMMISSIONER}/recipients`, escalate: true,
};
const FINISHED = ["completed", "closed", "cancelled"];

function Hierarchy() {
  const c = useCommissionerStrings();
  return <HierarchyNote text={c.hierarchy} />;
}

function DemoNote() {
  const c = useCommissionerStrings();
  return <p role="note" data-testid="demo-data-note" className="flex items-start gap-2 text-xs text-brand-muted"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />{c.demoData}</p>;
}

function Stat({ to, value, label, alert = false, testid }: { to: string; value: number; label: string; alert?: boolean; testid: string }) {
  const { n } = useM();
  const red = alert && value > 0;
  return (
    <li>
      <Link to={to} data-testid={`stat-${testid}`} data-value={value} className={clsx("block h-full rounded-2xl border bg-white p-4 shadow-sm transition-colors hover:border-brand-primary", red ? "border-alert-border" : "border-brand-border")}>
        <span className={clsx("block text-3xl font-bold leading-none", red ? "text-alert" : "text-brand-text")}>{n(value)}</span>
        <span className="mt-1.5 block text-sm leading-tight text-brand-muted">{label}</span>
      </Link>
    </li>
  );
}

/** A department's name, with what it is: a proposed platform category unless verified. */
function DeptName({ d, link = true }: { d: DepartmentRow; link?: boolean }) {
  const { dept } = useM();
  const c = useCommissionerStrings();
  return (
    <span className="min-w-0">
      {link ? <Link to={`${COMMISSIONER}/departments/${d.code}`} className="font-bold text-brand-text hover:text-brand-strong">{dept(d)}</Link> : <span className="font-bold text-brand-text">{dept(d)}</span>}
      <span className="mt-0.5 block text-xs text-brand-muted" data-testid="dept-status" data-verified={d.is_verified}>{d.is_verified ? c.depts.verified : c.depts.proposed}</span>
    </span>
  );
}

// ---------- Home ----------

function AttentionRow({ x }: { x: AttentionItem }) {
  const { s, f, date, ward } = useM();
  const c = useCommissionerStrings();
  const red = x.reason === "vimp" || x.overdue || x.priority === "urgent";
  return (
    <li data-testid="attention-item" data-reason={x.reason} data-kind={x.kind}>
      <Link to={x.link} className={clsx("block rounded-xl border bg-white p-3.5 hover:border-brand-primary", red ? "border-alert-border border-l-4 border-l-alert" : "border-brand-border")}>
        <span className="flex flex-wrap items-center gap-1.5">
          <span className={clsx("text-xs font-bold", red ? "text-alert" : "text-brand-strong")}>{c.reasons[x.reason]}</span>
          <PriorityPill priority={x.priority} always />
          {x.overdue && <OverduePill />}
        </span>
        <span className="mt-1 block font-semibold text-brand-text">{x.title}</span>
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-brand-muted">
          <span className="font-mono">{x.reference}</span>
          <span className="font-semibold text-brand-text" data-testid="attention-source">{c.sources[x.source]}</span>
          {x.date && <span>{f(c.received, { date: date(x.date) })}</span>}
          {x.due_date && <span className={clsx(x.overdue && "font-semibold text-alert")}>{f(s.tasks.dueOn, { date: date(x.due_date) })}</span>}
          {x.ward !== undefined && <span>{ward(x.ward ?? null)}</span>}
        </span>
      </Link>
    </li>
  );
}

function DepartmentCard({ d }: { d: DepartmentRow }) {
  const { n, date, f } = useM();
  const c = useCommissionerStrings();
  const k = d.counts;
  const cell = (label: string, v: number, alert = false) => (
    <div className="rounded-lg bg-brand-background px-2 py-1.5">
      <dt className="text-[11px] leading-tight text-brand-muted">{label}</dt>
      <dd className={clsx("text-lg font-bold leading-tight", alert && v > 0 ? "text-alert" : "text-brand-text")}>{n(v)}</dd>
    </div>
  );
  return (
    <li data-testid={`dept-${d.code}`} className="flex flex-col rounded-2xl border border-brand-border bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-light text-brand-primary" aria-hidden="true"><Building2 className="h-5 w-5" /></span>
        <DeptName d={d} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-1.5 text-center">
        {cell(c.depts.open, k.open)}{cell(c.depts.pending, k.pending)}{cell(c.depts.completed, k.completed)}
        {cell(c.depts.overdue, k.overdue, true)}{cell(c.depts.high, k.high_priority, true)}{cell(c.depts.awaiting_review, k.awaiting_review)}
      </dl>
      <p className="mt-3 text-xs text-brand-muted">
        <span className="font-semibold text-brand-text">{c.depts.latest}: </span>
        {d.latest_update ? <>{date(d.latest_update.created_at)} · {d.latest_update.title}</> : c.depts.noLatest}
      </p>
      <p className="mt-1 text-xs text-brand-muted" data-testid="dept-desks" data-value={d.desks}>{d.desks ? f(c.depts.desks, { n: d.desks }) : c.depts.noDesk}</p>
    </li>
  );
}

export function CommissionerHomePage() {
  const { s, f, dateTime } = useM();
  const c = useCommissionerStrings();
  const { data: o, error, loading, reload } = useApi<CommissionerOverview>(`${COMMISSIONER}/overview`);
  const label = useNotificationLabel();
  const text = useNotificationText();
  if (loading) return <Loading />;
  if (error !== null || !o) return <ErrorBox error={error} onRetry={reload} />;
  const k = o.complaints;
  const w = o.workload;
  const cp = (q: string) => `${COMMISSIONER}/complaints${q}`;
  const lt = (q: string) => `${COMMISSIONER}/tasks?${q}`;
  const at = (view: string) => `${COMMISSIONER}/tasks?section=admin&view=${view}`;
  return (
    <div className="space-y-6" data-testid="commissioner-home">
      <div>
        <h1 className="text-2xl font-bold leading-tight text-brand-text sm:text-3xl">{c.home.title}</h1>
        <p className="mt-1.5 max-w-3xl text-brand-muted">{c.home.intro}</p>
      </div>
      <Hierarchy />
      {o.jan_awaaz.vimp > 0 && (
        <Link to={`${COMMISSIONER}/jan-awaaz?state=vimp`} data-testid="commissioner-vimp-alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-alert bg-alert-light p-4 font-semibold text-alert hover:bg-alert-light/70">
          <span className="flex items-center gap-2"><Siren className="h-5 w-5" aria-hidden="true" />{f(c.home.vimpAlert, { n: o.jan_awaaz.vimp })}</span>
          <span className="rounded-md bg-alert px-4 py-2 text-sm text-white">{c.home.openVimp}</span>
        </Link>
      )}
      <section aria-labelledby="citywide" data-testid="citywide-stats">
        <h2 id="citywide" className="mb-3 text-lg font-bold text-brand-text">{c.home.citywide}</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat testid="total" to={cp("")} value={k.total} label={c.stats.total} />
          <Stat testid="pending" to={cp("?status=submitted")} value={k.pending} label={c.stats.pending} />
          <Stat testid="under_review" to={cp("?status=under_review")} value={k.under_review} label={c.stats.under_review} />
          <Stat testid="in_progress" to={cp("?status=in_progress")} value={k.in_progress} label={c.stats.in_progress} />
          <Stat testid="resolved" to={cp("?status=resolved")} value={k.resolved} label={c.stats.resolved} />
          <Stat testid="rejected" to={cp("?status=rejected")} value={k.rejected} label={c.stats.rejected} />
          <Stat testid="high_priority" to={cp("?view=important")} value={k.high_priority} label={c.stats.high_priority} alert />
          <Stat testid="overdue" to={cp("?view=overdue")} value={k.overdue} label={c.stats.overdue} alert />
          <Stat testid="recurring" to={cp("")} value={o.recurring} label={c.stats.recurring} />
          <Stat testid="jan_awaaz" to={`${COMMISSIONER}/jan-awaaz`} value={o.jan_awaaz.total} label={c.stats.jan_awaaz} />
          <Stat testid="vimp" to={`${COMMISSIONER}/jan-awaaz?state=vimp`} value={o.jan_awaaz.vimp} label={c.stats.vimp} alert />
          <Stat testid="ideas" to={`${COMMISSIONER}/ideas`} value={o.ideas_awaiting_review} label={c.stats.ideas} />
        </ul>
        <p className="mt-2 text-xs text-brand-muted">{f(s.deputy.complaints.overdueHint, { days: k.overdue_days })}</p>
      </section>
      <section aria-labelledby="workload" data-testid="workload-stats">
        <h2 id="workload" className="mb-3 text-lg font-bold text-brand-text">{c.home.workload}</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat testid="from_mayor" to={lt("sender=mayor")} value={w.from_mayor} label={c.work.from_mayor} />
          <Stat testid="from_deputy" to={lt("sender=deputy_mayor")} value={w.from_deputy} label={c.work.from_deputy} />
          <Stat testid="unacknowledged" to={lt("view=new")} value={w.unacknowledged} label={c.work.unacknowledged} alert />
          <Stat testid="leadership_in_progress" to={lt("view=in_progress")} value={w.in_progress} label={c.work.in_progress} />
          <Stat testid="awaiting_department" to={at("pending")} value={w.awaiting_department} label={c.work.awaiting_department} />
          <Stat testid="awaiting_review" to={at("submitted")} value={w.awaiting_review} label={c.work.awaiting_review} alert />
          <Stat testid="overdue_department" to={at("overdue")} value={w.overdue_department} label={c.work.overdue_department} alert />
          <Stat testid="completed_department" to={at("completed")} value={w.completed_department} label={c.work.completed_department} />
        </ul>
      </section>
      <Section testid="priority-attention" title={c.home.attention} icon={<Siren className="h-5 w-5" />}>
        {o.attention.length === 0 ? <p className="text-sm text-brand-muted">{c.home.attentionEmpty}</p> : <ul className="space-y-2">{o.attention.map((x) => <AttentionRow key={`${x.kind}-${x.reference}-${x.reason}`} x={x} />)}</ul>}
      </Section>
      <Section testid="department-overview" title={c.home.departments} icon={<Building2 className="h-5 w-5" />} link={{ to: `${COMMISSIONER}/departments`, label: c.viewAll }}>
        <p className="mb-3 text-sm text-brand-muted">{c.home.departmentsIntro}</p>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{o.departments.map((d) => <DepartmentCard key={d.code} d={d} />)}</ul>
      </Section>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Section testid="recent-notifications" title={c.home.notifications} icon={<Bell className="h-5 w-5" />} link={{ to: `${COMMISSIONER}/notifications`, label: c.viewAll }}>
          {o.notifications.length === 0 ? <p className="text-sm text-brand-muted">{c.home.notificationsEmpty}</p> : (
            <ul className="divide-y divide-brand-border">
              {o.notifications.map((x) => (
                <li key={x.id} className="py-2">
                  <Link to={x.link} className="block hover:text-brand-strong">
                    <span className="flex flex-wrap items-center gap-1.5"><span className={clsx("text-xs font-bold", x.priority === "urgent" || x.category === "vimp_issue" ? "text-alert" : "text-brand-strong")}>{label(x)}</span><PriorityPill priority={x.priority} /></span>
                    <span className={clsx("block text-sm", !x.read && "font-bold")}>{text(x)}</span>
                    <span className="text-xs text-brand-muted">{dateTime(x.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section testid="quick-links" title={c.home.quick} icon={<ClipboardList className="h-5 w-5" />}>
          <ul className="space-y-2">
            <li><Link to={`${COMMISSIONER}/reports`} data-testid="open-reports" className="block rounded-xl border border-brand-border p-3 hover:border-brand-primary"><span className="font-bold text-brand-strong">{c.home.reports}</span><span className="block text-sm text-brand-muted">{c.home.reportsHint}</span></Link></li>
            <li><Link to={`${COMMISSIONER}/funds`} data-testid="open-funds" className="block rounded-xl border border-brand-border p-3 hover:border-brand-primary"><span className="font-bold text-brand-strong">{c.home.funds}</span><span className="block text-sm text-brand-muted">{c.home.fundsHint}</span></Link></li>
            <li><Link to={`${COMMISSIONER}/submissions`} data-testid="open-submissions" className="block rounded-xl border border-brand-border p-3 hover:border-brand-primary"><span className="font-bold text-brand-strong">{c.home.submissions}</span><span className="block text-sm text-brand-muted">{f(c.home.submissionsN, { n: o.submissions.submitted, m: o.submissions.reviewed })}</span></Link></li>
            <li><Link to={`${COMMISSIONER}/audit`} data-testid="open-audit" className="block rounded-xl border border-brand-border p-3 hover:border-brand-primary"><span className="font-bold text-brand-strong">{c.audit.title}</span><span className="block text-sm text-brand-muted">{c.audit.intro}</span></Link></li>
          </ul>
        </Section>
        <Section testid="commissioner-announcements" title={c.home.announcements} icon={<Megaphone className="h-5 w-5" />}>
          {o.announcements.length === 0 ? <p className="text-sm text-brand-muted">{c.home.announcementsEmpty}</p> : <ul className="space-y-3">{o.announcements.map((a) => <AnnouncementCard key={a.id} a={a} />)}</ul>}
        </Section>
      </div>
      <DemoNote />
    </div>
  );
}

// ---------- Tasks ----------

export function CommissionerTasksPage() {
  const { s, dept } = useM();
  const c = useCommissionerStrings();
  const filters = useFilters();
  const { get, set, query } = filters;
  const admin = get("section") === "admin";
  const view = get("view");
  const leadership = useApi<LeadershipList>(admin ? null : `${COMMISSIONER}/leadership/tasks?${query(["view", "sender", "q"])}`);
  const sent = useApi<TaskList>(admin ? `${COMMISSIONER}/tasks?${query(["view", "q", "recipient", "request_type"])}` : null);
  const depts = useApi<DepartmentRow[]>(admin ? `${COMMISSIONER}/departments` : null);
  const lead = leadership.data ?? leadership.last;
  const mine = sent.data ?? sent.last;
  const sectionHref = (a: boolean) => (a ? "?section=admin" : `${COMMISSIONER}/tasks`);
  const viewHref = (v: string) => {
    const p = new URLSearchParams(filters.params);
    p.delete("page");
    if (v) p.set("view", v);
    else p.delete("view");
    return `?${p}`;
  };
  return (
    <div data-testid="commissioner-tasks" data-section={admin ? "admin" : "leadership"}>
      <PageTitle title={c.tasks.title} intro={c.tasks.intro}>
        <Link to={`${COMMISSIONER}/tasks/new`} data-testid="new-task" className="btn-primary inline-flex min-h-11 items-center gap-2"><Plus className="h-5 w-5" aria-hidden="true" />{c.tasks.newTask}</Link>
      </PageTitle>
      <Hierarchy />
      <SubTabs label={c.tasks.title} items={[
        { id: "section-leadership", to: sectionHref(false), label: c.tasks.leadership, active: !admin, count: lead?.counts.all },
        { id: "section-admin", to: sectionHref(true), label: c.tasks.administrative, active: admin, count: mine?.counts.all },
      ]} />
      {!admin ? (
        <section data-testid="leadership-section" aria-label={c.tasks.leadership}>
          <p className="mb-3 text-sm text-brand-muted">{c.tasks.leadershipIntro}</p>
          <SubTabs label={c.tasks.leadership} items={(["", ...DEPUTY_VIEWS] as const).map((v) => ({ id: v || "all", to: viewHref(v), label: s.deputy.tasks.views[v || "all"], active: view === v, count: lead?.counts[v || "all"] }))} />
          <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-3")}>
            <div className="sm:col-span-2"><SearchBox label={c.tasks.search} value={get("q")} onChange={(q) => set({ q })} /></div>
            <Select testid="filter-sender" label={c.tasks.sender} any={c.tasks.allSenders} value={get("sender")} onChange={(v) => set({ sender: v })} options={[["mayor", s.profile.types.mayor], ["deputy_mayor", s.profile.types.deputy_mayor]]} />
          </div>
          {leadership.loading && !lead && <Loading />}
          {leadership.error !== null && <ErrorBox error={leadership.error} onRetry={leadership.reload} />}
          {lead?.items.length === 0 && <Empty>{c.tasks.empty}</Empty>}
          {lead && lead.items.length > 0 && <ul className={clsx("space-y-2.5", leadership.loading && "opacity-60")} data-testid="leadership-list">{lead.items.map((t) => <DeputyTaskCard key={t.reference} task={t} base={`${COMMISSIONER}/leadership`} />)}</ul>}
          {lead && <Pager total={lead.total} filters={filters} />}
        </section>
      ) : (
        <section data-testid="admin-section" aria-label={c.tasks.administrative}>
          <p className="mb-3 text-sm text-brand-muted">{c.tasks.adminIntro}</p>
          <SubTabs label={c.tasks.administrative} items={["", ...TASK_VIEWS].map((v) => ({ id: `view-${v || "all"}`, to: viewHref(v), label: s.tasks.views[(v || "all") as keyof typeof s.tasks.views], active: view === v, count: mine?.counts[(v || "all") as keyof TaskList["counts"]] }))} />
          <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-3")}>
            <div className="sm:col-span-3"><SearchBox label={c.tasks.search} value={get("q")} onChange={(q) => set({ q })} /></div>
            <Select testid="filter-department" label={c.tasks.department} any={s.all} value={get("recipient")} onChange={(v) => set({ recipient: v })} options={(depts.data ?? []).map((d) => [`department:${d.code}`, dept(d)])} />
            <Select testid="filter-type" label={s.tasks.type} any={s.all} value={get("request_type")} onChange={(v) => set({ request_type: v })} options={COMMISSIONER_TASK_TYPES.map((x) => [x, s.tasks.types[x]])} />
          </div>
          {sent.loading && !mine && <Loading />}
          {sent.error !== null && <ErrorBox error={sent.error} onRetry={sent.reload} />}
          {mine?.items.length === 0 && <Empty>{c.tasks.empty}</Empty>}
          {mine && mine.items.length > 0 && <ul className={clsx("space-y-2.5", sent.loading && "opacity-60")} data-testid="admin-list">{mine.items.map((t) => <TaskItem key={t.reference} task={t} base={`${COMMISSIONER}/tasks`} />)}</ul>}
          {mine && <Pager total={mine.total} filters={filters} />}
        </section>
      )}
    </div>
  );
}

/** One assignment from the Mayor or the Deputy Mayor: answered in the same record, carried out through linked departmental tasks. */
export function CommissionerLeadershipPage() {
  const c = useCommissionerStrings();
  return (
    <LeadershipTaskPage
      api={`${COMMISSIONER}/leadership/tasks`}
      records={COMMISSIONER}
      back={{ to: `${COMMISSIONER}/tasks`, label: c.tasks.title }}
      texts={{ cannot: c.lead.cannot, waiting: c.lead.waiting, finished: c.lead.finished, submitted: c.lead.submitted, communication: c.lead.communication, submit: c.lead.submit, respond: c.lead.respond }}
      extra={(task) => <Delegation task={task} />}
    />
  );
}

function Delegation({ task }: { task: TaskDetail }) {
  const { s } = useM();
  const c = useCommissionerStrings();
  const open = !FINISHED.includes(task.status);
  return (
    <>
      {open && (
        <Section testid="delegate" title={c.lead.delegate} icon={<GitBranch className="h-5 w-5" />}>
          <p className="mb-3 text-sm text-brand-muted">{c.lead.delegateHint}</p>
          <ActionLink testid="delegate-link" to={`${COMMISSIONER}/tasks/new?${new URLSearchParams({ parent: task.reference })}`} icon={<Plus className="h-4 w-4" aria-hidden="true" />}>{c.tasks.newTask}</ActionLink>
        </Section>
      )}
      <LinkedTasks items={task.children} base={`${COMMISSIONER}/tasks`} title={s.tasks.linked} empty={c.lead.linkedEmpty} />
    </>
  );
}

export function CommissionerTaskFormPage() {
  const c = useCommissionerStrings();
  const { get } = useFilters();
  const parentRef = get("parent");
  const parent = useApi<TaskDetail>(parentRef ? `${COMMISSIONER}/leadership/tasks/${encodeURIComponent(parentRef)}` : null);
  if (parentRef) {
    if (parent.error !== null) return <><PageTitle title={c.tasks.newTask} back={{ to: `${COMMISSIONER}/tasks`, label: c.tasks.title }} /><ErrorBox error={parent.error} onRetry={parent.reload} /></>;
    if (!parent.data) return <Loading />;
    return <SenderTaskForm cfg={COMMISSIONER_SENDER} parent={{ reference: parent.data.reference, title: parent.data.title, back: `${COMMISSIONER}/leadership/${parent.data.reference}`, related: parent.data.related }} intro={c.form.delegateIntro} />;
  }
  return <SenderTaskForm cfg={COMMISSIONER_SENDER} intro={c.form.intro} />;
}

export function CommissionerTaskPage() {
  return <SenderTaskPage cfg={COMMISSIONER_SENDER} parentHref={(ref) => `${COMMISSIONER}/leadership/${ref}`} />;
}

// ---------- Departments ----------

export function CommissionerDepartmentsPage() {
  const c = useCommissionerStrings();
  const { data, error, loading, reload } = useApi<DepartmentRow[]>(`${COMMISSIONER}/departments`);
  return (
    <div data-testid="commissioner-departments">
      <PageTitle title={c.depts.title} intro={c.depts.intro}>
        <Link to={`${COMMISSIONER}/funds`} data-testid="open-funds" className="btn-outline inline-flex min-h-11 items-center gap-2"><Wallet className="h-4 w-4" aria-hidden="true" />{c.home.funds}</Link>
      </PageTitle>
      <Hierarchy />
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {data?.length === 0 && <Empty>{c.depts.noTasks}</Empty>}
      {data && <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="department-list">{data.map((d) => <DepartmentCard key={d.code} d={d} />)}</ul>}
      <div className="mt-5"><DemoNote /></div>
    </div>
  );
}

function DeptTasks({ items, empty, testid }: { items: DepartmentTaskRow[]; empty: string; testid: string }) {
  const c = useCommissionerStrings();
  if (items.length === 0) return <p className="text-sm text-brand-muted">{empty}</p>;
  return (
    <ul className="space-y-2" data-testid={testid}>
      {items.map((t) => t.openable ? <TaskItem key={t.reference} task={t} base={`${COMMISSIONER}/tasks`} /> : <ClosedTask key={t.reference} task={t} note={c.depts.notOpenable} />)}
    </ul>
  );
}

/** A task another workspace sent: counted and shown, but only its sender opens it. */
function ClosedTask({ task, note }: { task: TaskRow; note: string }) {
  const { s, f, date } = useM();
  return (
    <li data-testid={`task-${task.reference}`} data-openable="false" className="rounded-xl border border-brand-border bg-brand-background p-3.5">
      <span className="flex flex-wrap items-center gap-1.5"><PriorityPill priority={task.priority} />{task.overdue && <OverduePill />}<TaskStatusBadge status={task.status} /><Tag>{s.profile.types[task.sender.profile]}</Tag></span>
      <span className="mt-1.5 block font-semibold text-brand-text">{task.title}</span>
      <span className="mt-0.5 block text-xs text-brand-muted"><span className="font-mono">{task.reference}</span> · {task.due_date ? f(s.tasks.dueOn, { date: date(task.due_date) }) : s.tasks.noDue}</span>
      <span className="mt-1 block text-xs text-brand-muted">{note}</span>
    </li>
  );
}

export function CommissionerDepartmentPage() {
  const { s, t, f, n, ward, dateTime, category, dept } = useM();
  const c = useCommissionerStrings();
  const label = useEventTitle();
  const { code = "" } = useParams();
  const { data: d, error, loading, reload } = useApi<DepartmentDetail>(`${COMMISSIONER}/departments/${encodeURIComponent(code)}`);
  const back = { to: `${COMMISSIONER}/departments`, label: c.depts.title };
  if (loading) return <Loading />;
  if (error !== null || !d) return <><PageTitle title={c.depts.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const k = d.counts;
  const to = `department:${d.code}`;
  const ask = (type: string) => `${COMMISSIONER}/tasks/new?${new URLSearchParams({ type, to })}`;
  return (
    <article data-testid="commissioner-department" data-code={d.code}>
      <PageTitle back={back} title={dept(d)} intro={d.is_verified ? c.depts.verified : c.depts.proposed} />
      <Hierarchy />
      <ul className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7" data-testid="department-counts">
        {([["assigned", c.depts.assigned, false], ["open", c.depts.open, false], ["pending", c.depts.pending, false], ["awaiting_review", c.depts.awaiting_review, true], ["overdue", c.depts.overdue, true], ["high_priority", c.depts.high, true], ["completed", c.depts.completed, false]] as const).map(([key, text, alert]) => (
          <li key={key} data-testid={`count-${key}`} data-value={k[key]} className={clsx("rounded-2xl border bg-white p-3 shadow-sm", alert && k[key] > 0 ? "border-alert-border" : "border-brand-border")}>
            <span className={clsx("block text-2xl font-bold leading-none", alert && k[key] > 0 ? "text-alert" : "text-brand-text")}>{n(k[key])}</span>
            <span className="mt-1 block text-xs leading-tight text-brand-muted">{text}</span>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section testid="department-actions" title={c.depts.assign} icon={<Send className="h-5 w-5" />}>
            <p className="mb-3 text-sm text-brand-muted">{d.desks ? f(c.depts.desks, { n: d.desks }) : c.depts.noDesk}</p>
            <div className="flex flex-wrap gap-2">
              <ActionLink testid="assign-task" to={`${COMMISSIONER}/tasks/new?${new URLSearchParams({ to })}`} icon={<Plus className="h-4 w-4" aria-hidden="true" />}>{c.depts.assign}</ActionLink>
              {(["department_report", "field_inspection", "department_survey"] as const).map((t) => <ActionLink key={t} testid={`ask-${t}`} to={ask(t)}>{s.tasks.types[t]}</ActionLink>)}
            </div>
          </Section>
          <Section testid="dept-review" title={c.depts.review} icon={<ClipboardList className="h-5 w-5" />}>
            <DeptTasks items={d.tasks.awaiting_review} empty={c.depts.noTasks} testid="dept-review-list" />
          </Section>
          <Section testid="dept-active" title={c.depts.active} icon={<ClipboardList className="h-5 w-5" />}>
            <DeptTasks items={d.tasks.active} empty={c.depts.noTasks} testid="dept-active-list" />
          </Section>
          <Section testid="dept-done" title={c.depts.done}>
            <DeptTasks items={d.tasks.completed} empty={c.depts.noTasks} testid="dept-done-list" />
          </Section>
          <Section testid="dept-evidence" title={c.depts.evidence} icon={<FileWarning className="h-5 w-5" />}>
            {d.evidence.length === 0 ? <p className="text-sm text-brand-muted">{c.depts.noEvidence}</p> : (
              <ul className="space-y-3">
                {[...new Set(d.evidence.map((e) => e.task))].map((ref) => {
                  const files = d.evidence.filter((e) => e.task === ref);
                  return (
                    <li key={ref} className="rounded-xl border border-brand-border p-3">
                      <Link to={`${COMMISSIONER}/tasks/${ref}`} className="font-mono text-xs font-semibold text-brand-strong hover:underline">{ref}</Link>
                      <span className="ml-2 text-xs text-brand-muted">{s.tasks.kinds[files[0].response_kind]} · {dateTime(files[0].created_at)}</span>
                      <Files files={files} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
          <SubmitToMayor
            related={{ kind: "department", ref: d.code }}
            kinds={["department_summary", "escalation", "observation", "recommendation"] as SubmissionKind[]}
            history={d.submissions}
            onSent={reload}
            endpoint={`${COMMISSIONER}/submissions`}
            base={COMMISSIONER}
          />
          <p className="-mt-3 text-xs text-brand-muted" data-testid="performance-text"><span className="font-semibold">{c.depts.performance}: </span>{f(c.depts.performanceText, { assigned: k.assigned, completed: k.completed, overdue: k.overdue, pending: k.pending })}</p>
        </div>
        <div className="space-y-5">
          <Section title={c.depts.categories} icon={<Landmark className="h-5 w-5" />}>
            <div className="flex flex-wrap gap-1.5">{d.complaint_categories.map((x) => <Tag key={x}>{category("complaint", x)}</Tag>)}</div>
          </Section>
          <Section testid="dept-complaints" title={c.depts.complaints} link={d.complaints && d.complaints.total > 0 ? { to: `${COMMISSIONER}/complaints?department=${d.code}`, label: c.viewAll } : undefined}>
            {!d.complaints || d.complaints.items.length === 0 ? <p className="text-sm text-brand-muted">{c.depts.noComplaints}</p> : (
              <ul className="divide-y divide-brand-border text-sm">{d.complaints.items.slice(0, 8).map((x) => <li key={x.reference} className="py-2"><Link to={`${COMMISSIONER}/complaints/${x.reference}`} className="block font-semibold hover:text-brand-strong">{x.title}</Link><span className="text-xs text-brand-muted">{ward(x.ward)} · {t.myComplaints.statuses[x.status]}</span></li>)}</ul>
            )}
          </Section>
          {d.issues.length > 0 && (
            <Section testid="dept-issues" title={c.depts.issues} icon={<Megaphone className="h-5 w-5" />}>
              <ul className="divide-y divide-brand-border text-sm">{d.issues.map((x: CivicRow) => <li key={x.reference} className="py-2"><Link to={`${COMMISSIONER}/jan-awaaz/${x.reference}`} className="block font-semibold hover:text-brand-strong">{x.title}</Link><span className="text-xs text-brand-muted">{ward(x.ward)}</span></li>)}</ul>
            </Section>
          )}
          {d.ideas.length > 0 && (
            <Section testid="dept-ideas" title={c.depts.ideas} icon={<Lightbulb className="h-5 w-5" />}>
              <ul className="divide-y divide-brand-border text-sm">{d.ideas.map((x) => <li key={x.reference} className="py-2"><Link to={`${COMMISSIONER}/ideas/${x.reference}`} className="block font-semibold hover:text-brand-strong">{x.title}</Link><span className="text-xs text-brand-muted">{ward(x.ward)}</span></li>)}</ul>
            </Section>
          )}
          <Section testid="dept-history" title={c.depts.history} icon={<History className="h-5 w-5" />}>
            {d.history.length === 0 ? <p className="text-sm text-brand-muted">{c.depts.noHistory}</p> : (
              <Timeline items={d.history.map((e, i) => ({ key: i, title: <>{label(e)} · <span className="font-mono text-xs">{e.task.reference}</span></>, meta: `${s.profile.types[e.actor_profile]} · ${dateTime(e.created_at)}`, note: e.remarks }))} />
            )}
          </Section>
        </div>
      </div>
      <div className="mt-5"><DemoNote /></div>
    </article>
  );
}

// ---------- Civic Issues ----------

export function CommissionerCivicPage() {
  const { s } = useM();
  const c = useCommissionerStrings();
  const vimp = useApi<CivicRow[]>(`${COMMISSIONER}/jan-awaaz/priority`);
  return (
    <div data-testid="commissioner-civic">
      <PageTitle title={c.civic.title} intro={c.civic.intro} />
      <Hierarchy />
      <ul className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <li><Link to={`${COMMISSIONER}/ideas`} data-testid="open-ideas" className="flex h-full items-start gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm hover:border-brand-primary"><Lightbulb className="h-6 w-6 shrink-0 text-brand-primary" aria-hidden="true" /><span><span className="block text-lg font-bold text-brand-text">{c.civic.ideas}</span><span className="text-sm text-brand-muted">{s.deputy.ideas.intro}</span></span></Link></li>
        <li><Link to={`${COMMISSIONER}/jan-awaaz`} data-testid="open-jan-awaaz" className="flex h-full items-start gap-3 rounded-2xl border border-brand-border bg-white p-4 shadow-sm hover:border-brand-primary"><Megaphone className="h-6 w-6 shrink-0 text-brand-primary" aria-hidden="true" /><span><span className="block text-lg font-bold text-brand-text">{c.civic.janAwaaz}</span><span className="text-sm text-brand-muted">{s.deputy.civic.intro}</span></span></Link></li>
      </ul>
      <Section testid="civic-vimp" title={c.stats.vimp} icon={<Siren className="h-5 w-5" />} tone={vimp.data && vimp.data.length > 0 ? "alert" : undefined}>
        <p className="mb-3 text-sm text-brand-muted">{c.civic.vimpRule}</p>
        {vimp.loading && <Loading />}
        {vimp.error !== null && <ErrorBox error={vimp.error} onRetry={vimp.reload} />}
        {vimp.data?.length === 0 && <p className="text-sm text-brand-muted" data-testid="no-vimp">{s.deputy.civic.vimpEmpty}</p>}
        {vimp.data && vimp.data.length > 0 && <ul className="space-y-2.5" data-testid="vimp-list">{vimp.data.map((x) => <li key={x.reference}><VimpCard issue={x} /></li>)}</ul>}
      </Section>
    </div>
  );
}

// ---------- Funds ----------

export function CommissionerFundsPage() {
  const { t, lang, n, f, date, ward } = useM();
  const c = useCommissionerStrings();
  const { get, set } = useFilters();
  const dataset = get("dataset") === "demo" ? "demo" : "official";
  const { data: m, error, loading, reload } = useApi<FundsMonitor>(`${COMMISSIONER}/funds?dataset=${dataset}`);
  const [open, setOpen] = useState<string | null>(null);
  const money = (v: string | null) => (v === null ? c.funds.notAvailable : rupeesShort(v, lang, t));
  return (
    <div data-testid="commissioner-funds" data-dataset={dataset}>
      <PageTitle back={{ to: `${COMMISSIONER}/departments`, label: c.depts.title }} title={c.funds.title} intro={c.funds.intro} />
      <Hierarchy />
      <div role="group" aria-label={c.funds.title} className="mb-4 inline-flex rounded-full border border-brand-border bg-white p-1">
        {(["official", "demo"] as const).map((d) => (
          <button key={d} type="button" data-testid={`dataset-${d}`} aria-pressed={dataset === d} onClick={() => set({ dataset: d === "official" ? "" : d })} className={clsx("min-h-10 rounded-full px-4 text-sm font-semibold", dataset === d ? "bg-brand-strong text-white" : "text-brand-text hover:bg-brand-light")}>{c.funds[d]}</button>
        ))}
      </div>
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {m && (
        <div className="space-y-5">
          {m.is_demo && <p role="note" data-testid="funds-demo" className="rounded-xl border border-brand-strong bg-brand-light p-3 text-sm font-semibold text-brand-strong">{c.funds.demoNote}</p>}
          {m.budget && (
            <Section testid="funds-budget" title={`${c.funds.budget} · ${f(t.funds.fyShort, { fy: m.budget.financial_year })}`} icon={<Wallet className="h-5 w-5" />}>
              <p className="mb-3 text-sm text-brand-muted">{f(c.funds.lines, { n: m.budget.line_count })}</p>
              <Facts rows={[
                [c.funds.receipts, money(m.budget.receipts_total)],
                [c.funds.expenditure, money(m.budget.expenditure_total)],
                [c.funds.source, <span key="s">{lang === "mr" && m.budget.source.title_mr ? m.budget.source.title_mr : m.budget.source.title_en} · {m.budget.source.publisher}{m.budget.source.retrieved_on && <> · {f(c.funds.retrieved, { date: date(m.budget.source.retrieved_on) })}</>}</span>],
              ]} />
              <h3 className="mb-2 mt-4 text-sm font-bold">{c.funds.measures}</h3>
              <ul className="grid gap-2 sm:grid-cols-2" data-testid="funds-measures">
                {m.budget.measures.map((x) => (
                  <li key={x.measure} data-testid={`measure-${x.measure}`} data-available={x.available} className="rounded-lg border border-brand-border p-2.5 text-sm">
                    <span className="font-semibold">{t.funds.measures[x.measure]}</span>: {x.available ? money(x.total) : <span className="text-brand-muted">{c.funds.notAvailable}</span>}
                    {x.note && <span className="block text-xs text-brand-muted">{x.note}</span>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section testid="funds-missing" title={c.funds.missing} icon={<FileWarning className="h-5 w-5" />}>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(Object.keys(m.missing) as (keyof FundsMonitor["missing"])[]).map((k) => <li key={k} data-testid={`missing-${k}`} data-value={m.missing[k]} className="rounded-lg bg-brand-background p-3 text-sm"><span className="block text-2xl font-bold">{n(m.missing[k])}</span>{c.funds.gaps[k]}</li>)}
            </ul>
          </Section>
          <Section testid="funds-projects" title={c.funds.projects} icon={<Building2 className="h-5 w-5" />}>
            <p className="mb-3 text-xs text-brand-muted">{c.funds.utilisationHint} {c.funds.actionsHint}</p>
            {m.projects.length === 0 ? <p className="text-sm text-brand-muted">{c.funds.noProjects}</p> : (
              <ul className="space-y-3">
                {m.projects.map((p) => (
                  <li key={p.code} data-testid={`project-${p.code}`} className="rounded-xl border border-brand-border bg-white p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-brand-text">{lang === "mr" ? p.name_mr : p.name_en}</p>
                        <p className="text-xs text-brand-muted">{ward(p.ward)} · {p.location} · {p.financial_year}</p>
                      </div>
                      <span className="flex flex-wrap gap-1.5"><Tag strong>{c.funds.verification[p.verification_status]}</Tag>{p.is_demo && <Tag>{c.funds.demo}</Tag>}</span>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                      <div><dt className="text-xs text-brand-muted">{c.funds.released}</dt><dd className="font-semibold">{money(p.totals.released)}</dd></div>
                      <div><dt className="text-xs text-brand-muted">{c.funds.spent}</dt><dd className="font-semibold">{money(p.totals.expenditure)}</dd></div>
                      <div><dt className="text-xs text-brand-muted">{c.funds.utilisation}</dt><dd className="font-semibold" data-testid="utilisation" data-value={p.utilisation_percent ?? ""}>{p.utilisation_percent === null ? c.funds.utilisationNa : `${n(p.utilisation_percent)}%`}</dd></div>
                      <div><dt className="text-xs text-brand-muted">{c.funds.status}</dt><dd className="font-semibold">{p.status.replaceAll("_", " ")}</dd></div>
                    </dl>
                    <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
                      <Tag>{f(c.funds.documents, { n: p.documents })}</Tag>
                      {p.last_updated && <Tag>{f(c.funds.lastUpdated, { date: date(p.last_updated) })}</Tag>}
                      {p.gaps.map((g) => <Tag key={g} strong>{c.funds.gaps[g]}</Tag>)}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link to={`/funds/projects/${p.code}`} className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-strong hover:underline">{c.funds.open}</Link>
                      <button type="button" data-testid="project-act" aria-expanded={open === p.code} onClick={() => setOpen(open === p.code ? null : p.code)} className="btn-outline min-h-10 text-sm">{c.funds.flag} · {c.funds.explain} · {c.funds.observe}</button>
                    </div>
                    {open === p.code && (
                      <div className="mt-3">
                        <SubmitToMayor related={{ kind: "project", ref: p.code }} kinds={["verification_flag", "clarification", "observation"] as SubmissionKind[]} history={[]} onSent={() => setOpen(null)} endpoint={`${COMMISSIONER}/submissions`} base={COMMISSIONER} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}

// ---------- Reports ----------

function csvCell(v: string | number) {
  const text = String(v);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function Table({ head, rows, testid }: { head: string[]; rows: (string | number | ReactNode)[][]; testid: string }) {
  const { n } = useM();
  const c = useCommissionerStrings();
  if (rows.length === 0) return <p className="text-sm text-brand-muted">{c.reports.none}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-sm" data-testid={testid}>
        <thead><tr className="border-b border-brand-border text-left text-xs text-brand-muted">{head.map((h, i) => <th key={h} className={clsx("py-1.5 font-semibold", i > 0 && "text-right")}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-brand-border">{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={clsx("py-1.5", j > 0 && "text-right")}>{typeof v === "number" ? n(v) : v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function CommissionerReportsPage() {
  const { s, ja, ward, dept, dateTime, date } = useM();
  const c = useCommissionerStrings();
  const r = c.reports;
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const depts = useApi<DepartmentRow[]>(`${COMMISSIONER}/departments`);
  const rep = useApi<CommissionerReport>(`${COMMISSIONER}/reports?${query(["start", "end", "department", "ward", "status"])}`);
  const d = rep.data ?? rep.last;
  const counts = (o: Partial<Record<string, number>>, name: (k: string) => string) => Object.entries(o).map(([k, v]) => [name(k), v ?? 0]);
  const download = () => {
    if (!d) return;
    const lines: (string | number)[][] = [[c.title], [r.notOfficial], [f2(r.generated, d.generated_at)], []];
    lines.push([r.workload], ["code", r.department, c.depts.assigned, c.depts.pending, c.depts.awaiting_review, c.depts.overdue, c.depts.completed]);
    d.departments.forEach((x) => lines.push([x.code, x.name_en, x.assigned, x.pending, x.awaiting_review, x.overdue, x.completed]));
    lines.push([], [r.wards], [s.complaints.ward, s.home.totalComplaints, c.depts.open, c.stats.resolved, c.stats.overdue]);
    d.wards.forEach((x) => lines.push([x.ward, x.total, x.open, x.resolved, x.overdue]));
    lines.push([], [r.trend], [r.month, r.submittedN, r.resolvedN]);
    d.trend.forEach((x) => lines.push([x.month, x.submitted, x.resolved]));
    lines.push([], [r.pending], ["reference", "title", "status", "due"]);
    d.pending.forEach((x) => lines.push([x.reference, x.title, x.status, x.due_date ?? ""]));
    lines.push([], [r.overdue], ["reference", "title", "status", "due"]);
    d.overdue.forEach((x) => lines.push([x.reference, x.title, x.status, x.due_date ?? ""]));
    lines.push([], [r.leadership]);
    Object.entries(d.leadership).forEach(([k, v]) => lines.push([k, v ?? 0]));
    lines.push([], [r.janAwaaz]);
    Object.entries(d.jan_awaaz).forEach(([k, v]) => lines.push([k, v ?? 0]));
    lines.push([], [r.feasibility]);
    Object.entries(d.idea_feasibility).forEach(([k, v]) => lines.push([k, v ?? 0]));
    const blob = new Blob(["\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kolhapur-setu-commissioner-report-${d.generated_at.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const f2 = (tpl: string, iso: string) => tpl.replace("{date}", dateTime(iso));
  const taskRow = (x: TaskRow) => [x.sender.profile === "commissioner" ? <Link key="l" to={`${COMMISSIONER}/tasks/${x.reference}`} className="font-semibold text-brand-strong hover:underline">{x.title}</Link> : x.title, s.tasks.statuses[x.status], x.due_date ? date(x.due_date) : "–"];
  return (
    <div data-testid="commissioner-reports">
      <PageTitle back={{ to: COMMISSIONER, label: c.tabs.home }} title={r.title} intro={r.intro}>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button type="button" data-testid="report-print" onClick={() => window.print()} className="btn-outline inline-flex min-h-11 items-center gap-2"><Printer className="h-4 w-4" aria-hidden="true" />{r.print}</button>
          <button type="button" data-testid="report-csv" disabled={!d} onClick={download} className="btn-primary inline-flex min-h-11 items-center gap-2 disabled:opacity-60"><Download className="h-4 w-4" aria-hidden="true" />{r.csv}</button>
        </div>
      </PageTitle>
      <p role="note" data-testid="report-not-official" className="mb-4 rounded-xl border border-brand-strong bg-brand-light p-3 text-sm font-semibold text-brand-strong">{r.notOfficial}</p>
      <div className={clsx(CARD, "mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 print:hidden")}>
        <Field label={r.from}>{(id) => <input id={id} type="date" data-testid="report-start" value={get("start")} onChange={(e) => set({ start: e.target.value })} className="form-input py-2.5!" />}</Field>
        <Field label={r.to}>{(id) => <input id={id} type="date" data-testid="report-end" value={get("end")} onChange={(e) => set({ end: e.target.value })} className="form-input py-2.5!" />}</Field>
        <Select testid="report-department" label={r.department} any={r.allDepartments} value={get("department")} onChange={(v) => set({ department: v })} options={(depts.data ?? []).map((x) => [x.code, dept(x)])} />
        <Select testid="report-ward" label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
        <Select testid="report-status" label={r.status} any={s.all} value={get("status")} onChange={(v) => set({ status: v })} options={TASK_STATUSES.map((x) => [x, s.tasks.statuses[x]])} />
      </div>
      {rep.loading && !d && <Loading />}
      {rep.error !== null && <ErrorBox error={rep.error} onRetry={rep.reload} />}
      {d && (
        <div className={clsx("space-y-5", rep.loading && "opacity-60")}>
          <p className="text-xs text-brand-muted" data-testid="report-generated">{f2(r.generated, d.generated_at)}</p>
          <Section testid="report-workload" title={r.workload}>
            <Table testid="table-workload" head={[r.department, c.depts.assigned, c.depts.pending, c.depts.awaiting_review, c.depts.overdue, c.depts.completed]} rows={d.departments.map((x) => [dept(x), x.assigned, x.pending, x.awaiting_review, x.overdue, x.completed])} />
          </Section>
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
            <Section testid="report-wards" title={r.wards}>
              <Table testid="table-wards" head={[s.complaints.ward, s.home.totalComplaints, c.depts.open, c.stats.resolved, c.stats.overdue]} rows={d.wards.map((x) => [ward(x.ward), x.total, x.open, x.resolved, x.overdue])} />
            </Section>
            <Section testid="report-trend" title={r.trend}>
              <Table testid="table-trend" head={[r.month, r.submittedN, r.resolvedN]} rows={d.trend.map((x) => [x.month, x.submitted, x.resolved])} />
            </Section>
            <Section testid="report-pending" title={r.pending}>
              <Table testid="table-pending" head={[s.tasks.taskTitle, r.status, s.tasks.due]} rows={d.pending.map(taskRow)} />
            </Section>
            <Section testid="report-overdue" title={r.overdue}>
              <Table testid="table-overdue" head={[s.tasks.taskTitle, r.status, s.tasks.due]} rows={d.overdue.map(taskRow)} />
            </Section>
            <Section testid="report-leadership" title={r.leadership}>
              <Table testid="table-leadership" head={[r.status, r.count]} rows={counts(d.leadership, (k) => s.tasks.statuses[k as keyof typeof s.tasks.statuses] ?? k)} />
            </Section>
            <Section testid="report-jan-awaaz" title={r.janAwaaz}>
              <Table testid="table-jan-awaaz" head={[r.status, r.count]} rows={counts(d.jan_awaaz, (k) => ja.verification[k as keyof typeof ja.verification] ?? k)} />
            </Section>
            <Section testid="report-feasibility" title={r.feasibility}>
              <Table testid="table-feasibility" head={[r.status, r.count]} rows={counts(d.idea_feasibility, (k) => s.tasks.statuses[k as keyof typeof s.tasks.statuses] ?? k)} />
            </Section>
            <Section testid="report-progress" title={r.progress}>
              {d.progress_reports.length === 0 ? <p className="text-sm text-brand-muted">{r.none}</p> : (
                <ul className="divide-y divide-brand-border text-sm">
                  {d.progress_reports.map((x, i) => (
                    <li key={i} className="py-2">
                      <span className="text-xs font-bold text-brand-strong">{s.tasks.kinds[x.kind]}</span> · <span className="text-xs text-brand-muted">{dateTime(x.created_at)}</span>
                      <span className="block font-semibold">{x.task.openable ? <Link to={`${COMMISSIONER}/tasks/${x.task.reference}`} className="hover:text-brand-strong">{x.task.title}</Link> : x.task.title}</span>
                      <span className="line-clamp-2 block text-brand-muted">{x.body}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
          <DemoNote />
        </div>
      )}
    </div>
  );
}

// ---------- Submissions to the Mayor, and the action log ----------

export function CommissionerSubmissionsPage() {
  const c = useCommissionerStrings();
  const filters = useFilters();
  const list = useApi<SubmissionList>(`${COMMISSIONER}/submissions?${filters.query([])}`);
  const d = list.data ?? list.last;
  return (
    <div data-testid="commissioner-submissions">
      <PageTitle back={{ to: COMMISSIONER, label: c.tabs.home }} title={c.submissions.title} intro={c.submissions.intro} />
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{c.submissions.empty}</Empty>}
      {d && <ul className="space-y-2.5">{d.items.map((v) => <SubmissionCard key={v.id} x={v} base={COMMISSIONER} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

type AuditList = { items: { action: string; entity: string; entity_ref: string | null; after: unknown; created_at: string }[]; total: number };

export function CommissionerAuditPage() {
  const { dateTime } = useM();
  const c = useCommissionerStrings();
  const filters = useFilters();
  const list = useApi<AuditList>(`${COMMISSIONER}/audit?${filters.query([])}`);
  const d = list.data ?? list.last;
  return (
    <div data-testid="commissioner-audit">
      <PageTitle back={{ to: COMMISSIONER, label: c.tabs.home }} title={c.audit.title} intro={c.audit.intro} />
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{c.audit.empty}</Empty>}
      {d && d.items.length > 0 && (
        <ul className={clsx(CARD, "divide-y divide-brand-border p-0!")}>
          {d.items.map((x, i) => (
            <li key={i} data-testid="audit-row" className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm">
              <span className="font-mono text-xs font-semibold text-brand-strong">{x.action}</span>
              <span className="text-brand-text">{x.entity}{x.entity_ref && <> · <span className="font-mono">{x.entity_ref}</span></>}</span>
              <span className="ml-auto text-xs text-brand-muted">{dateTime(x.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}
