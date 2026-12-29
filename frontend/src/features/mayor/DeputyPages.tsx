import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { Bell, CalendarClock, CalendarDays, CheckCheck, ClipboardList, Info, Megaphone, MessagesSquare, Paperclip, PlayCircle, Send, ShieldCheck, Siren, ThumbsUp, Inbox } from "lucide-react";
import { StatusBadge } from "~/features/complaints/shared";
import { api } from "~/lib/api";
import {
  DEPUTY_VIEWS, SUBMISSION_KINDS, useApi, type DeputyOverview, type DeputyTaskList, type DeputyTaskRow, type FileOut, type ProfileType, type ResponseKind, type SubmissionRecordKind,
  type Submission, type SubmissionKind, type SubmissionList, type TaskDetail,
} from "./api";
import { AnnouncementCard } from "./AnnouncementsPage";
import { useCommissionerStrings } from "./commissionerStrings";
import { useNotificationText } from "./NotificationsPage";
import { PlatformNote, recordHref, useEventTitle } from "./TaskPages";
import {
  CARD, Empty, ErrorBox, Facts, Field, FILE_ACCEPT, Files, filesBody, Loading, OverduePill, PageTitle, Pager, Photos, PriorityPill, SearchBox, Section, Select, SubTabs, Tag, TaskStatusBadge,
  useAction, useFilters, useM, useMayor,
} from "./shared";

export const DEPUTY = "/deputy-mayor";

