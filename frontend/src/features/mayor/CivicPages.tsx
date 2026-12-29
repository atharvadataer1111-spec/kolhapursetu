import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { ClipboardCheck, ClipboardList, ExternalLink, FileQuestion, FileText, History, Landmark, Lightbulb, Send, Siren, TrendingUp, UserRound, Users } from "lucide-react";
import { JA_CATEGORIES } from "~/features/jan-awaaz/api";
import { eventText, RecipientsList } from "~/features/jan-awaaz/IssueDetailPage";
import { StageBadge, SupportProgress } from "~/features/jan-awaaz/shared";
import { CIVIC_STATES, useApi, type CivicDetail, type CivicList } from "./api";
import { ActionLink, CARD, CivicItem, Empty, ErrorBox, Facts, Loading, PageTitle, Pager, Photos, SearchBox, Section, Select, taskHref, TaskListBox, Timeline, useFilters, useM, useWardOptions, VimpTag } from "./shared";

const SORTS = ["priority", "newest", "supported", "nearest", "reached"] as const;

export function MayorCivicPage() {
  const { s, ja, n } = useM();
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const list = useApi<CivicList>(`/mayor/jan-awaaz/issues?${query(["q", "category", "ward", "state", "sort"])}`);
  const d = list.data ?? list.last;
  const state = get("state");
  return (
    <div data-testid="mayor-civic">
      <PageTitle title={s.civic.title} intro={s.civic.intro} />
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" data-testid="civic-counts">
        {(["vimp", "total", ...CIVIC_STATES] as const).map((k) => {
          const on = k === "total" ? !state : state === k;
          const red = k === "vimp" && (d?.counts.vimp ?? 0) > 0;
          return (
            <li key={k}>
              <button type="button" aria-pressed={on} data-testid={`civic-count-${k}`} data-value={d?.counts[k]} onClick={() => set({ state: k === "total" ? "" : k })}
                className={clsx("h-full w-full rounded-xl border px-2 py-2.5 text-center transition-colors", red ? (on ? "border-alert bg-alert text-white" : "border-alert bg-alert-light text-alert") : on ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white hover:border-brand-primary")}>
                <span className="flex items-center justify-center gap-1 text-xl font-bold">{k === "vimp" && <Siren className="h-4 w-4" aria-hidden="true" />}{d ? n(d.counts[k]) : "–"}</span>
                <span className={clsx("block text-xs leading-tight", !on && !red && "text-brand-muted")}>{s.civic.states[k]}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="my-3 text-xs text-brand-muted">{s.civic.statesNote}</p>
      <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-3")}>
        <div className="sm:col-span-3"><SearchBox label={s.civic.search} value={get("q")} onChange={(q) => set({ q })} /></div>
        <Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={JA_CATEGORIES.map((c) => [c, ja.categories[c]])} />
        <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={[["citywide", s.citywide], ...wards]} />
        <Select testid="civic-sort" label={s.complaints.sort} value={get("sort") || "priority"} onChange={(v) => set({ sort: v === "priority" ? "" : v })} options={SORTS.map((x) => [x, s.civic.sorts[x]])} />
      </div>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{state === "vimp" ? s.vimp.none : s.civic.empty}</Empty>}
      {d && <ul className={clsx("space-y-2.5", list.loading && "opacity-60")} data-testid="civic-list">{d.items.map((i) => <CivicItem key={i.reference} issue={i} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

export function MayorCivicDetailPage() {
  const { s, ja, lang, f, ward, date, dateTime, category } = useM();
  const { reference = "" } = useParams();
  const { data: i, error, loading, reload } = useApi<CivicDetail>(`/mayor/jan-awaaz/issues/${encodeURIComponent(reference)}`);
  const x = s.civic;
  const back = { to: "/mayor/jan-awaaz", label: x.title };
  if (loading) return <Loading />;
  if (error !== null || !i) return <><PageTitle title={x.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const esc = i.escalation;
  const to = (type: string, extra?: Record<string, string>) => taskHref(type, "issue", i.reference, extra);
  const ic = "h-4 w-4 text-brand-primary";
  const names = ja.detail;
  return (
    <article data-testid="mayor-issue" data-vimp={i.vimp} data-stage={i.stage}>
      <PageTitle back={back} title={i.title}><StageBadge stage={i.stage} /></PageTitle>
      <div className={clsx("mb-5 rounded-2xl border-2 p-4 sm:p-5", i.vimp ? "border-alert bg-alert-light" : "border-brand-border bg-white")} data-testid={i.vimp ? "issue-vimp" : "issue-support"}>
        {i.vimp && <p className="mb-2 flex flex-wrap items-center gap-2"><VimpTag /><span className="text-sm font-bold text-alert">{s.vimp.tag}</span></p>}
        <p className={clsx("text-2xl font-bold", i.vimp ? "text-alert" : "text-brand-text")}>{f(s.vimp.supporters, { n: i.support_count })}</p>
        <p className="mb-3 text-sm font-semibold text-brand-text">{f(s.vimp.threshold, { n: i.threshold_required })} · {f(x.percent, { n: i.support_percent })}</p>
        <SupportProgress count={i.support_count} threshold={i.threshold_required} size="lg" />
        {i.vimp && <p className="mt-3 text-sm text-brand-text">{s.vimp.stays}</p>}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section testid="issue-actions" title={s.complaints.actions} icon={<ClipboardList className="h-5 w-5" />}>
            <div className="flex flex-wrap gap-2">
              <ActionLink testid="issue-explain" to={to("explanation_request")} icon={<FileQuestion className={ic} aria-hidden="true" />}>{x.explain}</ActionLink>
              {i.ward !== null && <ActionLink testid="issue-sevak" to={to("progress_report_request", { to: "ward" })} icon={<UserRound className={ic} aria-hidden="true" />}>{x.sevak}</ActionLink>}
              <ActionLink testid="issue-commissioner" to={to("progress_report_request", { to: "commissioner" })} icon={<TrendingUp className={ic} aria-hidden="true" />}>{x.commissioner}</ActionLink>
              <ActionLink testid="issue-inspect" to={to("inspection_request")} icon={<ClipboardCheck className={ic} aria-hidden="true" />}>{x.inspect}</ActionLink>
              <ActionLink testid="issue-survey" to={to("ward_survey_request")} icon={<ClipboardList className={ic} aria-hidden="true" />}>{x.survey}</ActionLink>
              <ActionLink testid="issue-ideas" to={`/mayor/ideas/matches?kind=issue&ref=${i.reference}`} icon={<Lightbulb className={ic} aria-hidden="true" />}>{x.ideas}</ActionLink>
              {esc && i.is_published && <ActionLink testid="issue-representation" to={`/jan-awaaz/issues/${i.reference}/representation`} icon={<FileText className={ic} aria-hidden="true" />}>{x.representation}</ActionLink>}
            </div>
          </Section>
          <Section title={s.complaints.description}>
            <p className="whitespace-pre-line">{i.description}</p>
            <h3 className="mb-1 mt-4 font-bold">{x.impact}</h3><p className="whitespace-pre-line">{i.community_impact}</p>
            <h3 className="mb-1 mt-4 font-bold">{x.requested}</h3><p className="whitespace-pre-line">{i.requested_action}</p>
            {i.supporting_info && <p className="mt-4 whitespace-pre-line text-brand-muted">{i.supporting_info}</p>}
            {i.attachments.length > 0 && <div className="mt-4"><Photos photos={i.attachments} alt={() => f(ja.photoAlt, { title: i.title })} /></div>}
          </Section>
          <Section testid="issue-dispatch" title={x.dispatch} icon={<Send className="h-5 w-5" />}>
            {!esc || (esc.dispatch_records.length === 0 && esc.responses.length === 0) ? (
              <p className="text-sm text-brand-muted">{x.noDispatch}</p>
            ) : (
              <Timeline items={[
                ...esc.dispatch_records.map((r, k) => ({ key: `d${k}`, title: names.dispatchKinds[r.kind], meta: `${date(r.occurred_on)} · ${names.methods[r.method]} · ${r.reference}` })),
                ...esc.responses.map((r, k) => ({ key: `r${k}`, title: names.responseKinds[r.kind], meta: `${date(r.received_on)} · ${r.from_office} · ${r.official_reference}`, note: r.summary })),
              ]} />
            )}
          </Section>
          <Section title={x.requests}><TaskListBox tasks={i.tasks} empty={s.complaints.noRequests} /></Section>
        </div>
        <div className="space-y-5">
          <Section title={x.verification} icon={<Landmark className="h-5 w-5" />}>
            <Facts rows={[
              [x.verification, ja.verification[i.verification_status]],
              [x.escalation, esc ? ja.dispatch[esc.dispatch_status] : x.notEscalated],
              [s.complaints.category, category("issue", i.category)],
              [s.complaints.ward, ward(i.ward)],
              [s.complaints.location, i.location],
              [s.complaints.submitted, date(i.created_at)],
              [s.home.reached, i.threshold_reached_at ? dateTime(i.threshold_reached_at) : s.notRecorded],
            ]} />
            {i.is_published && <Link to={`/jan-awaaz/issues/${i.reference}`} className="mt-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"><ExternalLink className="h-4 w-4" aria-hidden="true" />{x.publicPage}</Link>}
            {i.ideas.length > 0 && <p className="mt-2 text-sm">{s.complaints.linkedIdeas}: {i.ideas.map((v) => <Link key={v.reference} to={`/mayor/ideas/${v.reference}`} className="mr-2 font-semibold text-brand-strong hover:underline">{v.title}</Link>)}</p>}
          </Section>
          {esc && <Section testid="issue-recipients" title={x.recipients} icon={<Users className="h-5 w-5" />}><p className="text-xs text-brand-muted">{x.recipientsNote}</p><RecipientsList recipients={esc.recipients} notes={esc.recipient_notes} /></Section>}
          <Section title={x.progress} icon={<History className="h-5 w-5" />}><Timeline items={i.history.map((h, k) => ({ key: k, title: eventText(h, ja, lang), meta: `${dateTime(h.created_at)} · ${names.by[h.actor_role]}`, note: h.reason }))} /></Section>
        </div>
      </div>
    </article>
  );
}
