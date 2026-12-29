import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { ClipboardCheck, ClipboardList, Eye, EyeOff, FileQuestion, Flag, History, Lightbulb, Repeat, ShieldCheck, SlidersHorizontal, TrendingUp } from "lucide-react";
import { apiRecipientDesignation, apiRecipientName, localRecipient, StatusBadge } from "~/features/complaints/shared";
import { getLeader } from "~/data/representatives";
import { api, COMPLAINT_CATEGORIES, COMPLAINT_STATUSES, type ComplaintStatus } from "~/lib/api";
import { PRIORITIES, useApi, type DirectoryEntry, type MayorComplaintDetail, type MayorComplaintList, type Priority, type ReviewStatus } from "./api";
import {
  ActionLink, Avatar, CARD, ComplaintItem, Empty, ErrorBox, Facts, Field, Files, Loading, OverduePill, PageTitle, Pager, Photos, PriorityPill, SearchBox, Section, Select, SubTabs, Tag,
  taskHref, TaskListBox, Timeline, useAction, useFilters, useM, useRecipientText, useWardOptions, type Filters,
} from "./shared";

export function ComplaintTabs({ active }: { active: "all" | "recurring" | "accountability" | "prabhags" }) {
  const { s } = useM();
  const c = s.complaints.tabs;
  return (
    <SubTabs
      label={s.complaints.title}
      items={[
        { id: "all", to: "/mayor/complaints", label: c.all, active: active === "all" },
        { id: "recurring", to: "/mayor/complaints/recurring", label: c.recurring, active: active === "recurring" },
        { id: "accountability", to: "/mayor/complaints/accountability", label: c.accountability, active: active === "accountability" },
        { id: "prabhags", to: "/mayor/complaints/prabhags", label: c.prabhags, active: active === "prabhags" },
      ]}
    />
  );
}

const REVIEWS: ReviewStatus[] = ["not_reviewed", "under_review", "clarification_requested", "reviewed"];
const FILTER_KEYS = ["q", "category", "ward", "location", "responsible", "department", "status", "view", "submitted_from", "submitted_to", "resolved_from", "resolved_to", "priority", "review", "min_days", "sort"] as const;
const PANEL_KEYS = ["location", "responsible", "department", "submitted_from", "submitted_to", "resolved_from", "resolved_to", "priority", "review", "min_days"] as const;

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <Field label={label}>{(id) => <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} className="form-input py-2.5!" />}</Field>;
}

/** Text filter that is applied when the field is left or Enter is pressed. */
function LazyText({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (v: string) => void; type?: "text" | "number" }) {
  return (
    <Field label={label}>
      {(id) => (
        <input key={value} id={id} type={type} min={type === "number" ? 1 : undefined} max={type === "number" ? 3650 : undefined} maxLength={80} defaultValue={value} onBlur={(e) => e.target.value !== value && onChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onChange(e.currentTarget.value)} className="form-input py-2.5!" />
      )}
    </Field>
  );
}