/** Said on every page of this workspace: who ranks first, and what a platform task is not. */
export function HierarchyNote({ text }: { text?: string }) {
  const { s } = useM();
  return (
    <p role="note" data-testid="hierarchy-note" className="mb-5 flex items-start gap-2 rounded-xl border border-brand-border bg-white p-3.5 text-sm text-brand-text">
      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
      {text ?? s.deputy.hierarchy}
    </p>
  );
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

/** One task from the Mayor: everything needed to decide what to do first. */
export function DeputyTaskCard({ task, compact = false, base = `${DEPUTY}/tasks` }: { task: DeputyTaskRow; compact?: boolean; base?: string }) {
  const { s, f, ward, date } = useM();
  const d = s.deputy;
  return (
    <li data-testid={`task-${task.reference}`} data-priority={task.priority} data-status={task.status}>
      <Link to={`${base}/${task.reference}`} className={clsx("group block rounded-xl border bg-white p-3.5 transition-colors hover:border-brand-primary sm:p-4", task.overdue || task.priority === "urgent" ? "border-alert-border" : "border-brand-border", task.priority === "urgent" && "border-l-4 border-l-alert")}>
        <span className="flex flex-wrap items-center gap-1.5">
          <PriorityPill priority={task.priority} always />
          {task.overdue && <OverduePill />}
          <TaskStatusBadge status={task.status} />
          <Tag>{s.tasks.types[task.request_type]}</Tag>
          {!task.acknowledged_at && !["completed", "closed", "cancelled"].includes(task.status) && <Tag strong>{d.tasks.notAck}</Tag>}
        </span>
        <span className="mt-2 block font-bold leading-snug text-brand-text group-hover:text-brand-strong">{task.title}</span>
        {!compact && <span className="mt-1 line-clamp-2 text-sm text-brand-muted" data-testid="task-instructions">{task.instructions}</span>}
        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-brand-muted">
          <span className="font-mono">{task.reference}</span>
          <span className="font-semibold text-brand-text" data-testid="task-sender" data-sender={task.sender.profile}>{d.from[task.sender.profile]}</span>
          {task.sent_at && <span>{f(d.assigned, { date: date(task.sent_at) })}</span>}
          <span className={clsx("inline-flex items-center gap-1", task.overdue && "font-semibold text-alert")}><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{task.due_date ? f(s.tasks.dueOn, { date: date(task.due_date) }) : s.tasks.noDue}</span>
          <span>{ward(task.ward)}</span>
          {task.related && <span>{s.tasks.relatedKinds[task.related.kind]}: <span className="font-semibold text-brand-text">{task.related.title}</span></span>}
          <span className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" aria-hidden="true" />{task.file_count ? f(d.tasks.attachments, { n: task.file_count }) : d.tasks.noAttachments}</span>
        </span>
      </Link>
    </li>
  );
}

// ---------- home ----------

export function DeputyHomePage() {
  const { s, f, n, date, dateTime } = useM();
  const cs = useCommissionerStrings();
  const { data: o, error, loading, reload } = useApi<DeputyOverview>(`${DEPUTY}/overview`);
  const text = useNotificationText();
  const d = s.deputy;
  if (loading) return <Loading />;
  if (error !== null || !o) return <ErrorBox error={error} onRetry={reload} />;
  const c = o.counts;
  const t = (view: string) => `${DEPUTY}/tasks?view=${view}`;
  return (
    <div className="space-y-6" data-testid="deputy-home">
      <div>
        <h1 className="text-2xl font-bold leading-tight text-brand-text sm:text-3xl">{d.home.title}</h1>
        <p className="mt-1.5 max-w-3xl text-brand-muted">{d.home.intro}</p>
      </div>
      <HierarchyNote />
      {o.vimp > 0 && (
        <Link to={`${DEPUTY}/jan-awaaz?state=vimp`} data-testid="deputy-vimp-alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-alert bg-alert-light p-4 font-semibold text-alert hover:bg-alert-light/70">
          <span className="flex items-center gap-2"><Siren className="h-5 w-5" aria-hidden="true" />{f(d.home.vimpAlert, { n: o.vimp })}</span>
          <span className="rounded-md bg-alert px-4 py-2 text-sm text-white">{d.home.openVimp}</span>
        </Link>
      )}
      <section aria-label={d.stats.all} data-testid="deputy-stats">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Stat testid="all" to={`${DEPUTY}/tasks`} value={c.all} label={d.stats.all} />
          <Stat testid="new" to={t("new")} value={c.new} label={d.stats.new} alert />
          <Stat testid="accepted" to={t("accepted")} value={c.accepted} label={d.stats.accepted} />
          <Stat testid="in_progress" to={t("in_progress")} value={c.in_progress} label={d.stats.in_progress} />
          <Stat testid="info_requested" to={t("info_requested")} value={c.info_requested} label={d.stats.info_requested} />
          <Stat testid="response_submitted" to={t("response_submitted")} value={c.response_submitted} label={d.stats.response_submitted} />
          <Stat testid="completed" to={t("completed")} value={c.completed} label={d.stats.completed} />
          <Stat testid="overdue" to={t("overdue")} value={c.overdue} label={d.stats.overdue} alert />
          <Stat testid="high_priority" to={`${DEPUTY}/tasks`} value={c.high_priority} label={d.stats.high_priority} alert />
          <Stat testid="notifications" to={`${DEPUTY}/notifications`} value={o.unread} label={s.notifications.title} />
        </ul>
      </section>
      <Section testid="priority-instructions" title={d.home.priority} icon={<Siren className="h-5 w-5" />} link={{ to: `${DEPUTY}/tasks`, label: d.home.all }}>
        {o.priority_instructions.length === 0 ? <p className="text-sm text-brand-muted">{d.home.priorityEmpty}</p> : <ul className="space-y-2.5">{o.priority_instructions.map((x) => <DeputyTaskCard key={x.reference} task={x} />)}</ul>}
      </Section>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Section testid="upcoming" title={d.home.upcoming} icon={<CalendarClock className="h-5 w-5" />}>
          {o.upcoming.length === 0 ? <p className="text-sm text-brand-muted">{d.home.upcomingEmpty}</p> : (
            <ul className="divide-y divide-brand-border">
              {o.upcoming.map((x) => (
                <li key={x.reference}><Link to={`${DEPUTY}/tasks/${x.reference}`} className="flex min-h-12 items-center gap-3 py-2 hover:text-brand-strong">
                  <span className="w-24 shrink-0 text-sm font-bold text-brand-strong">{x.due_date ? date(x.due_date) : ""}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{x.title}</span><PriorityPill priority={x.priority} />
                </Link></li>
              ))}
            </ul>
          )}
        </Section>
        <Section testid="recent-notifications" title={d.home.recent} icon={<Bell className="h-5 w-5" />} link={{ to: `${DEPUTY}/notifications`, label: d.home.all }}>
          {o.notifications.length === 0 ? <p className="text-sm text-brand-muted">{d.home.recentEmpty}</p> : (
            <ul className="divide-y divide-brand-border">
              {o.notifications.map((x) => (
                <li key={x.id} className="py-2">
                  <Link to={x.link} className="block hover:text-brand-strong">
                    <span className="flex flex-wrap items-center gap-1.5"><span className={clsx("text-xs font-bold", x.priority === "urgent" ? "text-alert" : "text-brand-strong")}>{s.notifications.categories[x.category]}</span><PriorityPill priority={x.priority} /></span>
                    <span className={clsx("block text-sm", !x.read && "font-bold")}>{text(x)}</span>
                    <span className="text-xs text-brand-muted">{dateTime(x.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section testid="deputy-announcements" title={d.home.announcements} icon={<Megaphone className="h-5 w-5" />}>
          {o.announcements.length === 0 ? <p className="text-sm text-brand-muted">{d.home.announcementsEmpty}</p> : <ul className="space-y-3">{o.announcements.map((a) => <AnnouncementCard key={a.id} a={a} />)}</ul>}
        </Section>
        <Section testid="deputy-sent-summary" title={cs.deputySent.title} icon={<Send className="h-5 w-5" />} link={{ to: `${DEPUTY}/sent`, label: d.home.all }}>
          <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {(["active", "submitted", "overdue", "completed"] as const).map((k) => <li key={k} data-testid={`sent-${k}`} data-value={o.sent[k]} className="rounded-lg bg-brand-background p-2"><span className="block text-xl font-bold">{n(o.sent[k])}</span>{s.tasks.views[k]}</li>)}
          </ul>
          <Link to={`${DEPUTY}/sent/new`} data-testid="new-request" className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-brand-strong hover:underline">{cs.deputySent.new}</Link>
        </Section>
        <Section testid="deputy-submissions-summary" title={d.home.submissions} icon={<Send className="h-5 w-5" />} link={{ to: `${DEPUTY}/submissions`, label: d.home.all }}>
          <p className="text-sm text-brand-text">{f(d.home.submissionsN, { n: o.submissions.submitted, m: o.submissions.reviewed })}</p>
          <p className="mt-2 text-xs text-brand-muted">{d.submit.intro}</p>
        </Section>
      </div>
    </div>
  );
}

// ---------- my tasks ----------

export function DeputyTasksPage() {
  const { s } = useM();
  const filters = useFilters();
  const { get, set, query } = filters;
  const view = get("view");
  const list = useApi<DeputyTaskList>(`${DEPUTY}/tasks?${query(["view", "q"])}`);
  const d = list.data ?? list.last;
  const x = s.deputy.tasks;
  const cs = useCommissionerStrings();
  return (
    <div data-testid="deputy-tasks">
      <PageTitle title={x.title} intro={x.intro}>
        <Link to={`${DEPUTY}/sent`} data-testid="open-sent" className="btn-outline inline-flex min-h-11 items-center gap-2"><Send className="h-4 w-4" aria-hidden="true" />{cs.deputySent.title}</Link>
      </PageTitle>
      <SubTabs label={x.title} items={(["", ...DEPUTY_VIEWS] as const).map((v) => ({ id: v || "all", to: v ? `?view=${v}` : `${DEPUTY}/tasks`, label: x.views[v || "all"], active: view === v, count: d?.counts[v || "all"] }))} />
      <div className={clsx(CARD, "mb-4")}><SearchBox label={x.search} value={get("q")} onChange={(q) => set({ q })} /></div>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{x.empty}</Empty>}
      {d && <ul className={clsx("space-y-2.5", list.loading && "opacity-60")} data-testid="deputy-task-list">{d.items.map((t) => <DeputyTaskCard key={t.reference} task={t} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

// ---------- one task ----------

const KINDS: ResponseKind[] = ["progress_update", "observation", "information_request", "explanation", "completion_report", "extension_request"];

export function DeputyRespondForm({ task, onSaved, path = `${DEPUTY}/tasks`, submitLabel }: { task: TaskDetail; onSaved: (t: TaskDetail) => void; path?: string; submitLabel?: string }) {
  const { s, n } = useM();
  const x = s.deputy.task;
  const survey = task.survey;
  const kinds: ResponseKind[] = survey ? ["survey_response", ...KINDS.filter((k) => k !== "explanation" && k !== "completion_report")] : KINDS;
  const [kind, setKind] = useState<ResponseKind>(kinds[0]);
  const [body, setBody] = useState("");
  const [date, setDate] = useState("");
  const [answers, setAnswers] = useState<string[]>(() => survey?.questions.map(() => "") ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const { busy, run, note } = useAction();
  const extension = kind === "extension_request";
  const needsEvidence = kind === "completion_report" || (kind === "survey_response" && Boolean(survey?.evidence_required));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fields: Record<string, string> = { kind, body, ...(date ? { expected_completion: date } : {}), ...(kind === "survey_response" ? { answers: JSON.stringify(answers) } : {}) };
    void run(async () => onSaved(await api<TaskDetail>(`${path}/${task.reference}/respond`, { method: "POST", body: filesBody(files, fields) })));
  };
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="deputy-respond-form">
      <Select testid="respond-kind" label={x.kind} value={kind} onChange={(v) => setKind(v as ResponseKind)} options={kinds.map((k) => [k, s.tasks.kinds[k]])} />
      {kind === "survey_response" && survey?.questions.map((q, i) => (
        <Field key={i} label={`${n(i + 1)}. ${q}`}>{(id) => <textarea id={id} data-testid="survey-answer" required maxLength={2000} rows={2} value={answers[i]} onChange={(e) => setAnswers(answers.map((a, k) => (k === i ? e.target.value : a)))} className="form-input" />}</Field>
      ))}
      <Field label={x.body} hint={extension ? x.justification : s.workspace.bodyHint}>{(id) => <textarea id={id} data-testid="respond-body" required minLength={10} maxLength={5000} rows={5} value={body} onChange={(e) => setBody(e.target.value)} className="form-input" />}</Field>
      <Field label={extension ? x.proposed : x.expected}>{(id) => <input id={id} type="date" data-testid="respond-date" required={extension} value={date} onChange={(e) => setDate(e.target.value)} className="form-input py-2.5!" />}</Field>
      <Field label={x.files} hint={needsEvidence ? x.evidence : s.tasks.attachHint}>
        {(id) => <input id={id} type="file" multiple accept={FILE_ACCEPT} data-testid="respond-files" required={needsEvidence} onChange={(e) => setFiles([...(e.target.files ?? [])])} className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-brand-light file:px-4 file:font-semibold file:text-brand-strong" />}
      </Field>
      <button type="submit" disabled={busy} data-testid="respond-submit" className="btn-primary inline-flex min-h-12 items-center gap-2 disabled:opacity-60"><Send className="h-4 w-4" aria-hidden="true" />{submitLabel ?? x.submit}</button>
      {note}
    </form>
  );
}

type ThreadItem = { key: string; at: string; who: ProfileType; title: string; body?: string | null; files?: FileOut[]; extra?: string };

/** The task's own conversation: the Mayor's instruction, then every step and answer in order. Nothing else is a channel. */
export function Communication({ task, title }: { task: TaskDetail; title: string }) {
  const { s, f, date, dateTime } = useM();
  const label = useEventTitle();
  const byId = new Map(task.responses.map((r) => [r.id, r]));
  const used = new Set<number>();
  const sender = task.sender?.profile ?? "mayor";
  const items: ThreadItem[] = [{ key: "original", at: task.sent_at ?? task.created_at, who: sender, title: s.deputy.task.original, body: task.instructions, files: task.files }];
  task.events.forEach((e, i) => {
    if (e.kind === "created" || (e.kind === "status" && e.actor_profile === sender && !e.remarks && (e.to_status === "created" || e.to_status === "awaiting_response"))) return;
    const r = e.kind === "response" && e.details?.response_id != null ? byId.get(Number(e.details.response_id)) : undefined;
    if (r) used.add(r.id);
    items.push({ key: `e${i}`, at: e.created_at, who: e.actor_profile, title: label(e), body: r ? r.body : e.remarks, files: r?.files, extra: r?.expected_completion ? (r.kind === "extension_request" ? `${s.deputy.task.proposed}: ${date(r.expected_completion)}` : f(s.tasks.expected, { date: date(r.expected_completion) })) : undefined });
  });
  for (const r of task.responses) {
    if (!used.has(r.id)) items.push({ key: `r${r.id}`, at: r.created_at, who: r.profile, title: s.tasks.kinds[r.kind], body: r.body, files: r.files });
  }
  items.sort((a, b) => a.at.localeCompare(b.at));
  return (
    <Section testid="communication" title={title} icon={<MessagesSquare className="h-5 w-5" />}>
      <ol className="space-y-3">
        {items.map((m) => {
          const mayor = m.who === sender;
          return (
            <li key={m.key} data-testid="message" data-from={m.who} className={clsx("rounded-xl border p-3.5", mayor ? "border-brand-primary bg-brand-light" : "border-brand-border bg-white sm:ml-8")}>
              <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs">
                <span className="font-bold text-brand-strong">{s.profile.types[m.who]}</span>
                <span className="text-brand-muted">{dateTime(m.at)}</span>
              </p>
              <p className="mt-1 text-sm font-semibold text-brand-text">{m.title}</p>
              {m.body && <p className="mt-1 whitespace-pre-line text-sm text-brand-text">{m.body}</p>}
              {m.extra && <p className="mt-1 text-sm font-semibold text-brand-strong">{m.extra}</p>}
              {m.files && <Files files={m.files} />}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

export function DeputyTaskPage() {
  return <LeadershipTaskPage />;
}

type LeadershipOptions = {
  /** API path of the tasks addressed to this workspace. */
  api?: string;
  /** Base of the record pages inside this workspace. */
  records?: string;
  back?: { to: string; label: string };
  texts?: Partial<Record<"cannot" | "waiting" | "finished" | "submitted" | "communication" | "submit" | "respond", string>>;
  /** Shown on the left, under the actions (e.g. the Commissioner's linked departmental tasks). */
  extra?: (task: TaskDetail) => ReactNode;
};

/** A task addressed to this workspace by a higher office: read it, answer it in the same record. Sender, priority and due date stay the sender's. */
export function LeadershipTaskPage({ api: apiBase = `${DEPUTY}/tasks`, records = DEPUTY, back: backTo, texts = {}, extra }: LeadershipOptions) {
  const { s, t, f, ward, date, category } = useM();
  const { refreshBadges } = useMayor();
  const { reference = "" } = useParams();
  const path = `${apiBase}/${encodeURIComponent(reference)}`;
  const { data: task, error, loading, reload, setData } = useApi<TaskDetail>(path);
  const [sent, setSent] = useState(false);
  const { busy, run, note } = useAction();
  const x = { ...s.deputy.task, ...texts };
  const back = backTo ?? { to: `${DEPUTY}/tasks`, label: s.deputy.tasks.title };
  if (loading) return <Loading />;
  if (error !== null || !task) return <><PageTitle title={s.deputy.tasks.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const act = (action: string) => void run(async () => { setData(await api<TaskDetail>(`${path}/${action}`, { method: "POST" })); refreshBadges(); }, s.saved);
  const finished = ["completed", "closed", "cancelled"].includes(task.status);
  const canAck = !finished && !task.acknowledged_at;
  const canAccept = task.allowed.includes("accepted");
  const canStart = task.allowed.includes("in_progress") && task.status !== "in_progress";
  const c = task.complaint;
  return (
    <article data-testid="deputy-task" data-status={task.status} data-priority={task.priority}>
      <PageTitle back={back} title={task.title}><span className="flex flex-wrap items-center gap-1.5"><PriorityPill priority={task.priority} always />{task.overdue && <OverduePill />}<TaskStatusBadge status={task.status} /></span></PageTitle>
      <PlatformNote awaiting={task.allowed.length > 0} />
      <p className="mb-5 flex items-start gap-2 text-sm text-brand-muted" data-testid="deputy-cannot"><Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />{x.cannot}</p>
      {sent && <p role="status" data-testid="response-sent" className="mb-4 rounded-xl border border-brand-strong bg-brand-light p-3.5 text-sm font-semibold text-brand-strong">{x.submitted}</p>}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={x.instructions} icon={<ClipboardList className="h-5 w-5" />}>
            <p className="whitespace-pre-line text-brand-text" data-testid="task-text">{task.instructions}</p>
            {task.survey && (
              <div className="mt-4 rounded-xl bg-brand-light p-3.5 text-sm" data-testid="task-survey">
                <p className="font-bold">{s.tasks.objective}</p><p className="mt-0.5 whitespace-pre-line">{task.survey.objective}</p>
                <ol className="mt-2 list-inside list-decimal space-y-1">{task.survey.questions.map((q, i) => <li key={i}>{q}</li>)}</ol>
              </div>
            )}
            <Files files={task.files} />
            <div className="mt-4">
              <Facts rows={[
                [s.complaints.reference, <span key="r" className="font-mono">{task.reference}</span>],
                [s.deputy.tasks.category, s.tasks.types[task.request_type]],
                [s.tasks.priority, s.priorities[task.priority]],
                [s.tasks.due, task.due_date ? date(task.due_date) : s.tasks.noDue],
                [s.deputy.from[task.sender?.profile ?? "mayor"], task.sent_at ? date(task.sent_at) : "–"],
                [s.tasks.ward, ward(task.ward)],
              ]} />
            </div>
          </Section>
          <Section testid="deputy-actions" title={x.actions} icon={<Send className="h-5 w-5" />}>
            {(canAck || canAccept || canStart) && (
              <div className="mb-4 flex flex-wrap gap-2 border-b border-brand-border pb-4">
                {canAck && <button type="button" disabled={busy} data-testid="acknowledge" onClick={() => act("acknowledge")} className="btn-outline inline-flex min-h-11 items-center gap-2 disabled:opacity-60"><CheckCheck className="h-4 w-4" aria-hidden="true" />{x.acknowledge}</button>}
                {canAccept && <button type="button" disabled={busy} data-testid="accept" onClick={() => act("accept")} className="btn-outline inline-flex min-h-11 items-center gap-2 disabled:opacity-60"><ThumbsUp className="h-4 w-4" aria-hidden="true" />{x.accept}</button>}
                {canStart && <button type="button" disabled={busy} data-testid="start" onClick={() => act("start")} className="btn-outline inline-flex min-h-11 items-center gap-2 disabled:opacity-60"><PlayCircle className="h-4 w-4" aria-hidden="true" />{x.start}</button>}
              </div>
            )}
            {note}
            {task.pending_extension && <p data-testid="extension-pending" className="mb-4 rounded-xl border border-brand-strong bg-brand-light p-3 text-sm font-semibold text-brand-strong">{f(x.extensionPending, { date: task.pending_extension.requested_date ? date(task.pending_extension.requested_date) : "–" })}</p>}
            {task.allowed.length > 0 ? (
              <>
                <h3 className="mb-3 font-bold text-brand-text">{x.respond}</h3>
                <DeputyRespondForm key={task.responses.length} task={task} path={apiBase} submitLabel={texts.submit} onSaved={(next) => { setSent(true); setData(next); refreshBadges(); }} />
              </>
            ) : (
              <p className="flex items-start gap-2 text-sm text-brand-muted" data-testid="deputy-waiting"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{finished ? x.finished : (texts.waiting ?? x.waitingMayor)}</p>
            )}
          </Section>
          {extra?.(task)}
          <Communication task={task} title={x.communication} />
        </div>
        <div className="space-y-5">
          <Section title={s.deputy.tasks.ack}>
            <p data-testid="ack-state" data-acknowledged={Boolean(task.acknowledged_at)} className="text-sm font-semibold text-brand-strong">{task.acknowledged_at ? f(s.tasks.acknowledged, { date: date(task.acknowledged_at) }) : s.tasks.notAcknowledged}</p>
          </Section>
          {c && (
            <Section testid="deputy-matter" title={x.matter}>
              <div className="mb-3 flex flex-wrap items-center gap-2"><StatusBadge status={c.status} /><Link to={`${records}/complaints/${c.reference}`} className="font-mono text-xs font-semibold text-brand-strong hover:underline">{c.reference}</Link></div>
              <p className="font-bold">{c.title}</p><p className="mb-3 mt-1 whitespace-pre-line text-sm">{c.description}</p>
              <Facts rows={[[s.complaints.category, category("complaint", c.category)], [s.complaints.ward, ward(c.ward)], [s.complaints.location, c.location], [s.complaints.submitted, date(c.created_at)]]} />
              <div className="mt-3"><Photos photos={c.photos} alt={(n) => f(s.complaints.photo, { n })} /></div>
            </Section>
          )}
          {task.group && (
            <Section title={x.matter}>
              <p className="font-bold">{category("group", task.group.category)}</p><p className="text-sm text-brand-muted">{ward(task.group.ward)} · {task.group.location}</p>
              <ul className="mt-2 divide-y divide-brand-border text-sm">{task.group.complaints.map((v) => <li key={v.reference} className="py-2"><Link to={`${records}/complaints/${v.reference}`} className="block font-semibold hover:text-brand-strong">{v.title}</Link><span className="text-xs text-brand-muted">{v.location} · {t.myComplaints.statuses[v.status]}</span></li>)}</ul>
            </Section>
          )}
          {task.related && !c && !task.group && (
            <Section title={x.matter}>
              <p className="text-sm text-brand-muted">{s.tasks.relatedKinds[task.related.kind]}</p>
              <Link to={recordHref(task.related, records)} className="font-semibold text-brand-strong hover:underline">{task.related.title}</Link>
            </Section>
          )}
        </div>
      </div>
    </article>
  );
}

// ---------- submissions to the Mayor ----------

export function SubmissionCard({ x, mayor = false, base, children }: { x: Submission; mayor?: boolean; base?: string; children?: ReactNode }) {
  const { s, f, dateTime, ward, lang } = useM();
  const d = s.deputy.submit;
  return (
    <li data-testid={`submission-${x.id}`} data-status={x.status} className="rounded-xl border border-brand-border bg-white p-3.5">
      <p className="flex flex-wrap items-center gap-1.5">{mayor && <Tag strong>{s.notifications.submittedBy[x.sender]}</Tag>}<Tag strong>{d.kinds[x.kind]}</Tag><Tag>{x.status === "reviewed" ? f(d.reviewed, { date: dateTime(x.reviewed_at ?? x.created_at) }) : d.awaiting}</Tag></p>
      <Link to={recordHref(x.related, base ?? (mayor ? "/mayor" : DEPUTY))} className="mt-2 block text-sm font-semibold text-brand-strong hover:underline">{s.tasks.relatedKinds[x.related.kind]}: {lang === "mr" && x.related.title_mr ? x.related.title_mr : x.related.title}{x.related.kind !== "department" && <> · {ward(x.related.ward)}</>}</Link>
      <p className="mt-1 whitespace-pre-line text-sm text-brand-text">{x.body}</p>
      <p className="mt-1 text-xs text-brand-muted">{dateTime(x.created_at)}</p>
      {x.mayor_reply && <div className="mt-3 rounded-lg bg-brand-light p-3 text-sm" data-testid="mayor-reply"><p className="font-bold text-brand-strong">{d.reply}</p><p className="whitespace-pre-line">{x.mayor_reply}</p></div>}
      {children}
    </li>
  );
}

/** Sends one observation, recommendation or request about this record to the Mayor's workspace. It decides nothing. */
export function SubmitToMayor({ related, kinds, history, onSent, endpoint = `${DEPUTY}/submissions`, base }: { related: { kind: SubmissionRecordKind; ref: string }; kinds: SubmissionKind[]; history: Submission[]; onSent: () => void; endpoint?: string; base?: string }) {
  const { s } = useM();
  const d = s.deputy.submit;
  const [kind, setKind] = useState<SubmissionKind>(kinds[0]);
  const [body, setBody] = useState("");
  const { busy, run, note } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { await api<Submission>(endpoint, { method: "POST", json: { kind, related, body } }); setBody(""); onSent(); }, d.sent);
  };
  return (
    <Section testid="submit-to-mayor" title={d.title} icon={<Send className="h-5 w-5" />}>
      <p className="mb-3 text-sm text-brand-muted">{d.intro}</p>
      <form onSubmit={submit} className="space-y-3">
        <Select testid="submission-kind" label={d.kind} value={kind} onChange={(v) => setKind(v as SubmissionKind)} options={kinds.filter((k) => SUBMISSION_KINDS.includes(k)).map((k) => [k, d.kinds[k]])} />
        <Field label={d.body} hint={s.workspace.bodyHint}>{(id) => <textarea id={id} data-testid="submission-body" required minLength={10} maxLength={5000} rows={4} value={body} onChange={(e) => setBody(e.target.value)} className="form-input" />}</Field>
        <button type="submit" disabled={busy || body.trim().length < 10} data-testid="submission-send" className="btn-primary inline-flex min-h-11 items-center gap-2 disabled:opacity-60"><Send className="h-4 w-4" aria-hidden="true" />{d.send}</button>
        {note}
      </form>
      {history.length > 0 && (
        <div className="mt-5 border-t border-brand-border pt-4">
          <h3 className="mb-2 text-sm font-bold text-brand-text">{d.history}</h3>
          <ul className="space-y-2">{history.map((x) => <SubmissionCard key={x.id} x={x} base={base} />)}</ul>
        </div>
      )}
    </Section>
  );
}

export function DeputySubmissionsPage() {
  const { s } = useM();
  const filters = useFilters();
  const list = useApi<SubmissionList>(`${DEPUTY}/submissions?${filters.query([])}`);
  const d = list.data ?? list.last;
  const x = s.deputy.submissions;
  return (
    <div data-testid="deputy-submissions">
      <PageTitle back={{ to: DEPUTY, label: s.deputy.tabs.home }} title={x.title} intro={x.intro} />
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{x.empty}</Empty>}
      {d && <ul className="space-y-2.5">{d.items.map((v) => <SubmissionCard key={v.id} x={v} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

export function Muted({ children, icon = <Inbox className="h-4 w-4" /> }: { children: ReactNode; icon?: ReactNode }) {
  return <p className="flex items-center gap-2 text-sm text-brand-muted"><span aria-hidden="true" className="text-brand-primary">{icon}</span>{children}</p>;
}
