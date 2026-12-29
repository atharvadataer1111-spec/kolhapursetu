/** Complaints, Idea Bank and Jan Awaaz as the Deputy Mayor and the Commissioner see them: read, review, and send observations to
 *  the Mayor. The pages work in the workspace that opens them (useBase). The Commissioner also creates departmental tasks here.
 *  Nothing here changes a record's status, priority, publication or threshold. */
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { ClipboardCheck, ClipboardList, History, Landmark, Lightbulb, Link2, MapPin, Repeat, Siren } from "lucide-react";
import { apiRecipientDesignation, apiRecipientName, localRecipient, StatusBadge } from "~/features/complaints/shared";
import { IDEA_CATEGORIES, IDEA_STATUSES } from "~/features/ideas/api";
import { IdeaStatusBadge } from "~/features/ideas/shared";
import { JA_CATEGORIES, type Verification } from "~/features/jan-awaaz/api";
import { eventText } from "~/features/jan-awaaz/IssueDetailPage";
import { StageBadge, SupportProgress } from "~/features/jan-awaaz/shared";
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES, type ComplaintStatus } from "~/lib/api";
import {
  CIVIC_STATES, PRIORITIES, useApi, type DepartmentRow, type CivicDetail, type CivicList, type CivicRow, type DeputyComplaintSummary, type DeputyExtras, type GroupDetail, type GroupReview, type MayorComplaintDetail,
  type MayorComplaintList, type MayorIdeaDetail, type MayorIdeaList, type Problem, type SubmissionKind, type TaskRow,
} from "./api";
import { useCommissionerStrings } from "./commissionerStrings";
import { HierarchyNote, SubmitToMayor } from "./DeputyPages";
import { GroupItem } from "./RecurringPages";
import { recordHref } from "./TaskPages";
import {
  Avatar, CARD, CivicItem, ComplaintItem, Empty, ErrorBox, Facts, IdeaItem, Loading, OverduePill, PageTitle, Pager, Photos, PriorityPill, SearchBox, Section, Select, SubTabs, Tag, TaskItem, Timeline,
  ActionLink, Field, useBase, useFilters, useM, useWardOptions, VimpCard,
} from "./shared";

const VIEWS = ["", "important", "unresolved", "resolved", "overdue", "linked"] as const;
const COMMISSIONER = "/commissioner";
type RecordKind = "complaint" | "group" | "idea" | "issue";

/** What each workspace may send to the Mayor about a record (the server checks the same lists). */
function useSubmitKinds(kind: RecordKind): SubmissionKind[] {
  const base = useBase();
  if (base === COMMISSIONER) return kind === "idea" ? ["recommendation", "finding", "observation", "clarification"] : ["finding", "observation", "recommendation", "escalation", "clarification"];
  return {
    complaint: ["observation", "priority_request", "recommendation", "clarification"],
    group: ["priority_request", "observation", "recommendation", "clarification"],
    idea: ["recommendation", "feasibility_request", "observation", "clarification"],
    issue: ["recommendation", "observation", "clarification", "priority_request"],
  }[kind] as SubmissionKind[];
}

function Submit({ kind, ref, history, onSent }: { kind: RecordKind; ref: string; history: Parameters<typeof SubmitToMayor>[0]["history"]; onSent: () => void }) {
  const base = useBase();
  return <SubmitToMayor related={{ kind, ref }} kinds={useSubmitKinds(kind)} history={history} onSent={onSent} endpoint={`${base}/submissions`} base={base} />;
}