function ComplaintFilters({ filters, defaultSort = "newest" }: { filters: Filters; defaultSort?: "newest" | "oldest" }) {
  const { s, t, lang, dept } = useM();
  const { get, set } = filters;
  const c = s.complaints;
  const wards = useWardOptions();
  const text = useRecipientText();
  const used = PANEL_KEYS.filter((k) => get(k)).length;
  const [open, setOpen] = useState(used > 0);
  const { data: people } = useApi<DirectoryEntry[]>(open ? "/mayor/recipients" : null);
  const mayor = getLeader("mayor");
  const responsible: [string, string][] = [
    ["general", c.general],
    ...(mayor ? [["mayor", lang === "mr" ? mayor.nameMr : mayor.nameEn] as [string, string]] : []),
    ...(people ?? []).filter((p) => p.type !== "department").map((p): [string, string] => [p.code, `${dept(p)} · ${text.detail(p)}`]),
  ];
  const departments = (people ?? []).filter((p) => p.type === "department").map((p): [string, string] => [p.code, dept(p)]);
  return (
    <div className={clsx(CARD, "mb-4")} data-testid="complaint-filters">
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="lg:self-end"><SearchBox label={c.search} value={get("q")} onChange={(q) => set({ q })} /></div>
        <Select testid="filter-category" label={c.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={COMPLAINT_CATEGORIES.map((x) => [x, t.complaint.categories[x]])} />
        <Select testid="filter-ward" label={c.ward} any={s.citywide} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
        <Select testid="filter-sort" label={c.sort} value={get("sort") || defaultSort} onChange={(v) => set({ sort: v === defaultSort ? "" : v })} options={(["newest", "oldest", "priority"] as const).map((x) => [x, c.sorts[x]])} />
      </div>
      <button type="button" data-testid="more-filters" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-strong hover:underline">
        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />{s.filters}{used > 0 && ` (${used})`}
      </button>
      {[...filters.params.keys()].some((k) => k !== "page") && (
        <button type="button" data-testid="clear-filters" onClick={() => set(Object.fromEntries([...filters.params.keys()].map((k) => [k, ""])))} className="ml-4 min-h-11 text-sm font-semibold text-brand-strong hover:underline">{s.clear}</button>
      )}
      {open && (
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <LazyText label={c.location} value={get("location")} onChange={(v) => set({ location: v })} />
          <Select testid="filter-responsible" label={c.responsible} any={s.any} value={get("responsible")} onChange={(v) => set({ responsible: v })} options={responsible} />
          <Select testid="filter-department" label={c.department} any={s.any} value={get("department")} onChange={(v) => set({ department: v })} options={departments} />
          <Select testid="filter-priority" label={c.priority} any={s.any} value={get("priority")} onChange={(v) => set({ priority: v })} options={PRIORITIES.map((p) => [p, s.priorities[p]])} />
          <DateField label={c.submittedFrom} value={get("submitted_from")} onChange={(v) => set({ submitted_from: v })} />
          <DateField label={c.submittedTo} value={get("submitted_to")} onChange={(v) => set({ submitted_to: v })} />
          <DateField label={c.resolvedFrom} value={get("resolved_from")} onChange={(v) => set({ resolved_from: v })} />
          <DateField label={c.resolvedTo} value={get("resolved_to")} onChange={(v) => set({ resolved_to: v })} />
          <LazyText label={c.minDays} type="number" value={get("min_days")} onChange={(v) => set({ min_days: v })} />
          <Select testid="filter-review" label={c.review} any={s.any} value={get("review")} onChange={(v) => set({ review: v })} options={REVIEWS.map((r) => [r, s.resolution.statuses[r]])} />
        </div>
      )}
    </div>
  );
}

function Results({ list, filters, actions }: { list: ReturnType<typeof useApi<MayorComplaintList>>; filters: Filters; actions?: (c: MayorComplaintList["items"][number]) => ReactNode }) {
  const { s } = useM();
  const d = list.data ?? list.last;
  return (
    <>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{s.complaints.empty}</Empty>}
      {d && d.items.length > 0 && (
        <ul className={clsx("space-y-2.5 transition-opacity", list.loading && "opacity-60")} aria-busy={list.loading} data-testid="complaint-list">
          {d.items.map((c) => <ComplaintItem key={c.reference} c={c} actions={actions?.(c)} />)}
        </ul>
      )}
      {d && <Pager total={d.total} filters={filters} />}
    </>
  );
}

