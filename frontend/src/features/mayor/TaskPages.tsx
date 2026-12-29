import { useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, ClipboardList, GitBranch, History, Info, MessageSquareReply, Plus, Search, Send, TrendingUp, Users } from "lucide-react";
import { api, COMPLAINT_CATEGORIES } from "~/lib/api";
import {
  MAYOR_TASK_TYPES, PRIORITIES, TASK_VIEWS, useApi, type DirectoryEntry, type LinkedTask, type Monitoring, type Prefill, type Priority, type RelatedRecord, type ResponseKind, type TaskDetail,
  type TaskEvent, type TaskList, type TaskType,
} from "./api";
import {
  Avatar, CARD, Empty, ErrorBox, Facts, Field, FILE_ACCEPT, Files, filesBody, Loading, OverduePill, PageTitle, Pager, PriorityPill, RecipientLine, SearchBox, Section, Select, SubTabs, Tag, taskHref,
  TaskItem, TaskStatusBadge, Timeline, useAction, useFilters, useM, useRecipientText, useWardOptions,
} from "./shared";

/** Said on every task page: what this is, and what it is not. */
export function PlatformNote({ awaiting = false }: { awaiting?: boolean }) {
  const { s } = useM();
  return (
    <div role="note" data-testid="platform-note" className="mb-5 flex items-start gap-3 rounded-xl border border-brand-border bg-white p-3.5 text-sm">
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
      <p><strong className="block text-brand-strong">{awaiting ? s.tasks.awaitingLabel : s.tasks.label}</strong><span className="text-brand-muted">{s.tasks.formal}</span></p>
    </div>
  );
}

export function recordHref(r: { kind: RelatedRecord["kind"] | "department" | "project"; ref: string }, base = "/mayor") {
  return {
    complaint: `${base}/complaints/${r.ref}`, idea: `${base}/ideas/${r.ref}`, issue: `${base}/jan-awaaz/${r.ref}`, group: `${base}/complaints/recurring/${r.ref}`,
    // Departments exist only in the Commissioner's workspace; fund projects are public pages.
    department: `/commissioner/departments/${r.ref}`, project: `/funds/projects/${r.ref}`,
  }[r.kind];
}

/** Where a sending workspace keeps its own tasks. The server applies the same rules (tasks.SENDER_RULES). */
export type SenderCfg = {
  /** API path of the sender's tasks. */
  api: string;
  /** Page path of the same tasks. */
  ui: string;
  /** Base of the record pages inside this workspace. */
  records: string;
  types: readonly TaskType[];
  recipients: string;
  /** Survey requests have their own address (Mayor only). */
  surveys?: string;
  /** Overdue tasks can be escalated one priority step (not offered to the Mayor). */
  escalate?: boolean;
};
export const MAYOR_SENDER: SenderCfg = { api: "/mayor/tasks", ui: "/mayor/tasks", records: "/mayor", types: MAYOR_TASK_TYPES, recipients: "/mayor/recipients", surveys: "/mayor/surveys" };

function Workload() {
  const { s, f, ward } = useM();
  const text = useRecipientText();
  const { data } = useApi<Monitoring>("/mayor/tasks/monitoring");
  if (!data || data.by_recipient.length === 0) return null;
  const counts = (x: { active: number; overdue: number }) => (
    <span className="ml-auto flex shrink-0 gap-1.5 text-xs font-semibold"><span className="text-brand-text">{f(s.tasks.activeN, { n: x.active })}</span>{x.overdue > 0 && <span className="text-alert">{f(s.tasks.overdueN, { n: x.overdue })}</span>}</span>
  );
  return (
    <Section testid="workload" title={s.tasks.monitoring} icon={<Users className="h-5 w-5" />}>
      <h3 className="text-sm font-bold text-brand-text">{s.tasks.byRecipient}</h3>
      <ul className="mt-1 divide-y divide-brand-border">
        {data.by_recipient.slice(0, 8).map((x) => (
          <li key={x.recipient.id}><Link to={`/mayor/tasks?recipient=${encodeURIComponent(x.recipient.id)}`} className="flex min-h-11 items-center gap-2 py-1.5 text-sm hover:text-brand-strong"><Avatar code={x.recipient.type === "department" ? "-" : x.recipient.code} className="h-8 w-8" /><span className="min-w-0 truncate font-semibold">{text.name(x.recipient)}</span>{counts(x)}</Link></li>
        ))}
      </ul>
      <h3 className="mt-4 text-sm font-bold text-brand-text">{s.tasks.byWard}</h3>
      <ul className="mt-1 divide-y divide-brand-border">
        {data.by_ward.slice(0, 8).map((x) => (
          <li key={x.ward ?? 0}><Link to={x.ward ? `/mayor/tasks?ward=${x.ward}` : "/mayor/tasks"} className="flex min-h-11 items-center gap-2 py-1.5 text-sm font-semibold hover:text-brand-strong">{ward(x.ward)}{counts(x)}</Link></li>
        ))}
      </ul>
    </Section>
  );
}

