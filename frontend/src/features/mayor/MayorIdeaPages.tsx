import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { BadgeCheck, Calculator, FlaskConical, History, Info, Lightbulb, Link2, Star, StarOff, Wrench } from "lucide-react";
import { IDEA_CATEGORIES, IDEA_STATUSES } from "~/features/ideas/api";
import { IdeaStatusBadge } from "~/features/ideas/shared";
import type { ComplaintStatus } from "~/lib/api";
import { api } from "~/lib/api";
import type { Verification } from "~/features/jan-awaaz/api";
import { useApi, type GroupReview, type IdeaMatches, type MatchReason, type MayorIdeaDetail, type MayorIdeaList, type Problem } from "./api";
import { recordHref } from "./TaskPages";
import { ActionLink, CARD, Empty, ErrorBox, Facts, Field, IdeaItem, Loading, PageTitle, Pager, Photos, SearchBox, Section, Select, Tag, taskHref, TaskListBox, Timeline, useAction, useFilters, useM, useWardOptions } from "./shared";

export function MayorIdeasPage() {
  const { s, t } = useM();
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const list = useApi<MayorIdeaList>(`/mayor/ideas?${query(["q", "category", "ward", "status", "sort"], get("considered") ? { considered: "true" } : {})}`);
  const d = list.data ?? list.last;
  return (
    <div data-testid="mayor-ideas">
      <PageTitle title={s.ideas.title} intro={s.ideas.intro} />
      <p className="mb-4 flex items-start gap-2 text-sm text-brand-muted"><Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" /><span><strong className="text-brand-text">{s.ideas.find}.</strong> {s.ideas.findHint}</span></p>
      <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4")}>
        <div className="sm:col-span-2 lg:col-span-4"><SearchBox label={s.ideas.search} value={get("q")} onChange={(q) => set({ q })} /></div>
        <Select testid="idea-category" label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={IDEA_CATEGORIES.map((c) => [c, t.ideas.categories[c]])} />
        <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
        <Select testid="idea-status" label={s.complaints.status} any={s.all} value={get("status")} onChange={(v) => set({ status: v })} options={IDEA_STATUSES.map((x) => [x, `${t.ideas.statuses[x]}${d ? ` (${d.counts[x]})` : ""}`])} />
        <Select label={s.complaints.sort} value={get("sort") || "newest"} onChange={(v) => set({ sort: v === "newest" ? "" : v })} options={[["newest", s.ideas.newest], ["supported", s.ideas.supported]]} />
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={Boolean(get("considered"))} onChange={(e) => set({ considered: e.target.checked ? "1" : "" })} className="h-5 w-5 accent-brand-strong" />{s.ideas.considered}</label>
      </div>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{s.ideas.empty}</Empty>}
      {d && <ul className={clsx("grid items-start gap-3 lg:grid-cols-2", list.loading && "opacity-60")}>{d.items.map((i) => <IdeaItem key={i.reference} idea={i} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

function Reasons({ score, reasons }: { score: number; reasons: MatchReason[] }) {
  const { s, f } = useM();
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5" data-testid="reasons">
      <Tag strong>{f(s.ideas.score, { n: score })}</Tag>
      {reasons.map((r) => <Tag key={r.code}>{f(s.ideas.reasons[r.code], { words: (r.words ?? []).join(", ") })}</Tag>)}
    </span>
  );
}

function ProblemCard({ p }: { p: Problem }) {
  const { s, t, ja, ward, category } = useM();
  const status = p.kind === "complaint" ? t.myComplaints.statuses[p.status as ComplaintStatus] : p.kind === "group" ? s.recurring.statuses[p.status as GroupReview] : ja.verification[p.status as Verification];
  return (
    <>
      <span className="flex flex-wrap gap-1.5"><Tag strong>{s.ideas.problemKinds[p.kind]}</Tag><Tag>{status}</Tag></span>
      <Link to={recordHref(p)} className="mt-1 block font-bold text-brand-text hover:text-brand-strong">{p.title}</Link>
      <span className="block text-xs text-brand-muted">{category(p.kind, p.category)} · {ward(p.ward)} · {p.location}</span>
    </>
  );
}

const BOX = "rounded-xl border border-brand-border bg-white p-3.5";
const BTN = "btn-outline mt-3 inline-flex min-h-11 items-center gap-2 disabled:opacity-60";

export function MayorIdeaPage() {
  const { s, t, f, ward, dateTime, category } = useM();
  const { reference = "" } = useParams();
  const path = `/mayor/ideas/${encodeURIComponent(reference)}`;
  const { data: i, error, loading, reload, setData } = useApi<MayorIdeaDetail>(path);
  const map = useAction();
  const mark = useAction();
  const [note, setNote] = useState<string | null>(null);
  const x = s.ideas;
  const back = { to: "/mayor/ideas", label: x.title };
  if (loading) return <Loading />;
  if (error !== null || !i) return <><PageTitle title={x.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const link = (p: Problem) => map.run(async () => setData(await api<MayorIdeaDetail>(`${path}/link-problem`, { method: "POST", json: { problem: { kind: p.kind, ref: p.ref } } })), s.saved);
  const consider = (for_consideration: boolean) => mark.run(async () => setData(await api<MayorIdeaDetail>(`${path}/consideration`, { method: "POST", json: { for_consideration, note: (note ?? i.consideration_note) || null } })), s.saved);
  const ic = "h-4 w-4 text-brand-primary";
  return (
    <article data-testid="mayor-idea" data-considered={i.for_consideration}>
      <PageTitle back={back} title={i.title}><span className="flex flex-wrap gap-1.5"><IdeaStatusBadge status={i.status} />{i.for_consideration && <Tag strong>{x.considered}</Tag>}</span></PageTitle>
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={s.complaints.actions} icon={<Wrench className="h-5 w-5" />}>
            <div className="flex flex-wrap gap-2">
              <ActionLink testid="idea-feasibility" to={taskHref("feasibility_assessment", "idea", i.reference)} icon={<FlaskConical className={ic} aria-hidden="true" />}>{x.feasibility}</ActionLink>
              <ActionLink to={taskHref("feasibility_assessment", "idea", i.reference, { variant: "technical" })} icon={<Wrench className={ic} aria-hidden="true" />}>{x.technical}</ActionLink>
              <ActionLink to={taskHref("feasibility_assessment", "idea", i.reference, { variant: "cost" })} icon={<Calculator className={ic} aria-hidden="true" />}>{x.cost}</ActionLink>
            </div>
          </Section>
          <Section testid="idea-mapping" title={x.mapping} icon={<Link2 className="h-5 w-5" />}>
            <h3 className="text-sm font-bold">{x.confirmed}</h3>
            {i.links.length === 0 && <p className="text-sm text-brand-muted">{x.noLinks}</p>}
            <ul className="mt-2 space-y-2" data-testid="idea-links">
              {i.links.map((l) => <li key={l.id} className={clsx(BOX, "border-brand-strong bg-brand-light")}><ProblemCard p={l.problem} /><button type="button" disabled={map.busy} data-testid="unlink" onClick={() => void map.run(async () => setData(await api<MayorIdeaDetail>(`${path}/links/${l.id}`, { method: "DELETE" })), s.saved)} className="mt-2 min-h-10 text-sm font-semibold text-brand-strong hover:underline">{x.unlink}</button></li>)}
            </ul>
            <h3 className="mt-5 text-sm font-bold">{x.suggested}</h3>
            <p className="text-xs text-brand-muted">{x.suggestNote}</p>
            {i.suggestions.length === 0 && <p className="mt-2 text-sm text-brand-muted">{x.noSuggestions}</p>}
            <ul className="mt-2 space-y-2" data-testid="idea-suggestions">
              {i.suggestions.map((m) => <li key={`${m.problem.kind}-${m.problem.ref}`} data-problem={`${m.problem.kind}:${m.problem.ref}`} className={BOX}><ProblemCard p={m.problem} /><Reasons score={m.score} reasons={m.reasons} /><button type="button" disabled={map.busy} data-testid="confirm-link" onClick={() => void link(m.problem)} className={BTN}><Link2 className="h-4 w-4" aria-hidden="true" />{x.confirm}</button></li>)}
            </ul>
            {map.note}
          </Section>
          <Section title={x.description} icon={<Lightbulb className="h-5 w-5" />}>
            <p className="whitespace-pre-line text-brand-text">{i.description}</p>
            <h3 className="mb-1 mt-4 font-bold">{x.benefit}</h3>
            <p className="whitespace-pre-line text-brand-text">{i.expected_benefit}</p>
            {i.attachments.length > 0 && <div className="mt-4"><Photos photos={i.attachments} alt={() => f(t.ideas.photoAlt, { title: i.title })} /></div>}
          </Section>
          <Section title={x.requests}><TaskListBox tasks={i.tasks} empty={s.complaints.noRequests} /></Section>
        </div>
        <div className="space-y-5">
          <Section title={s.tasks.relatedKinds.idea}>
            <Facts rows={[[s.complaints.reference, <span key="r" className="font-mono">{i.reference}</span>], [s.complaints.category, category("idea", i.category)], [s.complaints.ward, ward(i.ward)], [s.complaints.location, i.location ?? s.notRecorded], [s.complaints.submitted, dateTime(i.created_at)], [x.supported, f(x.supporters, { n: i.support_count })], [x.author, i.author_display ?? x.authorHidden]]} />
          </Section>
          <Section testid="consideration" title={x.considered} icon={<BadgeCheck className="h-5 w-5" />}>
            <Field label={s.tasks.remarks} hint={x.considerNote}>{(id) => <textarea id={id} rows={3} maxLength={1000} value={note ?? i.consideration_note ?? ""} onChange={(e) => setNote(e.target.value)} className="form-input" />}</Field>
            <button type="button" data-testid="consider" disabled={mark.busy} aria-pressed={i.for_consideration} onClick={() => void consider(!i.for_consideration)} className={BTN}>{i.for_consideration ? <StarOff className="h-4 w-4" aria-hidden="true" /> : <Star className="h-4 w-4" aria-hidden="true" />}{i.for_consideration ? x.unconsider : x.consider}</button>
            {mark.note}
          </Section>
          <Section title={x.history} icon={<History className="h-5 w-5" />}>
            <Timeline items={i.history.map((h, k) => ({ key: k, title: h.action === "status" ? t.ideas.statuses[h.to_status] : x.historyActions[h.action], meta: `${dateTime(h.changed_at)} · ${x.historyBy[h.changed_by]}`, note: [h.remarks, h.official_reference].filter(Boolean).join("\n") }))} />
          </Section>
        </div>
      </div>
    </article>
  );
}

/** Ideas that might help with one complaint, recurring problem or Jan Awaaz issue: compare, then confirm. */
export function IdeaMatchesPage() {
  const { s, f } = useM();
  const { get } = useFilters();
  const kind = get("kind");
  const ref = get("ref");
  const { data: d, error, loading, reload } = useApi<IdeaMatches>(kind && ref ? `/mayor/ideas/matches?${new URLSearchParams({ kind, ref })}` : null);
  const { busy, run, note } = useAction();
  const x = s.ideas;
  const back = { to: "/mayor/ideas", label: x.title };
  return (
    <div data-testid="idea-matches">
      <PageTitle back={back} title={x.matchTitle} intro={x.suggestNote} />
      {!kind || !ref ? <Empty>{x.findHint}</Empty> : null}
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {d && (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          <div className="lg:sticky lg:top-44"><Section testid="match-problem" title={x.compare}><ProblemCard p={d.problem} /></Section></div>
          <div className="lg:col-span-2">
            {note}
            {d.ideas.length === 0 && <Empty>{x.matchNone}</Empty>}
            <ul className="space-y-3">
              {d.ideas.map((m) => (
                <IdeaItem key={m.idea.reference} idea={m.idea} extra={
                  <div className="mt-3 border-t border-brand-border pt-2">
                    <Reasons score={m.score} reasons={m.reasons} />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} data-testid="confirm-link" className={BTN} onClick={() => void run(async () => { await api(`/mayor/ideas/${m.idea.reference}/link-problem`, { method: "POST", json: { problem: { kind: d.problem.kind, ref: d.problem.ref } } }); reload(); }, f("{a} {b}", { a: s.saved, b: m.idea.title }))}><Link2 className="h-4 w-4" aria-hidden="true" />{x.confirm}</button>
                      <Link to={taskHref("feasibility_assessment", "idea", m.idea.reference)} className={BTN}><FlaskConical className="h-4 w-4" aria-hidden="true" />{x.feasibility}</Link>
                    </div>
                  </div>
                } />
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