export function ComplaintsPage() {
  const { s, n } = useM();
  const filters = useFilters();
  const { get, set, query } = filters;
  const list = useApi<MayorComplaintList>(`/mayor/complaints?${query(FILTER_KEYS)}`);
  const counts = (list.data ?? list.last)?.counts;
  const status = get("status");
  const view = get("view");
  const tiles: ["all" | ComplaintStatus | "overdue", boolean][] = [["all", !status && !view], ...COMPLAINT_STATUSES.map((x): [ComplaintStatus, boolean] => [x, status === x]), ["overdue", view === "overdue"]];
  return (
    <div data-testid="complaints-page">
      <PageTitle title={s.complaints.title} intro={s.complaints.intro} />
      <ComplaintTabs active="all" />
      <ul className="mb-4 grid grid-cols-4 gap-2 lg:grid-cols-7" data-testid="complaint-counts">
        {tiles.map(([key, on]) => (
          <li key={key}>
            <button
              type="button"
              aria-pressed={on}
              data-testid={`count-${key}`}
              data-value={counts?.[key]}
              onClick={() => set(key === "all" ? { status: "", view: "" } : key === "overdue" ? { status: "", view: "overdue" } : { status: key, view: "" })}
              className={clsx("h-full w-full rounded-xl border px-1 py-2.5 text-center transition-colors", on ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white hover:border-brand-primary")}
            >
              <span className={clsx("block text-xl font-bold", !on && key === "overdue" && (counts?.overdue ?? 0) > 0 && "text-alert")}>{counts ? n(counts[key]) : "–"}</span>
              <span className={clsx("block text-xs leading-tight", !on && "text-brand-muted")}>{s.complaints.counts[key]}</span>
            </button>
          </li>
        ))}
      </ul>
      <ComplaintFilters filters={filters} />
      <Results list={list} filters={filters} />
    </div>
  );
}

const ACCOUNT_VIEWS = ["unresolved", "overdue", "resolved", "rejected", "reopened"] as const;

export function AccountabilityPage() {
  const { s } = useM();
  const filters = useFilters();
  const { get, query } = filters;
  const view = (ACCOUNT_VIEWS as readonly string[]).includes(get("view")) ? (get("view") as (typeof ACCOUNT_VIEWS)[number]) : "unresolved";
  const keys = FILTER_KEYS.filter((k) => k !== "view" && k !== "status");
  // Oldest first: the longest wait is what needs an explanation.
  const list = useApi<MayorComplaintList>(view === "reopened" ? null : `/mayor/complaints?${query(keys, { view, ...(get("sort") ? {} : { sort: "oldest" }) })}`);
  const counts = (list.data ?? list.last)?.counts;
  const count = { unresolved: counts && counts.submitted + counts.under_review + counts.in_progress, overdue: counts?.overdue, resolved: counts?.resolved, rejected: counts?.rejected, reopened: undefined };
  return (
    <div data-testid="accountability-page">
      <PageTitle title={s.complaints.title} intro={s.accountability.intro} />
      <ComplaintTabs active="accountability" />
      <SubTabs label={s.complaints.tabs.accountability} items={ACCOUNT_VIEWS.map((v) => ({ id: `view-${v}`, to: `?view=${v}`, label: s.accountability.views[v], active: view === v, count: count[v] }))} />
      {view === "reopened" ? (
        <Empty>{s.accountability.reopened}</Empty>
      ) : (
        <>
          <ComplaintFilters filters={filters} defaultSort="oldest" />
          <Results
            list={list}
            filters={filters}
            actions={(c) => (
              <>
                <ActionLink testid="ask-reason" to={taskHref("explanation_request", "complaint", c.reference)} icon={<FileQuestion className="h-4 w-4 text-brand-primary" aria-hidden="true" />}>{s.complaints.askReason}</ActionLink>
                {(c.status === "resolved" || c.status === "rejected") && <Tag strong={c.review_status !== "not_reviewed"}>{s.complaints.review}: {s.resolution.statuses[c.review_status]}</Tag>}
              </>
            )}
          />
        </>
      )}
    </div>
  );
}

export function PrabhagsPage() {
  const { s, n, ward } = useM();
  const { data, error, loading, reload } = useApi<{ ward: number; total: number; open: number; overdue: number }[]>("/mayor/complaints/by-prabhag");
  const max = Math.max(1, ...(data ?? []).map((w) => w.total));
  return (
    <div data-testid="prabhags-page">
      <PageTitle title={s.complaints.title} intro={s.complaints.intro} />
      <ComplaintTabs active="prabhags" />
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {data?.length === 0 && <Empty>{s.complaints.empty}</Empty>}
      {data && data.length > 0 && (
        <div className={clsx(CARD, "overflow-x-auto")}>
          <table className="w-full min-w-80 text-sm">
            <thead>
              <tr className="border-b border-brand-border text-left text-brand-muted">
                <th scope="col" className="py-2 pr-3 font-semibold">{s.complaints.ward}</th>
                <th scope="col" className="w-1/2 py-2 pr-3 font-semibold">{s.home.totalComplaints}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{s.accountability.views.unresolved}</th>
                <th scope="col" className="py-2 text-right font-semibold">{s.complaints.overdue}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((w) => (
                <tr key={w.ward} className="border-b border-brand-border/60">
                  <th scope="row" className="py-1 pr-3 text-left"><Link to={`/mayor/complaints?ward=${w.ward}`} className="inline-flex min-h-11 items-center font-semibold text-brand-strong hover:underline">{ward(w.ward)}</Link></th>
                  <td className="py-1 pr-3">
                    <span className="flex items-center gap-2"><span aria-hidden="true" className="h-3 rounded-r bg-brand-primary" style={{ width: `${(w.total / max) * 80}%` }} /><span className="font-semibold">{n(w.total)}</span></span>
                  </td>
                  <td className="py-1 pr-3 text-right">{n(w.open)}</td>
                  <td className={clsx("py-1 text-right", w.overdue > 0 && "font-bold text-alert")}>{n(w.overdue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ResolutionReview({ c, onSaved }: { c: MayorComplaintDetail; onSaved: (c: MayorComplaintDetail) => void }) {
  const { s, f, dateTime } = useM();
  const r = s.resolution;
  const [note, setNote] = useState(c.review.note ?? "");
  const action = useAction();
  const save = (review_status: ReviewStatus) => action.run(async () => onSaved(await api<MayorComplaintDetail>(`/mayor/complaints/${c.reference}/review`, { method: "POST", json: { review_status, note } })), s.saved);
  const ready = note.trim().length >= 5;
  return (
    <Section testid="resolution-review" title={r.title} icon={<ShieldCheck className="h-5 w-5" />}>
      {c.resolution && (
        <>
          <p className="mb-3 font-semibold text-brand-text">{f(r.resolvedOn, { date: dateTime(c.resolution.resolved_at) })}</p>
          <Facts rows={[
            [r.recordedBy, s.complaints.by[c.resolution.recorded_by]],
            [r.remarks, c.resolution.remarks ?? s.notRecorded],
            [r.status, r.statuses[c.review.status]],
          ]} />
          <h3 className="mt-4 text-sm font-bold text-brand-text">{r.evidence}</h3>
          {c.resolution.has_evidence ? <Files files={c.resolution.evidence} /> : <p className="mt-1 text-sm text-brand-muted" data-testid="no-evidence">{r.noEvidence}</p>}
        </>
      )}
      {!c.resolution && <p className="text-sm font-semibold text-brand-text">{r.status}: {r.statuses[c.review.status]}</p>}
      <div className="mt-4">
        <Field label={r.note} hint={r.keeps}>{(id) => <textarea id={id} data-testid="review-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="form-input" />}</Field>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" data-testid="review-start" disabled={action.busy || !ready} onClick={() => void save("under_review")} className="btn-outline min-h-11 disabled:opacity-50">{r.start}</button>
          <button type="button" data-testid="review-clarify" disabled={action.busy || !ready} onClick={() => void save("clarification_requested")} className="btn-outline min-h-11 disabled:opacity-50">{r.clarify}</button>
          <button type="button" data-testid="review-done" disabled={action.busy || !ready} onClick={() => void save("reviewed")} className="btn-primary min-h-11 disabled:opacity-50">{r.done}</button>
        </div>
        {action.note}
      </div>
    </Section>
  );
}

export function MayorComplaintPage() {
  const { s, t, lang, f, ward, date, dateTime, category, dept } = useM();
  const { reference = "" } = useParams();
  const { data: c, error, loading, reload, setData } = useApi<MayorComplaintDetail>(`/mayor/complaints/${encodeURIComponent(reference)}`);
  const mark = useAction();
  const x = s.complaints;
  const back = { to: "/mayor/complaints", label: x.title };
  if (loading) return <Loading />;
  if (error !== null || !c) return <><PageTitle title={x.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const save = (priority: Priority, monitoring: boolean) => mark.run(async () => setData(await api<MayorComplaintDetail>(`/mayor/complaints/${c.reference}/priority`, { method: "POST", json: { priority, monitoring } })), s.saved);
  const href = (type: string) => taskHref(type, "complaint", c.reference);
  const i = "h-4 w-4 text-brand-primary";
  const person = localRecipient(c.recipient);
  const actionText = (a: MayorComplaintDetail["actions"][number]) => {
    if (a.action === "priority_set") return f(x.actionNames.priority_set, { to: s.priorities[a.after?.priority as Priority] ?? "" }) + (a.after?.monitoring ? ` · ${x.monitored}` : "");
    if (a.action === "resolution_review") return `${x.actionNames.resolution_review}: ${s.resolution.statuses[a.after?.review_status as ReviewStatus] ?? ""}`;
    return f(x.actionNames.request, { task: String(a.after?.task ?? "") });
  };
  return (
    <article data-testid="mayor-complaint" data-status={c.status} data-priority={c.priority}>
      <PageTitle back={back} title={c.title}>
        <span className="flex flex-wrap items-center gap-1.5">
          <PriorityPill priority={c.priority} />{c.overdue && <OverduePill />}<StatusBadge status={c.status} />
          {c.monitoring && <Tag strong><Eye className="h-3.5 w-3.5" aria-hidden="true" />{x.monitored}</Tag>}
        </span>
      </PageTitle>

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section testid="complaint-actions" title={x.actions} icon={<ClipboardList className="h-5 w-5" />}>
            <div className="flex flex-wrap gap-2">
              <ActionLink testid="act-explain" to={href("explanation_request")} icon={<FileQuestion className={i} aria-hidden="true" />}>{x.explain}</ActionLink>
              <ActionLink testid="act-progress" to={href("progress_report_request")} icon={<TrendingUp className={i} aria-hidden="true" />}>{x.progress}</ActionLink>
              <ActionLink testid="act-task" to={href("platform_task")} icon={<ClipboardList className={i} aria-hidden="true" />}>{x.task}</ActionLink>
              <ActionLink testid="act-inspect" to={href("inspection_request")} icon={<ClipboardCheck className={i} aria-hidden="true" />}>{x.inspect}</ActionLink>
              <ActionLink testid="act-survey" to={href("ward_survey_request")} icon={<ClipboardList className={i} aria-hidden="true" />}>{x.survey}</ActionLink>
              <button type="button" data-testid="act-monitor" disabled={mark.busy} aria-pressed={c.monitoring} onClick={() => void save(c.priority, !c.monitoring)} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-brand-primary bg-white px-3.5 py-2 text-sm font-semibold text-brand-strong hover:bg-brand-light disabled:opacity-60">
                {c.monitoring ? <EyeOff className={i} aria-hidden="true" /> : <Eye className={i} aria-hidden="true" />}{c.monitoring ? x.unmonitor : x.monitor}
              </button>
              <ActionLink testid="act-related" to={c.group ? `/mayor/complaints/recurring/${c.group.id}` : `/mayor/complaints?category=${c.category}&ward=${c.ward}`} icon={<Repeat className={i} aria-hidden="true" />}>{x.related}</ActionLink>
              <ActionLink testid="act-ideas" to={`/mayor/ideas/matches?kind=complaint&ref=${c.reference}`} icon={<Lightbulb className={i} aria-hidden="true" />}>{x.findIdeas}</ActionLink>
            </div>
            {mark.note}
          </Section>

          <Section title={x.description}>
            <p className="whitespace-pre-line text-brand-text" data-testid="mayor-complaint-description">{c.description}</p>
            {c.attachments.length > 0 && <><h3 className="mb-2 mt-4 text-sm font-bold text-brand-text">{x.photos}</h3><Photos photos={c.attachments} alt={(n) => f(x.photo, { n })} /></>}
          </Section>
          {(c.status === "resolved" || c.status === "rejected") && <ResolutionReview key={c.review.updated_at ?? "new"} c={c} onSaved={setData} />}
          <Section testid="complaint-requests" title={x.requests}><TaskListBox tasks={c.tasks} empty={x.noRequests} /></Section>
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
              [x.department, c.department ? dept(c.department) : s.notRecorded],
            ]} />
            {c.department && !c.department.is_verified && <p className="mt-2 text-xs text-brand-muted">{x.departmentNote}</p>}
            {c.group && <p className="mt-3 text-sm"><Link to={`/mayor/complaints/recurring/${c.group.id}`} className="font-semibold text-brand-strong hover:underline">{f(x.group, { place: c.group.location })}</Link></p>}
            {c.ideas.length > 0 && <p className="mt-3 text-sm text-brand-text">{x.linkedIdeas}: {c.ideas.map((v) => <Link key={v.reference} to={`/mayor/ideas/${v.reference}`} className="mr-2 font-semibold text-brand-strong hover:underline">{v.title}</Link>)}</p>}
          </Section>
          <Section title={x.setPriority} icon={<Flag className="h-5 w-5" />}>
            <Select testid="set-priority" label={x.priority} value={c.priority} onChange={(v) => void save(v as Priority, c.monitoring)} options={PRIORITIES.map((p) => [p, s.priorities[p]])} />
            <p className="mt-2 text-xs text-brand-muted">{x.priorityNote}</p>
          </Section>
          <Section title={x.history} icon={<History className="h-5 w-5" />}>
            <Timeline items={c.history.map((h, k) => ({ key: k, title: t.myComplaints.statuses[h.to_status], meta: `${dateTime(h.changed_at)} · ${x.by[h.changed_by]}`, note: h.remarks }))} />
          </Section>
          <Section testid="mayor-actions" title={x.mayorActions}>
            {c.actions.length === 0 ? <p className="text-sm text-brand-muted">{x.noActions}</p> : <Timeline items={c.actions.map((a, k) => ({ key: k, title: actionText(a), meta: date(a.created_at) }))} />}
          </Section>
        </div>
      </div>
    </article>
  );
}