/** The Commissioner's actions on a record: each opens a departmental task linked to it. Nothing else changes the record. */
function RecordActions({ kind, ref }: { kind: RecordKind; ref: string }) {
  const base = useBase();
  const c = useCommissionerStrings();
  if (base !== COMMISSIONER) return null;
  const items = Object.entries(c.records[kind]) as [string, string][];
  return (
    <Section testid="commissioner-actions" title={c.records.actions} icon={<ClipboardCheck className="h-5 w-5" />}>
      <p className="mb-3 text-sm text-brand-muted">{c.records.actionsHint}</p>
      <div className="flex flex-wrap gap-2">
        {items.map(([type, label]) => <ActionLink key={type} testid={`act-${type}`} to={`${COMMISSIONER}/tasks/new?${new URLSearchParams({ type, kind, ref })}`}>{label}</ActionLink>)}
      </div>
    </Section>
  );
}

function taskBase(base: string, t: TaskRow) {
  if (base !== COMMISSIONER) return `${base}/tasks`;
  return t.sender.profile === "commissioner" ? `${COMMISSIONER}/tasks` : `${COMMISSIONER}/leadership`;
}

function Hierarchy() {
  const base = useBase();
  const c = useCommissionerStrings();
  return <HierarchyNote text={base === COMMISSIONER ? c.hierarchy : undefined} />;
}


function OwnTasks({ tasks, others }: { tasks: TaskRow[]; others: number }) {
  const { s, f } = useM();
  const base = useBase();
  const c = useCommissionerStrings();
  const x = base === COMMISSIONER ? { ...s.deputy.complaints, ...c.records } : s.deputy.complaints;
  return (
    <Section testid="own-tasks" title={x.yourTasks} icon={<ClipboardList className="h-5 w-5" />}>
      {tasks.length === 0 ? <p className="text-sm text-brand-muted">{x.noOwnTasks}</p> : <ul className="space-y-2">{tasks.map((t) => <TaskItem key={t.reference} task={t} base={taskBase(base, t)} />)}</ul>}
      {others > 0 && <p className="mt-3 text-xs text-brand-muted" data-testid="other-tasks">{f(x.otherTasks, { n: others })}</p>}
    </Section>
  );
}

// ---------- complaints ----------

