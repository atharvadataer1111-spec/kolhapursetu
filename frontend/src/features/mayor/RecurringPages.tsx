import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { ClipboardList, FileQuestion, Lightbulb, MapPin, TrendingDown, TrendingUp, Minus, ClipboardCheck } from "lucide-react";
import { api, COMPLAINT_CATEGORIES } from "~/lib/api";
import { PRIORITIES, useApi, type GroupDetail, type Pattern, type Priority, type ProblemGroup, type Tally } from "./api";
import { ComplaintTabs } from "./ComplaintPages";
import { ActionLink, CARD, ComplaintItem, Empty, ErrorBox, Loading, PageTitle, PriorityPill, Section, Select, Tag, taskHref, TaskListBox, useAction, useBase, useFilters, useM, useWardOptions } from "./shared";

function TallyRow({ x }: { x: Tally }) {
  const { s, f, n, date } = useM();
  const r = s.recurring;
  const Icon = x.trend.direction === "rising" ? TrendingUp : x.trend.direction === "falling" ? TrendingDown : Minus;
  return (
    <>
      <span className="mt-3 grid grid-cols-4 gap-1.5 text-center">
        {([[r.total, x.total], [r.pending, x.pending], [r.inProgress, x.in_progress], [r.resolved, x.resolved]] as const).map(([label, v], i) => (
          <span key={label} className={clsx("rounded-lg px-1 py-1.5", i === 0 ? "bg-brand-strong text-white" : "bg-brand-light text-brand-text")}>
            <span className="block text-lg font-bold leading-tight">{n(v)}</span>
            <span className="block text-[11px] leading-tight">{label}</span>
          </span>
        ))}
      </span>
      <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-brand-muted">
        {x.first_at && x.last_at && <span>{f(r.from, { from: date(x.first_at), to: date(x.last_at) })}</span>}
        <span className={clsx("inline-flex items-center gap-1 font-semibold", x.trend.direction === "rising" ? "text-alert" : "text-brand-text")} title={f(r.trendNote, { a: x.trend.last_30_days, b: x.trend.previous_30_days })}>
          <Icon className="h-4 w-4" aria-hidden="true" />
          {r.trend[x.trend.direction]}
        </span>
        <span>{f(r.trendNote, { a: x.trend.last_30_days, b: x.trend.previous_30_days })}</span>
      </span>
    </>
  );
}

export function GroupItem({ g }: { g: ProblemGroup }) {
  const { s, ward, category } = useM();
  const base = useBase();
  return (
    <li data-testid={`group-${g.id}`}>
      <Link to={`${base}/complaints/recurring/${g.id}`} className="group block rounded-xl border border-brand-border bg-white p-3.5 transition-colors hover:border-brand-primary sm:p-4">
        <span className="flex flex-wrap items-center gap-1.5">
          <PriorityPill priority={g.priority} />
          <Tag strong={g.review_status === "confirmed"}>{s.recurring.statuses[g.review_status]}</Tag>
        </span>
        <span className="mt-1.5 block font-bold leading-snug text-brand-text group-hover:text-brand-strong">{category("group", g.category)}</span>
        <span className="flex items-center gap-1 text-sm text-brand-muted"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />{ward(g.ward)} · {g.location}</span>
        <TallyRow x={g} />
      </Link>
    </li>
  );
}

const BYS = ["location", "prabhag", "category", "month"] as const;