export function TasksPage() {
  const { s, t } = useM();
  const filters = useFilters();
  const { get, set, query } = filters;
  const wards = useWardOptions();
  const view = get("view");
  const list = useApi<TaskList>(`/mayor/tasks?${query(["q", "view", "ward", "recipient", "request_type", "category"])}`);
  const d = list.data ?? list.last;
  const viewHref = (v: string) => {
    const p = new URLSearchParams(filters.params);
    p.delete("page");
    if (v) p.set("view", v);
    else p.delete("view");
    return `?${p}`;
  };
  return (
    <div data-testid="tasks-page">
      <PageTitle title={s.tasks.title} intro={s.tasks.intro}>
        <Link to={taskHref("platform_task")} data-testid="new-task" className="btn-primary inline-flex min-h-11 items-center gap-2"><Plus className="h-5 w-5" aria-hidden="true" />{s.tasks.new}</Link>
      </PageTitle>
      <PlatformNote />
      <SubTabs label={s.tasks.title} items={["", ...TASK_VIEWS].map((v) => ({ id: `view-${v || "all"}`, to: viewHref(v), label: s.tasks.views[(v || "all") as keyof typeof s.tasks.views], active: view === v, count: d?.counts[(v || "all") as keyof TaskList["counts"]] }))} />
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className={clsx(CARD, "mb-4 grid gap-3 sm:grid-cols-3")}>
            <div className="sm:col-span-3"><SearchBox label={`${s.search}: ${s.tasks.taskTitle}`} value={get("q")} onChange={(q) => set({ q })} /></div>
            <Select label={s.tasks.type} any={s.all} value={get("request_type")} onChange={(v) => set({ request_type: v })} options={MAYOR_TASK_TYPES.map((x) => [x, s.tasks.types[x]])} />
            <Select label={s.complaints.ward} any={s.all} value={get("ward")} onChange={(v) => set({ ward: v })} options={wards} />
            <Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={COMPLAINT_CATEGORIES.map((c) => [c, t.complaint.categories[c]])} />
            {get("recipient") && <button type="button" onClick={() => set({ recipient: "" })} className="min-h-11 text-left text-sm font-semibold text-brand-strong hover:underline">{s.clear}</button>}
          </div>
          {list.loading && !d && <Loading />}
          {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
          {d?.items.length === 0 && <Empty>{s.tasks.empty}</Empty>}
          {d && d.items.length > 0 && <ul className={clsx("space-y-2.5", list.loading && "opacity-60")} data-testid="task-list">{d.items.map((x) => <TaskItem key={x.reference} task={x} />)}</ul>}
          {d && <Pager total={d.total} filters={filters} />}
        </div>
        <Workload />
      </div>
    </div>
  );
}

/** Searchable choice among the existing office-holders, corporators and departments. */
function RecipientPicker({ people, value, onChange, ward }: { people: DirectoryEntry[]; value: string; onChange: (id: string) => void; ward: number | null }) {
  const { s, f } = useM();
  const text = useRecipientText();
  const [q, setQ] = useState("");
  const selected = people.find((p) => p.id === value);
  const found = useMemo(() => {
    const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const hay = (p: DirectoryEntry) => ` ${p.name_en} ${p.name_mr} ${p.title_en ?? ""} ${p.title_mr ?? ""} ${p.ward ? `prabhag ${p.ward} प्रभाग ${p.ward} ` : ""}`.toLowerCase();
    return people.filter((p) => words.every((w) => (/^\d+$/.test(w) ? String(p.ward) === w : hay(p).includes(w))));
  }, [people, q]);
  const groups = (["office", "corporator", "department"] as const).map((type) => {
    const items = found.filter((p) => p.type === type);
    // Corporators of the target prabhag come first.
    if (type === "corporator" && ward !== null) items.sort((a, b) => Number(b.ward === ward) - Number(a.ward === ward));
    return { type, items };
  });
  return (
    <fieldset data-testid="recipient-picker" className="rounded-xl border border-brand-border p-3">
      <legend className="px-1 text-sm font-semibold text-brand-text">{s.tasks.recipient}</legend>
      {selected && (
        <div data-testid="recipient-selected" data-id={selected.id} className="mb-3 rounded-xl border-2 border-brand-strong bg-brand-light p-3">
          <RecipientLine recipient={selected} />
          {!selected.has_access && <p data-testid="recipient-no-access" className="mt-2 flex items-start gap-1.5 text-xs font-medium text-brand-strong"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />{s.tasks.noAccess}</p>}
        </div>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-primary" aria-hidden="true" />
        <input type="search" data-testid="recipient-search" aria-label={s.tasks.recipientSearch} placeholder={s.tasks.recipientSearch} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} className="form-input pl-11!" />
      </div>
      <p role="status" className="mt-1 text-xs text-brand-muted">{f(s.tasks.recipientCount, { n: found.length })}</p>
      <div className="mt-2 max-h-72 space-y-3 overflow-y-auto pr-1">
        {groups.map(({ type, items }) => items.length > 0 && (
          <div key={type}>
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-brand-muted">{s.tasks.recipientGroups[type]}</p>
            <ul className="space-y-1">
              {items.map((p) => (
                <li key={p.id}>
                  <label className={clsx("flex cursor-pointer items-center gap-3 rounded-lg border p-2 has-focus-visible:ring-2 has-focus-visible:ring-brand-primary", p.id === value ? "border-brand-strong bg-brand-light" : "border-transparent hover:bg-brand-background")}>
                    <input type="radio" name="recipient" value={p.id} checked={p.id === value} onChange={() => onChange(p.id)} className="h-4 w-4 shrink-0 accent-brand-strong" />
                    <Avatar code={p.type === "department" ? "-" : p.code} className="h-9 w-9" />
                    <span className="min-w-0 text-sm"><span className="block font-semibold text-brand-text">{text.name(p)}</span><span className="block text-xs text-brand-muted">{text.detail(p)}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-brand-muted">{s.tasks.noContacts}</p>
    </fieldset>
  );
}

type Edits = Partial<{ title: string; instructions: string; recipient: string; priority: Priority; ward: string; due: string; notes: string; objective: string; questions: string; evidence: boolean }>;

export function TaskFormPage() {
  return <SenderTaskForm cfg={MAYOR_SENDER} />;
}

/**
 * One form for every request. The server fills it in from the record; what the sender typed is never overwritten.
 * With `parent` (a leadership task addressed to this workspace), the request is created as a linked task of it
 * and sent at once: the leadership task itself is not changed.
 */
export function SenderTaskForm({ cfg, parent, intro }: { cfg: SenderCfg; parent?: { reference: string; title: string; back: string; related?: { kind: string; ref: string } | null }; intro?: string }) {
  const { s, lang } = useM();
  const filters = useFilters();
  const { get, set } = filters;
  const navigate = useNavigate();
  const wards = useWardOptions();
  const type = ((cfg.types as readonly string[]).includes(get("type")) ? get("type") : cfg.types[0]) as TaskType;
  // A linked task starts from the leadership task's own record, unless the address names another.
  const kind = get("kind") || parent?.related?.kind || "";
  const ref = get("ref") || parent?.related?.ref || "";
  const prefill = useApi<Prefill>(`${cfg.api}/prefill?${new URLSearchParams({ request_type: type, lang, ...(kind && ref ? { kind, ref } : {}) })}`);
  const people = useApi<DirectoryEntry[]>(cfg.recipients);
  const [edits, setEdits] = useState<Edits>({});
  const [files, setFiles] = useState<File[]>([]);
  const { busy, run, note } = useAction();
  const p = prefill.data ?? prefill.last;
  const back = parent ? { to: parent.back, label: parent.title } : { to: kind && ref ? recordHref({ kind: kind as RelatedRecord["kind"], ref }, cfg.records) : cfg.ui, label: s.back };
  const error = prefill.error ?? people.error;
  if (error !== null) return <><PageTitle title={s.tasks.new} back={back} /><ErrorBox error={error} onRetry={() => { prefill.reload(); people.reload(); }} /></>;
  if (!p || !people.data) return <Loading />;

  const edit = (e: Edits) => setEdits((prev) => ({ ...prev, ...e }));
  const wardValue = edits.ward ?? (p.ward ? String(p.ward) : "");
  // ?to=ward asks a corporator of the affected prabhag, ?to=commissioner the Commissioner, ?to=department:x that department.
  const to = get("to");
  const asked = to === "commissioner" ? "office:commissioner" : to === "ward" ? people.data.find((x) => x.type === "corporator" && x.ward === p.ward)?.id
    : people.data.find((x) => x.id === to)?.id;
  const recipient = edits.recipient ?? asked ?? p.recipient;
  const extra = get("variant") === "technical" ? s.ideas.technicalText : get("variant") === "cost" ? s.ideas.costText : "";
  const v = {
    title: edits.title ?? (p.title || parent?.title || ""),
    instructions: edits.instructions ?? (extra ? `${p.instructions}\n\n${extra}` : p.instructions),
    priority: edits.priority ?? p.priority,
    due: edits.due ?? p.due_date,
    objective: edits.objective ?? p.survey?.objective ?? "",
    questions: edits.questions ?? p.survey?.questions.join("\n") ?? "",
  };
  const isSurvey = type === "ward_survey_request";
  const questions = v.questions.split("\n").map((x) => x.trim()).filter(Boolean);

  const save = async (send: boolean) => {
    let created: TaskDetail | null = null;
    const ok = await run(async () => {
      const json = {
        request_type: type, title: v.title, instructions: v.instructions, recipient, priority: v.priority, due_date: v.due || null, ward: wardValue ? Number(wardValue) : null,
        notes: edits.notes || null, related: kind && ref ? { kind, ref } : null, survey: isSurvey ? { objective: v.objective, questions, evidence_required: edits.evidence ?? false } : null,
        // With files, the request stays a draft until they are stored, so the recipient never sees it incomplete.
        // A linked task is always sent at once (its files follow straight after).
        send: parent ? true : send && files.length === 0,
      };
      const address = parent ? `${cfg.api.replace(/\/tasks$/, "")}/leadership/tasks/${parent.reference}/delegate` : isSurvey && cfg.surveys ? cfg.surveys : cfg.api;
      created = await api<TaskDetail>(address, { method: "POST", json });
      if (files.length) {
        await api(`${cfg.api}/${created.reference}/files`, { method: "POST", body: filesBody(files) });
        if (send && !parent) await api(`${cfg.api}/${created.reference}/send`, { method: "POST" });
      }
    });
    const task = created as TaskDetail | null;
    // If only the files failed, the draft exists: open it instead of creating a second one.
    if (task) navigate(`${cfg.ui}/${task.reference}`, { replace: true, state: { problem: !ok } });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(true);
  };

  return (
    <form onSubmit={submit} data-testid="task-form" data-type={type} className="mx-auto max-w-4xl">
      <PageTitle back={back} title={s.tasks.types[type]} intro={intro ?? (p.related ? s.tasks.prefilled : undefined)} />
      <PlatformNote />
      <div className={clsx(CARD, "space-y-4", prefill.loading && "opacity-60")}>
        {parent && <p data-testid="parent-record" className="rounded-lg border border-brand-primary bg-brand-light px-3 py-2 text-sm"><GitBranch className="mr-1.5 inline h-4 w-4 text-brand-strong" aria-hidden="true" /><span className="font-mono font-semibold text-brand-strong">{parent.reference}</span> · {parent.title}</p>}
        {p.related && <p data-testid="related-record" className="rounded-lg bg-brand-light px-3 py-2 text-sm"><span className="font-semibold text-brand-strong">{s.tasks.relatedKinds[p.related.kind]}:</span> {p.related.title}</p>}
        <Select testid="task-type" label={s.tasks.type} value={type} onChange={(x) => set({ type: x, variant: "" })} options={cfg.types.map((x) => [x, s.tasks.types[x]])} />
        <Field label={s.tasks.taskTitle}>{(id) => <input id={id} data-testid="task-title" required minLength={5} maxLength={200} value={v.title} onChange={(e) => edit({ title: e.target.value })} className="form-input" />}</Field>
        <Field label={s.tasks.instructions}>{(id) => <textarea id={id} data-testid="task-instructions" required minLength={10} maxLength={5000} rows={8} value={v.instructions} onChange={(e) => edit({ instructions: e.target.value })} className="form-input" />}</Field>
        {isSurvey && (
          <fieldset className="space-y-3 rounded-xl border border-brand-border p-3" data-testid="survey-fields">
            <legend className="px-1 text-sm font-semibold">{s.tasks.survey}</legend>
            <Field label={s.tasks.objective}>{(id) => <textarea id={id} data-testid="survey-objective" required minLength={5} maxLength={1000} rows={2} value={v.objective} onChange={(e) => edit({ objective: e.target.value })} className="form-input" />}</Field>
            <Field label={s.tasks.questions}>{(id) => <textarea id={id} data-testid="survey-questions" required rows={5} value={v.questions} onChange={(e) => edit({ questions: e.target.value })} className="form-input" />}</Field>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={edits.evidence ?? false} onChange={(e) => edit({ evidence: e.target.checked })} className="h-5 w-5 accent-brand-strong" />{s.tasks.evidenceRequired}</label>
          </fieldset>
        )}
        <RecipientPicker people={people.data} value={recipient} onChange={(id) => edit({ recipient: id })} ward={wardValue ? Number(wardValue) : null} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Select testid="task-ward" label={s.tasks.ward} any={s.citywide} value={wardValue} onChange={(x) => edit({ ward: x })} options={wards} />
          <Select testid="task-priority" label={s.tasks.priority} value={v.priority} onChange={(x) => edit({ priority: x as Priority })} options={PRIORITIES.map((x) => [x, s.priorities[x]])} />
          <Field label={s.tasks.due}>{(id) => <input id={id} type="date" data-testid="task-due" value={v.due} onChange={(e) => edit({ due: e.target.value })} className="form-input py-2.5!" />}</Field>
        </div>
        <Field label={s.tasks.notes} hint={s.tasks.notesHint}>{(id) => <textarea id={id} data-testid="task-notes" rows={2} maxLength={2000} value={edits.notes ?? ""} onChange={(e) => edit({ notes: e.target.value })} className="form-input" />}</Field>
        <Field label={s.tasks.attachments} hint={s.tasks.attachHint}>{(id) => <input id={id} type="file" multiple accept={FILE_ACCEPT} data-testid="task-files" onChange={(e) => setFiles([...(e.target.files ?? [])])} className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-brand-light file:px-4 file:font-semibold file:text-brand-strong" />}</Field>
        <div className="flex flex-wrap gap-2 border-t border-brand-border pt-4">
          <button type="submit" disabled={busy || prefill.loading} data-testid="task-send" className="btn-primary inline-flex min-h-12 items-center gap-2 disabled:opacity-60"><Send className="h-4 w-4" aria-hidden="true" />{s.tasks.sendNow}</button>
          {!parent && <button type="button" disabled={busy || prefill.loading || v.title.trim().length < 5} data-testid="task-draft" onClick={() => void save(false)} className="btn-outline min-h-12 disabled:opacity-60">{s.tasks.saveDraft}</button>}
        </div>
        {note}
      </div>
    </form>
  );
}

/** Request, survey, responses and history: the same view for the Mayor and for the recipient. */
export function TaskBody({ task }: { task: TaskDetail }) {
  const { s, f, n, ward, date, dateTime } = useM();
  const x = s.tasks;
  return (
    <>
      <Section title={x.instructions} icon={<ClipboardList className="h-5 w-5" />}>
        <p className="whitespace-pre-line text-brand-text" data-testid="task-text">{task.instructions}</p>
        {task.survey && (
          <div className="mt-4 rounded-xl bg-brand-light p-3.5 text-sm" data-testid="task-survey">
            <p className="font-bold">{x.objective}</p><p className="mt-0.5 whitespace-pre-line">{task.survey.objective}</p>
            <ol className="mt-2 list-inside list-decimal space-y-1">{task.survey.questions.map((q, i) => <li key={i}>{q}</li>)}</ol>
            {task.survey.evidence_required && <p className="mt-2 font-semibold text-brand-strong">{x.evidenceRequired}</p>}
          </div>
        )}
        <Files files={task.files} />
        <div className="mt-4">
          <Facts rows={[[x.type, x.types[task.request_type]], [x.ward, ward(task.ward)], [x.due, task.due_date ? date(task.due_date) : x.noDue], [x.priority, s.priorities[task.priority]]]} />
        </div>
      </Section>
      <Section testid="responses" title={x.responses} icon={<MessageSquareReply className="h-5 w-5" />}>
        {task.responses.length === 0 && <p className="text-sm text-brand-muted">{x.noResponses}</p>}
        <ul className="space-y-3">
          {task.responses.map((r) => (
            <li key={r.id} data-testid="response" data-kind={r.kind} className="rounded-xl border border-brand-border bg-brand-background p-3.5">
              <p className="flex flex-wrap items-center gap-1.5"><Tag strong>{x.kinds[r.kind]}</Tag>{r.is_demo && <Tag>{x.demoResponse}</Tag>}</p>
              <p className="mt-2 whitespace-pre-line text-brand-text">{r.body}</p>
              {r.answers && <dl className="mt-3 space-y-2 text-sm">{r.answers.map((a, i) => <div key={i}><dt className="font-semibold">{n(i + 1)}. {a.question}</dt><dd className="whitespace-pre-line text-brand-text">{a.answer}</dd></div>)}</dl>}
              {r.expected_completion && <p className="mt-2 text-sm font-semibold text-brand-strong">{f(x.expected, { date: date(r.expected_completion) })}</p>}
              <Files files={r.files} />
              <p className="mt-2 text-xs text-brand-muted">{f(x.by, { who: s.profile.types[r.profile], date: dateTime(r.created_at) })}</p>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** One line for each kind of history entry, in the reader's language. */
export function useEventTitle() {
  const { s, f, date } = useM();
  const x = s.tasks;
  return (e: TaskEvent) => {
    const d = e.details ?? {};
    if (e.kind === "attachment") return x.eventAttachment;
    if (e.kind === "acknowledged") return x.eventAcknowledged;
    if (e.kind === "note") return e.actor_profile === "mayor" ? x.eventNote : x.eventNoteOther;
    if (e.kind === "delegated") return f(x.eventDelegated, { child: String(d.child ?? "") });
    if (e.kind === "escalated") return f(x.eventEscalated, { from: s.priorities[d.from as Priority], to: s.priorities[d.to as Priority] });
    if (e.kind === "priority") return f(x.eventPriority, { from: s.priorities[d.from as Priority], to: s.priorities[d.to as Priority] });
    if (e.kind === "extension") return d.decision === "approved" ? f(x.eventExtension.approved, { date: date(String(d.to)) }) : x.eventExtension.declined;
    if (e.kind === "response" && d.kind) {
      const said = f(x.eventResponse, { kind: x.kinds[d.kind as ResponseKind] });
      return e.to_status && e.to_status !== e.from_status ? `${said} · ${x.statuses[e.to_status]}` : said;
    }
    return e.to_status ? x.statuses[e.to_status] : x.eventCreated;
  };
}

export function TaskHistory({ task, title }: { task: TaskDetail; title?: string }) {
  const { s, f, dateTime } = useM();
  const x = s.tasks;
  const label = useEventTitle();
  return (
    <Section testid="task-history" title={title ?? x.history} icon={<History className="h-5 w-5" />}>
      <Timeline items={task.events.map((e, i) => ({ key: i, title: label(e), meta: f(x.by, { who: s.profile.types[e.actor_profile], date: dateTime(e.created_at) }), note: e.remarks }))} />
    </Section>
  );
}

/** The Mayor's own decisions on a sent task: priority, a further instruction, an extension request. */
function MayorTaskControls({ task, path, onSaved }: { task: TaskDetail; path: string; onSaved: (t: TaskDetail) => void }) {
  const { s, f, date } = useM();
  const x = s.tasks;
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [instruction, setInstruction] = useState("");
  const ext = task.pending_extension;
  const [newDue, setNewDue] = useState(ext?.requested_date ?? "");
  const [decision, setDecision] = useState("");
  const { busy, run, note } = useAction();
  const post = (action: string, json: object, reset: () => void) => void run(async () => { onSaved(await api<TaskDetail>(`${path}/${action}`, { method: "POST", json })); reset(); }, s.saved);
  if (["completed", "closed", "cancelled"].includes(task.status)) return null;
  const sent = task.status !== "draft";
  return (
    <Section testid="mayor-task-controls" title={x.changePriority}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-56"><Select testid="task-priority" label={x.priority} value={priority} onChange={(v) => setPriority(v as Priority)} options={PRIORITIES.map((p) => [p, s.priorities[p]])} /></div>
        <button type="button" data-testid="save-priority" disabled={busy || priority === task.priority} onClick={() => post("priority", { priority }, () => undefined)} className="btn-outline min-h-11 disabled:opacity-50">{x.savePriority}</button>
      </div>
      {sent && (
        <div className="mt-4 border-t border-brand-border pt-4">
          <Field label={x.instruction} hint={x.instructionHint}>{(id) => <textarea id={id} data-testid="instruction-text" rows={3} maxLength={2000} value={instruction} onChange={(e) => setInstruction(e.target.value)} className="form-input" />}</Field>
          <button type="button" data-testid="send-instruction" disabled={busy || instruction.trim().length < 5} onClick={() => post("instruction", { remarks: instruction }, () => setInstruction(""))} className="btn-outline mt-2 min-h-11 disabled:opacity-50">{x.sendInstruction}</button>
        </div>
      )}
      {ext && (
        <div data-testid="extension-request" className="mt-4 rounded-xl border border-brand-strong bg-brand-light p-3.5">
          <p className="font-bold text-brand-strong">{f(x.extensionAsked, { date: ext.requested_date ? date(ext.requested_date) : "–" })}</p>
          <p className="mt-1 whitespace-pre-line text-sm text-brand-text">{ext.reason}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label={x.newDue}>{(id) => <input id={id} type="date" data-testid="extension-due" value={newDue} onChange={(e) => setNewDue(e.target.value)} className="form-input py-2.5!" />}</Field>
            <Field label={x.remarks} hint={x.remarksNeeded}>{(id) => <input id={id} data-testid="extension-remarks" maxLength={2000} value={decision} onChange={(e) => setDecision(e.target.value)} className="form-input py-2.5!" />}</Field>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" data-testid="approve-extension" disabled={busy || decision.trim().length < 5} onClick={() => post("extension", { approve: true, due_date: newDue || null, remarks: decision }, () => setDecision(""))} className="btn-primary min-h-11 disabled:opacity-50">{x.approveExtension}</button>
            <button type="button" data-testid="decline-extension" disabled={busy || decision.trim().length < 5} onClick={() => post("extension", { approve: false, remarks: decision }, () => setDecision(""))} className="btn-outline min-h-11 disabled:opacity-50">{x.declineExtension}</button>
          </div>
        </div>
      )}
      {note}
    </Section>
  );
}

/** Departmental tasks created to carry a task out: their progress, never their files. */
export function LinkedTasks({ items, base, title, empty }: { items: LinkedTask[]; base?: string; title: string; empty?: string }) {
  const { s, f, date } = useM();
  const text = useRecipientText();
  if (items.length === 0 && !empty) return null;
  return (
    <Section testid="linked-tasks" title={title} icon={<GitBranch className="h-5 w-5" />}>
      {items.length === 0 ? <p className="text-sm text-brand-muted">{empty}</p> : (
        <ul className="space-y-2">
          {items.map((c) => {
            const body = (
              <>
                <span className="flex flex-wrap items-center gap-1.5"><PriorityPill priority={c.priority} />{c.overdue && <OverduePill />}<TaskStatusBadge status={c.status} /><Tag>{s.tasks.types[c.request_type]}</Tag></span>
                <span className="mt-1.5 block font-semibold text-brand-text">{c.title}</span>
                <span className="mt-0.5 block text-xs text-brand-muted"><span className="font-mono">{c.reference}</span> · {text.name(c.recipient)} · {c.due_date ? f(s.tasks.dueOn, { date: date(c.due_date) }) : s.tasks.noDue}</span>
                {c.latest_response && <span className="mt-0.5 block text-xs font-semibold text-brand-strong">{f(s.tasks.eventResponse, { kind: s.tasks.kinds[c.latest_response.kind] })} · {date(c.latest_response.created_at)}</span>}
              </>
            );
            return (
              <li key={c.reference} data-testid={`linked-${c.reference}`} data-status={c.status}>
                {base ? <Link to={`${base}/${c.reference}`} className="block rounded-xl border border-brand-border bg-white p-3 hover:border-brand-primary">{body}</Link> : <div className="rounded-xl border border-brand-border bg-white p-3">{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

export function TaskPage() {
  return <SenderTaskPage cfg={MAYOR_SENDER} />;
}

/** The sender's view of one of its own tasks (Mayor, Deputy Mayor or Commissioner). */
export function SenderTaskPage({ cfg, linkedTitle, linkedBase, parentHref }: { cfg: SenderCfg; linkedTitle?: string; linkedBase?: string; parentHref?: (ref: string) => string }) {
  const { s, f, dateTime } = useM();
  const { reference = "" } = useParams();
  const problem = (useLocation().state as { problem?: boolean } | null)?.problem;
  const path = `${cfg.api}/${encodeURIComponent(reference)}`;
  const { data: task, error, loading, reload, setData } = useApi<TaskDetail>(path);
  const [remarks, setRemarks] = useState("");
  const { busy, run, note } = useAction();
  const x = s.tasks;
  const back = { to: cfg.ui, label: x.title };
  if (loading) return <Loading />;
  if (error !== null || !task) return <><PageTitle title={x.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const act = (action: string, json?: object) =>
    run(async () => {
      setData(await api<TaskDetail>(`${path}/${action}`, { method: "POST", ...(json ? { json } : {}) }));
      setRemarks("");
    }, s.saved);
  const can = (st: TaskDetail["status"]) => task.allowed.includes(st);
  const short = remarks.trim().length < 5;
  const awaiting = ["created", "awaiting_response", "accepted", "in_progress"].includes(task.status);
  return (
    <article data-testid="task-detail" data-status={task.status}>
      <PageTitle back={back} title={task.title}><span className="flex flex-wrap items-center gap-1.5"><PriorityPill priority={task.priority} />{task.overdue && <OverduePill />}<TaskStatusBadge status={task.status} /></span></PageTitle>
      <PlatformNote awaiting={awaiting} />
      {problem && task.status === "draft" && <p role="alert" className="mb-4 rounded-xl border border-alert-border bg-alert-light p-3 text-sm font-semibold text-alert">{x.filesFailed}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <TaskBody task={task} />
          {task.allowed.length > 0 && (
            <Section testid="task-actions" title={s.complaints.actions}>
              {!can("created") && <Field label={x.remarks} hint={x.remarksNeeded}>{(id) => <textarea id={id} data-testid="task-remarks" rows={3} maxLength={2000} value={remarks} onChange={(e) => setRemarks(e.target.value)} className="form-input" />}</Field>}
              <div className="mt-3 flex flex-wrap gap-2">
                {can("created") && <button type="button" disabled={busy} data-testid="do-send" onClick={() => void act("send")} className="btn-primary min-h-11 disabled:opacity-50">{x.sendDraft}</button>}
                {can("completed") && <button type="button" disabled={busy} data-testid="do-complete" onClick={() => void act("complete", { remarks: remarks || null })} className="btn-primary inline-flex min-h-11 items-center gap-2 disabled:opacity-50"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{x.complete}</button>}
                {can("awaiting_response") && <button type="button" disabled={busy || short} data-testid="do-ask-again" onClick={() => void act("request-response", { remarks })} className="btn-outline min-h-11 disabled:opacity-50">{task.status === "info_requested" ? x.answer : x.askAgain}</button>}
                {can("closed") && <button type="button" disabled={busy} data-testid="do-close" onClick={() => void act("close", { remarks: remarks || null })} className="btn-outline min-h-11 disabled:opacity-50">{x.close}</button>}
                {can("cancelled") && !can("created") && <button type="button" disabled={busy || short} data-testid="do-cancel" onClick={() => void act("cancel", { remarks })} className="min-h-11 rounded-md px-3 font-semibold text-alert hover:underline disabled:opacity-50">{x.cancelTask}</button>}
                {cfg.escalate && task.overdue && <button type="button" disabled={busy || short || task.priority === "urgent"} data-testid="do-escalate" onClick={() => void act("escalate", { remarks })} className="inline-flex min-h-11 items-center gap-1.5 rounded-md border-2 border-alert px-3 font-semibold text-alert hover:bg-alert-light disabled:opacity-50"><TrendingUp className="h-4 w-4" aria-hidden="true" />{x.escalate}</button>}
              </div>
              {note}
            </Section>
          )}
          <MayorTaskControls key={`${task.priority}-${task.events.length}`} task={task} path={path} onSaved={setData} />
          <LinkedTasks items={task.children} base={linkedBase} title={linkedTitle ?? x.linked} />
        </div>
        <div className="space-y-5">
          <Section title={x.recipient}>
            <RecipientLine recipient={task.recipient} />
            {task.sent_at && <p data-testid="ack-state" data-acknowledged={Boolean(task.acknowledged_at)} className="mt-3 text-xs font-semibold text-brand-strong">{task.acknowledged_at ? f(x.acknowledged, { date: dateTime(task.acknowledged_at) }) : x.notAcknowledged}</p>}
            {!task.recipient_has_access && <p data-testid="no-access" className="mt-3 flex items-start gap-1.5 text-xs font-medium text-brand-strong"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />{x.noAccess}</p>}
          </Section>
          {task.parent && (
            <Section testid="task-parent" title={x.parent}>
              <p className="text-sm"><span className="block text-brand-muted">{s.profile.types[task.parent.sender.profile]}</span>
                {parentHref ? <Link to={parentHref(task.parent.reference)} className="font-semibold text-brand-strong hover:underline">{task.parent.title}</Link> : <span className="font-semibold">{task.parent.title}</span>}
                <span className="block font-mono text-xs text-brand-muted">{task.parent.reference}</span></p>
            </Section>
          )}
          {task.related && <Section title={x.related}><p className="text-sm"><span className="block text-brand-muted">{x.relatedKinds[task.related.kind]}</span><Link data-testid="task-related" to={recordHref(task.related, cfg.records)} className="font-semibold text-brand-strong hover:underline">{task.related.title}</Link></p></Section>}
          {task.notes && <Section title={x.notes}><p className="whitespace-pre-line text-sm">{task.notes}</p><p className="mt-1 text-xs text-brand-muted">{x.notesHint}</p></Section>}
          <TaskHistory task={task} />
          <p className="text-xs text-brand-muted"><span className="font-mono">{task.reference}</span></p>
        </div>
      </div>
    </article>
  );
}