export function DeputyComplaintsPage() {
  const { s, t, n, f, ward, lang } = useM();
  const base = useBase();
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const view = get("view");
  const wide = base === COMMISSIONER;
  const cs = useCommissionerStrings();
  const depts = useApi<DepartmentRow[]>(wide ? `${COMMISSIONER}/departments` : null);
  const summary = useApi<DeputyComplaintSummary>(`${base}/complaints/summary`);
  // The Commissioner also filters by department, status, priority, dates and how long a complaint has been waiting.
  const keys = wide ? ["view", "q", "category", "ward", "sort", "department", "status", "priority", "submitted_from", "submitted_to", "min_days"] : ["view", "q", "category", "ward", "sort"];
  const list = useApi<MayorComplaintList>(`${base}/complaints?${query(keys)}`);
  const d = list.data ?? list.last;
  const sm = summary.data;
  const x = s.deputy.complaints;
  const tile = (k: "total" | "important" | "unresolved" | "resolved" | "overdue" | "linked", v: string, alert = false) => {
    const value = sm?.[k] ?? 0;
    const on = view === v;
    const red = alert && value > 0;
    return (
      <li key={k}>
        <Link to={v ? `?view=${v}` : `${base}/complaints`} data-testid={`stat-${k}`} data-value={value} aria-current={on ? "page" : undefined} className={clsx("block h-full rounded-2xl border bg-white p-4 shadow-sm transition-colors hover:border-brand-primary", on ? "border-brand-strong ring-1 ring-brand-strong" : red ? "border-alert-border" : "border-brand-border")}>
          <span className={clsx("block text-3xl font-bold leading-none", red ? "text-alert" : "text-brand-text")}>{sm ? n(value) : "–"}</span>
          <span className="mt-1.5 block text-sm leading-tight text-brand-muted">{x[k === "total" ? "total" : k]}</span>
        </Link>
      </li>
    );
  };
  return (
    <div data-testid="deputy-complaints">
      <PageTitle title={x.title} intro={x.intro} />
      <ul className="mb-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="complaint-summary">
        {tile("total", "")}{tile("important", "important", true)}{tile("unresolved", "unresolved")}{tile("resolved", "resolved")}{tile("overdue", "overdue", true)}{tile("linked", "linked")}
      </ul>
      {sm && <p className="mb-5 text-xs text-brand-muted">{f(x.overdueHint, { days: sm.overdue_days })}</p>}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SubTabs label={x.title} items={VIEWS.map((v) => ({ id: v || "all", to: v ? `?view=${v}` : `${base}/complaints`, label: x.views[v || "all"], active: view === v }))} />
          <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-3")}>
            <div className="sm:col-span-3"><SearchBox label={x.search} value={get("q")} onChange={(q) => set({ q })} /></div>
            <Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={COMPLAINT_CATEGORIES.map((c) => [c, t.complaint.categories[c]])} />
            <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
            <Select label={s.complaints.sort} value={get("sort") || "newest"} onChange={(v) => set({ sort: v === "newest" ? "" : v })} options={[["newest", s.complaints.sorts.newest], ["oldest", s.complaints.sorts.oldest], ["priority", s.complaints.sorts.priority]]} />
            {wide && (
              <>
                <Select testid="filter-department" label={cs.complaints.department} any={s.all} value={get("department")} onChange={(v) => set({ department: v })} options={(depts.data ?? []).map((x) => [x.code, lang === "mr" ? x.name_mr : x.name_en])} />
                <Select testid="filter-status" label={cs.complaints.status} any={s.all} value={get("status")} onChange={(v) => set({ status: v })} options={COMPLAINT_STATUSES.map((v) => [v, t.myComplaints.statuses[v]])} />
                <Select testid="filter-priority" label={s.tasks.priority} any={s.all} value={get("priority")} onChange={(v) => set({ priority: v })} options={PRIORITIES.map((v) => [v, s.priorities[v]])} />
                <Field label={cs.complaints.from}>{(id) => <input id={id} type="date" data-testid="filter-from" value={get("submitted_from")} onChange={(e) => set({ submitted_from: e.target.value })} className="form-input py-2.5!" />}</Field>
                <Field label={cs.complaints.to}>{(id) => <input id={id} type="date" data-testid="filter-to" value={get("submitted_to")} onChange={(e) => set({ submitted_to: e.target.value })} className="form-input py-2.5!" />}</Field>
                <Select testid="filter-days" label={cs.complaints.pendingFor} any={s.all} value={get("min_days")} onChange={(v) => set({ min_days: v })} options={["3", "7", "15", "30", "60"].map((v) => [v, f(cs.complaints.days, { n: Number(v) })])} />
              </>
            )}
          </div>
          {list.loading && !d && <Loading />}
          {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
          {d?.items.length === 0 && <Empty>{s.complaints.empty}</Empty>}
          {d && <ul className={clsx("space-y-2.5", list.loading && "opacity-60")} data-testid="deputy-complaint-list">{d.items.map((c) => <ComplaintItem key={c.reference} c={c} />)}</ul>}
          {d && <Pager total={d.total} filters={filters} />}
        </div>
        <div className="space-y-5">
          <Section testid="deputy-recurring" title={x.recurring} icon={<Repeat className="h-5 w-5" />}>
            {summary.error !== null && <ErrorBox error={summary.error} onRetry={summary.reload} />}
            {sm && (sm.recurring.length === 0 ? <p className="text-sm text-brand-muted">{x.recurringEmpty}</p> : <ul className="space-y-2">{sm.recurring.map((g) => <GroupItem key={g.id} g={g} />)}</ul>)}
          </Section>
          <Section testid="deputy-by-prabhag" title={x.byPrabhag} icon={<MapPin className="h-5 w-5" />}>
            {sm && (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-brand-muted"><th className="py-1 font-semibold">{s.complaints.ward}</th><th className="py-1 text-right font-semibold">{s.home.totalComplaints}</th><th className="py-1 text-right font-semibold">{x.unresolved}</th><th className="py-1 text-right font-semibold">{x.overdue}</th></tr></thead>
                <tbody className="divide-y divide-brand-border">
                  {sm.by_prabhag.map((w) => (
                    <tr key={w.ward}><td className="py-1.5"><Link to={`?ward=${w.ward}`} className="font-semibold text-brand-strong hover:underline">{ward(w.ward)}</Link></td><td className="py-1.5 text-right">{n(w.total)}</td><td className="py-1.5 text-right">{n(w.open)}</td><td className={clsx("py-1.5 text-right", w.overdue > 0 && "font-bold text-alert")}>{n(w.overdue)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

export function DeputyComplaintPage() {
  const { s, t, lang, f, ward, dateTime, category } = useM();
  const base = useBase();
  const { reference = "" } = useParams();
  const { data: c, error, loading, reload } = useApi<MayorComplaintDetail & DeputyExtras>(`${base}/complaints/${encodeURIComponent(reference)}`);
  const x = s.complaints;
  const d = s.deputy.complaints;
  const back = { to: `${base}/complaints`, label: d.title };
  if (loading) return <Loading />;
  if (error !== null || !c) return <><PageTitle title={d.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const person = localRecipient(c.recipient);
  return (
    <article data-testid="deputy-complaint" data-status={c.status} data-priority={c.priority}>
      <PageTitle back={back} title={c.title}><span className="flex flex-wrap items-center gap-1.5"><PriorityPill priority={c.priority} />{c.overdue && <OverduePill />}<StatusBadge status={c.status} /></span></PageTitle>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={x.description}>
            <p className="whitespace-pre-line text-brand-text">{c.description}</p>
            <h3 className="mb-2 mt-4 text-sm font-bold text-brand-text">{d.evidence}</h3>
            {c.attachments.length > 0 ? <Photos photos={c.attachments} alt={(n) => f(x.photo, { n })} /> : <p className="text-sm text-brand-muted">{d.noPhotos}</p>}
          </Section>
          <OwnTasks tasks={c.tasks} others={c.other_tasks} />
          <RecordActions kind="complaint" ref={c.reference} />
          <Submit kind="complaint" ref={c.reference} history={c.submissions} onSent={reload} />
        </div>
        <div className="space-y-5">
          <Section title={x.addressedTo}>
            <div className="mb-4 flex items-center gap-3">
              <Avatar code={person.id} className="h-12 w-12" />
              <div className="min-w-0"><p className="font-bold text-brand-text">{apiRecipientName(c.recipient, t, lang)}</p><p className="text-xs text-brand-muted">{apiRecipientDesignation(c.recipient, t, lang)}</p></div>
            </div>
            <Facts rows={[
              [x.reference, <span key="r" className="font-mono">{c.reference}</span>],
              [x.category, category("complaint", c.category)],
              [x.ward, ward(c.ward)],
              [x.location, c.location],
              [x.submitted, dateTime(c.created_at)],
              [x.status, c.pending_days === null ? t.myComplaints.statuses[c.status] : c.pending_days === 0 ? x.pendingToday : f(c.pending_days === 1 ? x.pendingDay : x.pendingDays, { n: c.pending_days })],
            ]} />
            {c.group && <p className="mt-3 text-sm"><Link to={`${base}/complaints/recurring/${c.group.id}`} className="inline-flex items-center gap-1.5 font-semibold text-brand-strong hover:underline"><Repeat className="h-4 w-4" aria-hidden="true" />{f(x.group, { place: c.group.location })}</Link></p>}
            {c.ideas.length > 0 && <p className="mt-3 text-sm text-brand-text">{x.linkedIdeas}: {c.ideas.map((v) => <Link key={v.reference} to={`${base}/ideas/${v.reference}`} className="mr-2 font-semibold text-brand-strong hover:underline">{v.title}</Link>)}</p>}
          </Section>
          <Section title={d.history} icon={<History className="h-5 w-5" />}>
            <Timeline items={c.history.map((h, k) => ({ key: k, title: t.myComplaints.statuses[h.to_status], meta: `${dateTime(h.changed_at)} · ${x.by[h.changed_by]}`, note: h.remarks }))} />
          </Section>
        </div>
      </div>
    </article>
  );
}

export function DeputyGroupPage() {
  const { s, n, ward, category } = useM();
  const base = useBase();
  const { id = "" } = useParams();
  const { data: g, error, loading, reload } = useApi<GroupDetail & DeputyExtras>(`${base}/complaints/recurring/${encodeURIComponent(id)}`);
  const d = s.deputy.complaints;
  const back = { to: `${base}/complaints`, label: d.title };
  if (loading) return <Loading />;
  if (error !== null || !g) return <><PageTitle title={d.recurring} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  return (
    <article data-testid="deputy-group">
      <PageTitle back={back} title={`${category("group", g.category)} · ${g.location}`} intro={ward(g.ward)}><PriorityPill priority={g.priority} /></PageTitle>
      <ul className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([[d.total, g.total], [d.unresolved, g.open], [d.resolved, g.resolved], [d.overdue, g.overdue]] as const).map(([label, v]) => <li key={label} className={clsx(CARD, "text-center")}><span className="block text-2xl font-bold">{n(v)}</span><span className="text-xs text-brand-muted">{label}</span></li>)}
      </ul>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={s.tasks.relatedKinds.group} icon={<Repeat className="h-5 w-5" />}><ul className="space-y-2.5">{g.complaints.map((c) => <ComplaintItem key={c.reference} c={c} />)}</ul></Section>
          <RecordActions kind="group" ref={String(g.id)} />
          <Submit kind="group" ref={String(g.id)} history={g.submissions} onSent={reload} />
        </div>
        <div className="space-y-5">
          <OwnTasks tasks={g.tasks} others={g.other_tasks} />
          {g.ideas.length > 0 && <Section title={s.complaints.linkedIdeas} icon={<Lightbulb className="h-5 w-5" />}>{g.ideas.map((v) => <Link key={v.reference} to={`${base}/ideas/${v.reference}`} className="block py-1 font-semibold text-brand-strong hover:underline">{v.title}</Link>)}</Section>}
          <p className="text-xs text-brand-muted">{s.recurring.statuses[g.review_status as GroupReview]}</p>
        </div>
      </div>
    </article>
  );
}

// ---------- ideas ----------

export function DeputyIdeasPage() {
  const { s, t } = useM();
  const base = useBase();
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const list = useApi<MayorIdeaList>(`${base}/ideas?${query(["q", "category", "ward", "status", "sort"])}`);
  const d = list.data ?? list.last;
  const x = s.deputy.ideas;
  return (
    <div data-testid="deputy-ideas">
      <PageTitle title={x.title} intro={x.intro} />
      <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4")}>
        <div className="sm:col-span-2 lg:col-span-4"><SearchBox label={x.search} value={get("q")} onChange={(q) => set({ q })} /></div>
        <Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={IDEA_CATEGORIES.map((c) => [c, t.ideas.categories[c]])} />
        <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
        <Select label={s.complaints.status} any={s.all} value={get("status")} onChange={(v) => set({ status: v })} options={IDEA_STATUSES.map((v) => [v, `${t.ideas.statuses[v]}${d ? ` (${d.counts[v]})` : ""}`])} />
        <Select testid="idea-sort" label={s.complaints.sort} value={get("sort") || "newest"} onChange={(v) => set({ sort: v === "newest" ? "" : v })} options={[["newest", x.sortNew], ["supported", x.sortSupport]]} />
      </div>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{s.ideas.empty}</Empty>}
      {d && <ul className={clsx("grid grid-cols-1 items-start gap-3 lg:grid-cols-2", list.loading && "opacity-60")} data-testid="deputy-idea-list">{d.items.map((i) => <IdeaItem key={i.reference} idea={i} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

function ProblemLine({ p, extra }: { p: Problem; extra?: string }) {
  const { s, t, ja, ward, category } = useM();
  const base = useBase();
  const status = p.kind === "complaint" ? t.myComplaints.statuses[p.status as ComplaintStatus] : p.kind === "group" ? s.recurring.statuses[p.status as GroupReview] : ja.verification[p.status as Verification];
  return (
    <li className="rounded-xl border border-brand-border bg-white p-3.5" data-problem={`${p.kind}:${p.ref}`}>
      <span className="flex flex-wrap gap-1.5"><Tag strong>{s.ideas.problemKinds[p.kind]}</Tag><Tag>{status}</Tag>{extra && <Tag>{extra}</Tag>}</span>
      <Link to={recordHref(p, base)} className="mt-1 block font-bold text-brand-text hover:text-brand-strong">{p.title}</Link>
      <span className="block text-xs text-brand-muted">{category(p.kind, p.category)} · {ward(p.ward)} · {p.location}</span>
    </li>
  );
}

export function DeputyIdeaPage() {
  const { s, t, f, ward, dateTime, category } = useM();
  const base = useBase();
  const { reference = "" } = useParams();
  const { data: i, error, loading, reload } = useApi<MayorIdeaDetail & DeputyExtras>(`${base}/ideas/${encodeURIComponent(reference)}`);
  const x = s.ideas;
  const d = s.deputy.ideas;
  const back = { to: `${base}/ideas`, label: d.title };
  if (loading) return <Loading />;
  if (error !== null || !i) return <><PageTitle title={d.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  return (
    <article data-testid="deputy-idea">
      <PageTitle back={back} title={i.title}><IdeaStatusBadge status={i.status} /></PageTitle>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={x.description} icon={<Lightbulb className="h-5 w-5" />}>
            <p className="whitespace-pre-line text-brand-text">{i.description}</p>
            <h3 className="mb-1 mt-4 font-bold">{x.benefit}</h3>
            <p className="whitespace-pre-line text-brand-text">{i.expected_benefit}</p>
            {i.attachments.length > 0 && <div className="mt-4"><Photos photos={i.attachments} alt={() => f(t.ideas.photoAlt, { title: i.title })} /></div>}
          </Section>
          <Section testid="deputy-idea-matches" title={d.suggestions} icon={<Link2 className="h-5 w-5" />}>
            {i.links.length > 0 && <><h3 className="mb-2 text-sm font-bold">{d.linked}</h3><ul className="mb-4 space-y-2">{i.links.map((l) => <ProblemLine key={l.id} p={l.problem} />)}</ul></>}
            {i.suggestions.length === 0 ? <p className="text-sm text-brand-muted">{d.noSuggestions}</p> : <ul className="space-y-2">{i.suggestions.map((m) => <ProblemLine key={`${m.problem.kind}-${m.problem.ref}`} p={m.problem} extra={f(x.score, { n: m.score })} />)}</ul>}
          </Section>
          <RecordActions kind="idea" ref={i.reference} />
          <Submit kind="idea" ref={i.reference} history={i.submissions} onSent={reload} />
        </div>
        <div className="space-y-5">
          <Section title={s.tasks.relatedKinds.idea}>
            <Facts rows={[[s.complaints.reference, <span key="r" className="font-mono">{i.reference}</span>], [s.complaints.category, category("idea", i.category)], [s.complaints.ward, ward(i.ward)], [s.complaints.location, i.location ?? s.notRecorded], [s.complaints.submitted, dateTime(i.created_at)], [x.supported, <span key="n" data-testid="idea-support">{f(x.supporters, { n: i.support_count })}</span>], [x.author, x.authorHidden]]} />
          </Section>
          <OwnTasks tasks={i.tasks} others={i.other_tasks} />
          <Section title={x.history} icon={<History className="h-5 w-5" />}>
            <Timeline items={i.history.map((h, k) => ({ key: k, title: h.action === "status" ? t.ideas.statuses[h.to_status] : x.historyActions[h.action], meta: `${dateTime(h.changed_at)} · ${x.historyBy[h.changed_by]}`, note: h.remarks }))} />
          </Section>
        </div>
      </div>
    </article>
  );
}

// ---------- Jan Awaaz ----------

export function DeputyCivicPage() {
  const { s, ja, n } = useM();
  const base = useBase();
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const vimp = useApi<CivicRow[]>(`${base}/jan-awaaz/priority`);
  const list = useApi<CivicList>(`${base}/jan-awaaz/issues?${query(["q", "category", "ward", "state", "sort"])}`);
  const d = list.data ?? list.last;
  const state = get("state");
  const x = s.deputy.civic;
  return (
    <div data-testid="deputy-civic">
      <PageTitle title={x.title} intro={x.intro} />
      <section aria-label={x.vimp} className="mb-6 space-y-3" data-testid="deputy-vimp">
        <h2 className="flex items-center gap-2 text-lg font-bold text-alert"><Siren className="h-5 w-5" aria-hidden="true" />{x.vimp}</h2>
        {vimp.error !== null && <ErrorBox error={vimp.error} onRetry={vimp.reload} />}
        {vimp.data && (vimp.data.length === 0 ? <p className="text-sm text-brand-muted">{x.vimpEmpty}</p> : vimp.data.slice(0, 5).map((i) => <VimpCard key={i.reference} issue={i} />))}
      </section>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" data-testid="civic-counts">
        {(["vimp", "total", ...CIVIC_STATES] as const).map((k) => {
          const on = k === "total" ? !state : state === k;
          const red = k === "vimp" && (d?.counts.vimp ?? 0) > 0;
          return (
            <li key={k}>
              <button type="button" aria-pressed={on} data-testid={`civic-count-${k}`} data-value={d?.counts[k]} onClick={() => set({ state: k === "total" ? "" : k })}
                className={clsx("h-full w-full rounded-xl border px-2 py-2.5 text-center transition-colors", red ? (on ? "border-alert bg-alert text-white" : "border-alert bg-alert-light text-alert") : on ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white hover:border-brand-primary")}>
                <span className="block text-xl font-bold">{d ? n(d.counts[k]) : "–"}</span>
                <span className={clsx("block text-xs leading-tight", !on && !red && "text-brand-muted")}>{s.civic.states[k]}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className={clsx(CARD, "my-4 grid gap-3 sm:grid-cols-3")}>
        <div className="sm:col-span-3"><SearchBox label={x.search} value={get("q")} onChange={(q) => set({ q })} /></div>
        <Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={JA_CATEGORIES.map((c) => [c, ja.categories[c]])} />
        <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={[["citywide", s.citywide], ...wards]} />
        <Select label={s.complaints.sort} value={get("sort") || "priority"} onChange={(v) => set({ sort: v === "priority" ? "" : v })} options={(["priority", "newest", "supported", "nearest", "reached"] as const).map((v) => [v, s.civic.sorts[v]])} />
      </div>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{state === "vimp" ? s.vimp.none : s.civic.empty}</Empty>}
      {d && <ul className={clsx("space-y-2.5", list.loading && "opacity-60")} data-testid="deputy-civic-list">{d.items.map((i) => <CivicItem key={i.reference} issue={i} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

export function DeputyCivicDetailPage() {
  const { s, ja, lang, f, ward, date, dateTime, category } = useM();
  const base = useBase();
  const { reference = "" } = useParams();
  const { data: i, error, loading, reload } = useApi<CivicDetail & DeputyExtras>(`${base}/jan-awaaz/issues/${encodeURIComponent(reference)}`);
  const x = s.deputy.civic;
  const back = { to: `${base}/jan-awaaz`, label: x.title };
  if (loading) return <Loading />;
  if (error !== null || !i) return <><PageTitle title={x.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const esc = i.escalation;
  return (
    <article data-testid="deputy-issue" data-vimp={i.vimp} data-stage={i.stage}>
      <PageTitle back={back} title={i.title}><StageBadge stage={i.stage} /></PageTitle>
      <Hierarchy />
      <div className={clsx("mb-5 rounded-2xl border-2 p-4 sm:p-5", i.vimp ? "border-alert bg-alert-light" : "border-brand-border bg-white")} data-testid={i.vimp ? "issue-vimp" : "issue-support"}>
        {i.vimp && <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold text-alert"><Siren className="h-4 w-4" aria-hidden="true" />{s.vimp.label} · {s.vimp.tag}</p>}
        <p className={clsx("text-2xl font-bold", i.vimp ? "text-alert" : "text-brand-text")}>{f(s.vimp.supporters, { n: i.support_count })}</p>
        <p className="mb-3 text-sm font-semibold text-brand-text">{x.threshold}: {i.threshold_reached_at ? f(x.reached, { date: date(i.threshold_reached_at) }) : f(x.notReached, { n: i.support_count, t: i.threshold_required })}</p>
        <SupportProgress count={i.support_count} threshold={i.threshold_required} size="lg" />
        {i.vimp && <p className="mt-3 text-sm text-brand-text">{s.vimp.stays}</p>}
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={s.complaints.description}>
            <p className="whitespace-pre-line">{i.description}</p>
            <h3 className="mb-1 mt-4 font-bold">{x.impact}</h3><p className="whitespace-pre-line">{i.community_impact}</p>
            <h3 className="mb-1 mt-4 font-bold">{x.requested}</h3><p className="whitespace-pre-line" data-testid="requested-action">{i.requested_action}</p>
            {i.attachments.length > 0 && <div className="mt-4"><Photos photos={i.attachments} alt={() => f(ja.photoAlt, { title: i.title })} /></div>}
          </Section>
          <OwnTasks tasks={i.tasks} others={i.other_tasks} />
          <RecordActions kind="issue" ref={i.reference} />
          <Submit kind="issue" ref={i.reference} history={i.submissions} onSent={reload} />
        </div>
        <div className="space-y-5">
          <Section title={x.verification} icon={<Landmark className="h-5 w-5" />}>
            <Facts rows={[
              [x.verification, ja.verification[i.verification_status]],
              [x.status, esc ? ja.dispatch[esc.dispatch_status] : s.civic.notEscalated],
              [s.complaints.category, category("issue", i.category)],
              [s.complaints.ward, ward(i.ward)],
              [s.complaints.location, i.location],
              [s.complaints.submitted, date(i.created_at)],
            ]} />
            {i.ward !== null && <Link to={`${base}/complaints?ward=${i.ward}`} className="mt-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"><MapPin className="h-4 w-4" aria-hidden="true" />{s.deputy.complaints.title}: {ward(i.ward)}</Link>}
            {i.ideas.length > 0 && <p className="mt-2 text-sm">{s.complaints.linkedIdeas}: {i.ideas.map((v) => <Link key={v.reference} to={`${base}/ideas/${v.reference}`} className="mr-2 font-semibold text-brand-strong hover:underline">{v.title}</Link>)}</p>}
          </Section>
          <Section title={s.civic.progress} icon={<History className="h-5 w-5" />}><Timeline items={i.history.map((h, k) => ({ key: k, title: eventText(h, ja, lang), meta: `${dateTime(h.created_at)} · ${ja.detail.by[h.actor_role]}`, note: h.reason }))} /></Section>
        </div>
      </div>
    </article>
  );
}
