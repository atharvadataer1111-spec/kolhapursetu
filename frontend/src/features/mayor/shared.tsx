import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Eye, FileText, Flag, Landmark, Lightbulb, Loader2, MapPin, Search, Siren, Users } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, recipientDesignation, resolveRecipient, seatLabel, wardLabel } from "~/features/representatives/recipients";
import { apiRecipientName, StatusBadge } from "~/features/complaints/shared";
import { IdeaStatusBadge } from "~/features/ideas/shared";
import { num, StageBadge, SupportProgress } from "~/features/jan-awaaz/shared";
import { useJa } from "~/features/jan-awaaz/strings";
import type { ComplaintCategory } from "~/lib/api";
import { errorMessage, formatDate, formatDateTime } from "~/lib/apiMessages";
import type { IdeaCategory } from "~/features/ideas/api";
import type { JaCategory } from "~/features/jan-awaaz/api";
import type { Badges, CivicRow, ComplaintRow, FileOut, MayorIdeaRow, Priority, Profile, RelatedRecord, TaskRecipient, TaskRow, TaskStatus } from "./api";
import { useMayorStrings } from "./strings";

export const CARD = "rounded-2xl border border-brand-border bg-white p-4 shadow-sm sm:p-5";
export const PAGE_SIZE = 20;

/** `base` is the workspace the page is shown in: "/mayor" or "/deputy-mayor" (links to records stay inside it). */
export type MayorContext = { profile: Profile; badges: Badges | null; refreshBadges: () => void; base?: string };
export const useMayor = () => useOutletContext<MayorContext>();
export const useBase = () => useOutletContext<MayorContext | undefined>()?.base ?? "/mayor";

/** Strings and formatting used on every page of the workspace. */
export function useM() {
  const s = useMayorStrings();
  const ja = useJa();
  const { t, lang } = useLanguage();
  return useMemo(() => {
    const n = (v: number) => num(v, lang);
    return {
      s, ja, t, lang, n,
      /** Fill a template; numbers use the reader's digits. */
      f: (template: string, vars: Record<string, string | number>) =>
        fill(template, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === "number" ? n(v) : v]))),
      digits: (v: string) => localizeDigits(v, lang),
      ward: (w: number | null) => (w === null ? s.citywide : wardLabel(t, lang, w)),
      date: (iso: string) => formatDate(iso, lang),
      dateTime: (iso: string) => formatDateTime(iso, lang),
      err: (e: unknown) => errorMessage(e, t, lang),
      category: (kind: RelatedRecord["kind"], c: string) =>
        kind === "idea" ? t.ideas.categories[c as IdeaCategory] : kind === "issue" ? ja.categories[c as JaCategory] : t.complaint.categories[c as ComplaintCategory],
      dept: (d: { name_en: string; name_mr: string }) => (lang === "mr" ? d.name_mr : d.name_en),
    };
  }, [s, ja, t, lang]);
}

// ---------- states ----------