export function RecurringPage() {
  const { s, t, f, lang, ward, category } = useM();
  const filters = useFilters();
  const { get, set } = filters;
  const wards = useWardOptions();
  const by = (BYS as readonly string[]).includes(get("by")) ? (get("by") as (typeof BYS)[number]) : "location";
  const q = new URLSearchParams({ by });
  for (const k of ["category", "ward", "days"]) if (get(k)) q.set(k, get(k));
  if (get("dismissed")) q.set("dismissed", "true");
  const { data, last, error, loading, reload } = useApi<{ by: string; min_complaints: number; items: (ProblemGroup | Pattern)[] }>(`/mayor/complaints/recurring?${q}`);
  const shown = data ?? (last?.by === by ? last : null);
  const month = (m: string) => new Intl.DateTimeFormat(lang === "mr" ? "mr-IN" : "en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  return (
    <div data-testid="recurring-page">
      <PageTitle title={s.complaints.title} intro={s.complaints.intro} />
      <ComplaintTabs active="recurring" />
      <p className="mb-4 max-w-4xl text-sm text-brand-muted">{s.recurring.intro}</p>
      <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4")}>
        <Select testid="recurring-by" label={s.recurring.by} value={by} onChange={(v) => set({ by: v })} options={BYS.map((b) => [b, s.recurring.bys[b]])} />
        <Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={COMPLAINT_CATEGORIES.map((c) => [c, t.complaint.categories[c]])} />
        <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
        <Select label={s.recurring.period} any={s.recurring.periods[""]} value={get("days")} onChange={(v) => set({ days: v })} options={(["30", "90", "180"] as const).map((d) => [d, s.recurring.periods[d]])} />
        {by === "location" && (
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-text">
            <input type="checkbox" className="h-5 w-5 accent-brand-strong" checked={Boolean(get("dismissed"))} onChange={(e) => set({ dismissed: e.target.checked ? "1" : "" })} />
            {s.recurring.showDismissed}
          </label>
        )}
      </div>
      {by !== "location" && <p className="mb-3 text-sm font-medium text-brand-text">{s.recurring.volumeNote}</p>}
      {loading && !shown && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {shown?.items.length === 0 && <Empty>{f(s.recurring.none, { n: shown.min_complaints })}</Empty>}
      {shown && shown.items.length > 0 && (
        <ul className="grid items-start gap-3 lg:grid-cols-2">
          {shown.items.map((x) =>
            "id" in x ? (
              <GroupItem key={x.id} g={x} />
            ) : (
              <li key={`${x.category}-${x.ward}-${x.month}`} data-testid="pattern" className={CARD}>
                <Link className="font-bold text-brand-text hover:text-brand-strong" to={`/mayor/complaints?${new URLSearchParams({ category: x.category, ...(x.ward ? { ward: String(x.ward) } : {}) })}`}>
                  {category("complaint", x.category)}
                  {x.ward !== null && <> · {ward(x.ward)}</>}
                  {x.month && <> · {month(x.month)}</>}
                </Link>
                <TallyRow x={x} />
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

export function RecurringDetailPage() {
  const { s, ward, category } = useM();
  const { id = "" } = useParams();
  const path = `/mayor/complaints/recurring/${encodeURIComponent(id)}`;
  const { data: g, error, loading, reload, setData } = useApi<GroupDetail>(path);
  const { busy, run, note } = useAction();
  const change = (json: object) => run(async () => setData(await api<GroupDetail>(path, { method: "PATCH", json })), s.saved);
  const back = { to: "/mayor/complaints/recurring", label: s.complaints.tabs.recurring };
  if (loading) return <Loading />;
  if (error !== null || !g) return <><PageTitle title={s.complaints.tabs.recurring} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const ref = String(g.id);
  const i = "h-4 w-4 text-brand-primary";
  const button = (label: string, json: object, testid: string, primary = false): ReactNode => (
    <button type="button" disabled={busy} data-testid={testid} onClick={() => void change(json)} className={clsx("min-h-11 disabled:opacity-60", primary ? "btn-primary" : "btn-outline")}>{label}</button>
  );
  return (
    <div data-testid="group-detail" className="space-y-5">
      <PageTitle back={back} title={category("group", g.category)} intro={`${ward(g.ward)} · ${g.location}`} />
      <div className={CARD}>
        <div className="flex flex-wrap items-center gap-2"><PriorityPill priority={g.priority} always /><Tag strong={g.review_status === "confirmed"}>{s.recurring.statuses[g.review_status]}</Tag></div>
        <div className="max-w-xl"><TallyRow x={g} /></div>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          {g.review_status !== "confirmed" && button(s.recurring.confirm, { review_status: "confirmed" }, "group-confirm", true)}
          {g.review_status !== "dismissed" ? button(s.recurring.dismiss, { review_status: "dismissed" }, "group-dismiss") : button(s.recurring.restore, { review_status: "suggested" }, "group-restore")}
          <div className="w-44"><Select testid="group-priority" label={s.complaints.priority} value={g.priority} onChange={(v) => void change({ priority: v as Priority })} options={PRIORITIES.map((p) => [p, s.priorities[p]])} /></div>
        </div>
        {note}
      </div>
      <Section title={s.complaints.actions} icon={<ClipboardList className="h-5 w-5" />}>
        <div className="flex flex-wrap gap-2">
          <ActionLink to={taskHref("explanation_request", "group", ref)} icon={<FileQuestion className={i} aria-hidden="true" />}>{s.complaints.explain}</ActionLink>
          <ActionLink to={taskHref("inspection_request", "group", ref)} icon={<ClipboardCheck className={i} aria-hidden="true" />}>{s.complaints.inspect}</ActionLink>
          <ActionLink to={taskHref("ward_survey_request", "group", ref)} icon={<ClipboardList className={i} aria-hidden="true" />}>{s.complaints.survey}</ActionLink>
          <ActionLink to={taskHref("platform_task", "group", ref)} icon={<ClipboardList className={i} aria-hidden="true" />}>{s.complaints.task}</ActionLink>
          <ActionLink testid="group-ideas" to={`/mayor/ideas/matches?kind=group&ref=${ref}`} icon={<Lightbulb className={i} aria-hidden="true" />}>{s.complaints.findIdeas}</ActionLink>
        </div>
        {g.ideas.length > 0 && (
          <p className="mt-3 text-sm text-brand-text">{s.complaints.linkedIdeas}: {g.ideas.map((x) => <Link key={x.reference} to={`/mayor/ideas/${x.reference}`} className="mr-3 font-semibold text-brand-strong hover:underline">{x.title}</Link>)}</p>
        )}
      </Section>
      <Section title={s.recurring.complaints}>
        <ul className="space-y-2" data-testid="group-complaints">
          {g.complaints.map((c) => (
            <ComplaintItem key={c.reference} c={c} actions={<button type="button" disabled={busy} data-testid="group-exclude" onClick={() => void change({ exclude: [c.reference] })} className="min-h-10 rounded-md px-2 text-sm font-semibold text-brand-strong hover:underline">{s.recurring.exclude}</button>} />
          ))}
        </ul>
        {g.excluded.length > 0 && (
          <>
            <h3 className="mb-2 mt-5 font-bold text-brand-text">{s.recurring.excluded}</h3>
            <ul className="space-y-2" data-testid="group-excluded">
              {g.excluded.map((c) => (
                <ComplaintItem key={c.reference} c={c} actions={<button type="button" disabled={busy} data-testid="group-include" onClick={() => void change({ include: [c.reference] })} className="min-h-10 rounded-md px-2 text-sm font-semibold text-brand-strong hover:underline">{s.recurring.include}</button>} />
              ))}
            </ul>
          </>
        )}
      </Section>
      <Section title={s.tasks.title}><TaskListBox tasks={g.tasks} empty={s.complaints.noRequests} /></Section>
    </div>
  );
}