export function Loading() {
  const { t } = useLanguage();
  return (
    <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
      <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
      {t.common.loading}
    </p>
  );
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { s, err } = useM();
  return (
    <div role="alert" data-testid="load-error" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-strong bg-brand-light p-4 text-sm font-medium text-brand-strong">
      {err(error)}
      {onRetry && <button type="button" onClick={onRetry} className="btn-outline min-h-10">{s.retry}</button>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p data-testid="empty" className="rounded-2xl border border-dashed border-brand-border bg-white p-6 text-center text-sm text-brand-muted">{children}</p>;
}

/** Runs one server action at a time and keeps its message. */
export function useAction() {
  const { err } = useM();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      setMsg(null);
      try {
        await fn();
        setMsg(done ? { ok: true, text: done } : null);
        return true;
      } catch (e) {
        setMsg({ ok: false, text: err(e) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [err],
  );
  const note = msg && (
    <p role={msg.ok ? "status" : "alert"} data-testid={msg.ok ? "action-done" : "action-error"} className={clsx("mt-3 text-sm font-semibold", msg.ok ? "text-brand-strong" : "text-alert")}>
      {msg.text}
    </p>
  );
  return { busy, run, note, setMsg };
}

// ---------- page parts ----------

export function PageTitle({ title, intro, back, children }: { title: string; intro?: string; back?: { to: string; label: string }; children?: ReactNode }) {
  return (
    <header className="mb-5">
      {back && (
        <Link to={back.to} className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold leading-tight text-brand-text sm:text-3xl">{title}</h1>
          {intro && <p className="mt-1.5 max-w-3xl text-brand-muted">{intro}</p>}
        </div>
        {children}
      </div>
    </header>
  );
}

export function Section({ title, icon, link, children, testid, tone }: { title: string; icon?: ReactNode; link?: { to: string; label: string }; children: ReactNode; testid?: string; tone?: "alert" }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-testid={testid} className={clsx(CARD, tone === "alert" && "border-alert-border")}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id} className="flex items-center gap-2 text-lg font-bold text-brand-text">
          {icon && <span className={tone === "alert" ? "text-alert" : "text-brand-primary"} aria-hidden="true">{icon}</span>}
          {title}
        </h2>
        {link && (
          <Link to={link.to} className="inline-flex min-h-10 shrink-0 items-center gap-1 text-sm font-semibold text-brand-strong hover:underline">
            {link.label}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-brand-muted">{k}</dt>
          <dd className="break-words font-semibold text-brand-text">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Tabs inside one section of the workspace (plain links, so every view has its own address). */
export function SubTabs({ items, label }: { items: { to: string; label: string; active: boolean; count?: number; id: string }[]; label: string }) {
  const { n } = useM();
  return (
    <nav aria-label={label} className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-2">
        {items.map((i) => (
          <li key={i.id}>
            <Link
              to={i.to}
              data-testid={`subtab-${i.id}`}
              aria-current={i.active ? "page" : undefined}
              className={clsx(
                "inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors",
                i.active ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white text-brand-text hover:border-brand-primary",
              )}
            >
              {i.label}
              {i.count !== undefined && <span className={i.active ? "text-white/90" : "text-brand-muted"}>{n(i.count)}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ---------- filters kept in the address ----------

export function useFilters() {
  const [params, setParams] = useSearchParams();
  const get = useCallback((k: string) => params.get(k) ?? "", [params]);
  const set = useCallback(
    (changes: Record<string, string>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!("page" in changes)) next.delete("page");
          for (const [k, v] of Object.entries(changes)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true, preventScrollReset: true },
      ),
    [setParams],
  );
  const page = Math.max(1, Number(params.get("page")) || 1);
  /** API query from the listed keys plus paging. */
  const query = useCallback(
    (keys: readonly string[], extra: Record<string, string> = {}) => {
      const q = new URLSearchParams(extra);
      for (const k of keys) if (params.get(k)) q.set(k, params.get(k)!);
      q.set("limit", String(PAGE_SIZE));
      if (page > 1) q.set("offset", String((page - 1) * PAGE_SIZE));
      return q.toString();
    },
    [params, page],
  );
  return { params, get, set, page, query };
}
export type Filters = ReturnType<typeof useFilters>;

export function Pager({ total, filters }: { total: number; filters: Filters }) {
  const { s, f, n } = useM();
  const { page, set } = filters;
  if (total === 0) return null;
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  const btn = "inline-flex min-h-11 items-center gap-1 rounded-md border border-brand-border bg-white px-3 text-sm font-semibold text-brand-strong hover:border-brand-primary disabled:opacity-40";
  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <p className="text-sm text-brand-muted" data-testid="result-count" data-total={total}>{f(s.showing, { n: `${n(from)}–${n(to)}`, total })}</p>
      {total > PAGE_SIZE && (
        <div className="flex gap-2">
          <button type="button" className={btn} disabled={page === 1} onClick={() => set({ page: page === 2 ? "" : String(page - 1) })}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />{s.previous}
          </button>
          <button type="button" className={btn} disabled={to >= total} onClick={() => set({ page: String(page + 1) })}>
            {s.next}<ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onChange(text), 350);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">{label}</label>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-primary" aria-hidden="true" />
      <input id={id} type="search" data-testid="search" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} placeholder={label} className="form-input pl-11!" />
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-brand-text">{label}</label>
      {children(id)}
      {hint && <p className="mt-1 text-xs text-brand-muted">{hint}</p>}
    </div>
  );
}

export function Select({ label, value, onChange, options, any, testid }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; any?: string; testid?: string }) {
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} data-testid={testid} value={value} onChange={(e) => onChange(e.target.value)} className="form-input py-2.5!">
          {any !== undefined && <option value="">{any}</option>}
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </Field>
  );
}

export function useWardOptions(): [string, string][] {
  const { ward } = useM();
  return WARD_NUMBERS.map((w) => [String(w), ward(w)]);
}

// ---------- badges ----------

const PILL = "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold";

export function PriorityPill({ priority, always = false }: { priority: Priority; always?: boolean }) {
  const { s } = useM();
  if (priority === "normal" && !always) return null;
  const tone = { normal: "border-brand-border bg-white text-brand-text", important: "border-brand-primary bg-brand-light text-brand-strong", high: "border-brand-strong bg-brand-strong text-white", urgent: "border-alert bg-alert text-white" }[priority];
  return (
    <span data-priority={priority} className={clsx(PILL, tone)}>
      {priority === "urgent" ? <Siren className="h-3.5 w-3.5" aria-hidden="true" /> : <Flag className="h-3.5 w-3.5" aria-hidden="true" />}
      {s.priorities[priority]}
    </span>
  );
}

export function OverduePill() {
  const { s } = useM();
  return (
    <span data-testid="overdue" className={clsx(PILL, "border-alert bg-alert-light text-alert")}>
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      {s.complaints.overdue}
    </span>
  );
}

export function Tag({ children, strong = false }: { children: ReactNode; strong?: boolean }) {
  return <span className={clsx(PILL, strong ? "border-brand-strong bg-white text-brand-strong" : "border-brand-border bg-brand-background text-brand-text")}>{children}</span>;
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const { s } = useM();
  const tone =
    status === "response_submitted" || status === "info_requested" ? "border-brand-strong bg-brand-light text-brand-strong"
    : status === "completed" ? "border-brand-strong bg-brand-strong text-white"
    : status === "closed" || status === "cancelled" || status === "draft" ? "border-brand-text/30 bg-brand-text/5 text-brand-text"
    : "border-brand-primary/50 bg-white text-brand-strong";
  return <span data-status={status} className={clsx(PILL, tone)}>{s.tasks.statuses[status]}</span>;
}

// ---------- people ----------

/** Photograph from the shared representatives data (KMC's official image), or a neutral icon. */
export function Avatar({ code, className = "h-10 w-10" }: { code: string; className?: string }) {
  const person = resolveRecipient(code);
  const photo = person && person.kind !== "general" ? person.photo : null;
  return photo ? (
    <img src={photo} alt="" loading="lazy" className={clsx("shrink-0 rounded-full border border-brand-border bg-brand-light object-cover object-top", className)} />
  ) : (
    <span className={clsx("grid shrink-0 place-items-center rounded-full bg-brand-light text-brand-primary", className)} aria-hidden="true"><Landmark className="h-1/2 w-1/2" /></span>
  );
}

export function useRecipientText() {
  const { t, lang, s, dept } = useM();
  return {
    name: (r: TaskRecipient) => dept(r),
    detail: (r: TaskRecipient) => {
      if (r.type === "office") return (lang === "mr" ? r.title_mr : r.title_en) ?? "";
      if (r.type === "department") return r.is_verified ? s.complaints.department : s.tasks.unverified;
      return [t.representatives.corporator, wardLabel(t, lang, r.ward ?? 0), r.seat ? seatLabel(t, lang, r.seat, r.seat_mr ?? r.seat) : ""].filter(Boolean).join(" · ");
    },
  };
}

export function RecipientLine({ recipient }: { recipient: TaskRecipient }) {
  const text = useRecipientText();
  return (
    <div className="flex items-center gap-3" data-recipient={recipient.id}>
      <Avatar code={recipient.type === "department" ? "-" : recipient.code} />
      <div className="min-w-0">
        <p className="font-semibold text-brand-text">{text.name(recipient)}</p>
        <p className="text-xs text-brand-muted">{text.detail(recipient)}</p>
      </div>
    </div>
  );
}

export function useProfileText() {
  const { t, lang, s } = useM();
  return {
    name: (p: Profile) => (lang === "mr" ? p.name_mr : p.name_en),
    designation: (p: Profile) => {
      // A department desk names no person: say what kind of access it is.
      if (p.type === "department") return p.is_demo ? s.profile.deskDemo : s.profile.desk;
      const r = resolveRecipient(p.code);
      return r && r.kind !== "general" ? recipientDesignation(r, t, lang) : s.profile.types[p.type];
    },
  };
}

// ---------- records ----------

const ROW = "block rounded-xl border border-brand-border bg-white p-3.5 transition-colors hover:border-brand-primary sm:p-4";

export function ComplaintItem({ c, actions }: { c: ComplaintRow; actions?: ReactNode }) {
  const { s, t, lang, f, ward, date, category } = useM();
  const base = useBase();
  return (
    <li data-testid={`complaint-${c.reference}`} className={ROW}>
      <Link to={`${base}/complaints/${c.reference}`} className="group block">
        <span className="flex flex-wrap items-center gap-1.5">
          <PriorityPill priority={c.priority} />
          {c.overdue && <OverduePill />}
          <StatusBadge status={c.status} />
          {c.monitoring && <Tag strong><Eye className="h-3.5 w-3.5" aria-hidden="true" />{s.complaints.monitored}</Tag>}
          {c.open_tasks > 0 && <Tag>{f(s.complaints.openTasks, { n: c.open_tasks })}</Tag>}
        </span>
        <span className="mt-2 block font-bold leading-snug text-brand-text group-hover:text-brand-strong">{c.title}</span>
        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-brand-muted">
          <span className="font-mono">{c.reference}</span>
          <span className="font-semibold text-brand-text">{category("complaint", c.category)}</span>
          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{ward(c.ward)} · {c.location}</span>
          <span>{date(c.created_at)}</span>
          {c.pending_days !== null && <span className={clsx(c.overdue && "font-semibold text-alert")}>{c.pending_days === 0 ? s.complaints.pendingToday : f(c.pending_days === 1 ? s.complaints.pendingDay : s.complaints.pendingDays, { n: c.pending_days })}</span>}
        </span>
        <span className="mt-1 block text-xs text-brand-muted">{s.complaints.addressedTo}: <span className="font-semibold text-brand-text">{apiRecipientName(c.recipient, t, lang)}</span></span>
      </Link>
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}

export function TaskItem({ task, base = "/mayor/tasks" }: { task: TaskRow; base?: string }) {
  const { s, f, ward, date } = useM();
  const text = useRecipientText();
  return (
    <li data-testid={`task-${task.reference}`}>
      <Link to={`${base}/${task.reference}`} className={clsx(ROW, "group", task.overdue && "border-alert-border")}>
        <span className="flex flex-wrap items-center gap-1.5">
          <PriorityPill priority={task.priority} />
          {task.overdue && <OverduePill />}
          <TaskStatusBadge status={task.status} />
          <Tag>{s.tasks.types[task.request_type]}</Tag>
        </span>
        <span className="mt-2 block font-bold leading-snug text-brand-text group-hover:text-brand-strong">{task.title}</span>
        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-brand-muted">
          <span className="font-mono">{task.reference}</span>
          <span className="font-semibold text-brand-text">{text.name(task.recipient)}</span>
          {task.ward !== null && <span>{ward(task.ward)}</span>}
          <span className={clsx("inline-flex items-center gap-1", task.overdue && "font-semibold text-alert")}>
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            {task.due_date ? f(s.tasks.dueOn, { date: date(task.due_date) }) : s.tasks.noDue}
          </span>
        </span>
      </Link>
    </li>
  );
}

export function TaskListBox({ tasks, empty }: { tasks: TaskRow[]; empty: string }) {
  return tasks.length === 0 ? <p className="text-sm text-brand-muted">{empty}</p> : <ul className="space-y-2">{tasks.map((x) => <TaskItem key={x.reference} task={x} />)}</ul>;
}

export function IdeaItem({ idea, extra }: { idea: MayorIdeaRow; extra?: ReactNode }) {
  const { s, f, ward, date, category } = useM();
  const base = useBase();
  return (
    <li data-testid={`idea-${idea.reference}`} className={ROW}>
      <Link to={`${base}/ideas/${idea.reference}`} className="group flex gap-3">
        {idea.photo_url ? (
          <img src={idea.photo_url} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-brand-light text-brand-primary" aria-hidden="true"><Lightbulb className="h-7 w-7" /></span>
        )}
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <IdeaStatusBadge status={idea.status} />
            {idea.for_consideration && <Tag strong>{s.ideas.considered}</Tag>}
            {idea.link_count > 0 && <Tag>{f(s.ideas.links, { n: idea.link_count })}</Tag>}
          </span>
          <span className="mt-1.5 block font-bold leading-snug text-brand-text group-hover:text-brand-strong">{idea.title}</span>
          <span className="mt-1 line-clamp-2 text-sm text-brand-muted">{idea.summary}</span>
          <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-brand-muted">
            <span className="font-semibold text-brand-text">{category("idea", idea.category)}</span>
            <span>{ward(idea.ward)}</span>
            <span>{date(idea.created_at)}</span>
            <span className="inline-flex items-center gap-1 font-semibold text-brand-text"><Users className="h-3.5 w-3.5" aria-hidden="true" />{f(s.ideas.supporters, { n: idea.support_count })}</span>
          </span>
        </span>
      </Link>
      {extra}
    </li>
  );
}

export function CivicItem({ issue }: { issue: CivicRow }) {
  const { s, f, ward, date, category } = useM();
  const base = useBase();
  return (
    <li data-testid={`civic-${issue.reference}`}>
      <Link to={`${base}/jan-awaaz/${issue.reference}`} className={clsx(ROW, "group", issue.vimp && "border-alert border-l-4 bg-alert-light")}>
        <span className="flex flex-wrap items-center gap-1.5">
          {issue.vimp && <VimpTag />}
          <StageBadge stage={issue.stage} />
        </span>
        <span className="mt-2 block font-bold leading-snug text-brand-text group-hover:text-brand-strong">{issue.title}</span>
        <span className="mb-2 mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-brand-muted">
          <span className="font-mono">{issue.reference}</span>
          <span className="font-semibold text-brand-text">{category("issue", issue.category)}</span>
          <span>{ward(issue.ward)} · {issue.location}</span>
          {issue.threshold_reached_at && <span>{f(s.vimp.reached, { date: date(issue.threshold_reached_at) })}</span>}
        </span>
        <SupportProgress count={issue.support_count} threshold={issue.threshold_required} />
        <span className="mt-1 block text-xs text-brand-muted">{f(s.civic.percent, { n: issue.support_percent })}</span>
      </Link>
    </li>
  );
}

export function VimpTag() {
  const { s } = useM();
  return <span data-testid="vimp-tag" className="inline-flex items-center gap-1 rounded-full bg-alert px-2.5 py-0.5 text-xs font-bold text-white"><Siren className="h-3.5 w-3.5" aria-hidden="true" />{s.vimp.label}</span>;
}

/** The red alert for an issue whose real threshold event is recorded. It has no dismiss control on purpose. */
export function VimpCard({ issue }: { issue: CivicRow }) {
  const { s, f, ward, date } = useM();
  const base = useBase();
  const mayor = base === "/mayor";
  return (
    <article data-testid={`vimp-${issue.reference}`} className="overflow-hidden rounded-2xl border-2 border-alert bg-alert-light shadow-sm">
      <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-alert px-4 py-2 text-white">
        <span className="flex items-center gap-2 font-bold tracking-wide"><Siren className="h-5 w-5" aria-hidden="true" />{s.vimp.label}</span>
        <span className="text-xs font-semibold">{s.vimp.tag}</span>
      </p>
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <h3 className="text-lg font-bold leading-snug text-brand-text sm:text-xl">{issue.title} – {ward(issue.ward)}</h3>
          <p className="mt-1 text-2xl font-bold text-alert" data-testid="vimp-supporters">{f(s.vimp.supporters, { n: issue.support_count })}</p>
          <p className="text-sm font-semibold text-brand-text">{f(s.vimp.threshold, { n: issue.threshold_required })}</p>
          {issue.threshold_reached_at && <p className="mt-1 text-xs text-brand-muted">{f(s.vimp.reached, { date: date(issue.threshold_reached_at) })}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:flex-col">
          <Link to={`${base}/jan-awaaz/${issue.reference}`} data-testid="vimp-open" className="inline-flex min-h-11 items-center justify-center rounded-md bg-alert px-5 font-semibold text-white hover:bg-alert/90">{s.open}</Link>
          {mayor && <Link to={taskHref("explanation_request", "issue", issue.reference)} className="inline-flex min-h-11 items-center justify-center rounded-md border-2 border-alert bg-white px-4 font-semibold text-alert hover:bg-alert-light">{s.civic.explain}</Link>}
        </div>
      </div>
    </article>
  );
}

/** Opens the request form, filled in by the server from the record. */
export function taskHref(type: string, kind?: string, ref?: string, extra: Record<string, string> = {}) {
  return `/mayor/tasks/new?${new URLSearchParams({ type, ...(kind && ref ? { kind, ref } : {}), ...extra })}`;
}

export function ActionLink({ to, icon, children, testid }: { to: string; icon?: ReactNode; children: ReactNode; testid?: string }) {
  return (
    <Link to={to} data-testid={testid} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-brand-primary bg-white px-3.5 py-2 text-sm font-semibold text-brand-strong transition-colors hover:bg-brand-light">
      {icon}
      {children}
    </Link>
  );
}

// ---------- files ----------

export function Files({ files }: { files: FileOut[] }) {
  const { t } = useLanguage();
  if (files.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2" data-testid="files">
      {files.map((x) => (
        <li key={x.id}>
          <a href={x.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg border border-brand-border bg-brand-background p-1.5 pr-3 text-sm font-semibold text-brand-strong hover:border-brand-primary">
            {x.content_type.startsWith("image/") ? <img src={x.url} alt="" loading="lazy" className="h-12 w-12 rounded object-cover" /> : <FileText className="m-2 h-6 w-6 text-brand-primary" aria-hidden="true" />}
            <span className="max-w-48 truncate">{x.name}</span>
            <span className="sr-only">{t.common.opensInNewTab}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Photos({ photos, alt }: { photos: { id: string; url: string }[]; alt: (n: string) => string }) {
  const { t } = useLanguage();
  const { n } = useM();
  if (photos.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="photos">
      {photos.map((p, i) => (
        <li key={p.id}>
          <a href={p.url} target="_blank" rel="noopener noreferrer">
            <img src={p.url} alt={alt(n(i + 1))} loading="lazy" className="aspect-[4/3] w-full rounded-xl border border-brand-border bg-brand-light object-cover" />
            <span className="sr-only">{t.common.opensInNewTab}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export const FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
export function filesBody(files: File[], fields: Record<string, string> = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  for (const x of files) body.append("uploads", x);
  return body;
}

export function Timeline({ items }: { items: { key: string | number; title: ReactNode; meta: string; note?: string | null }[] }) {
  return (
    <ol className="space-y-3 border-l-2 border-brand-border pl-4" data-testid="timeline">
      {items.map((i) => (
        <li key={i.key} className="relative">
          <span className="absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-brand-primary" aria-hidden="true" />
          <p className="text-sm font-semibold text-brand-text">{i.title}</p>
          <p className="text-xs text-brand-muted">{i.meta}</p>
          {i.note && <p className="mt-1 whitespace-pre-line text-sm text-brand-text">{i.note}</p>}
        </li>
      ))}
    </ol>
  );
}
