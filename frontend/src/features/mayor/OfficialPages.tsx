import { useState, type FormEvent } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Info, Megaphone, Send } from "lucide-react";
import { StatusBadge } from "~/features/complaints/shared";
import { api } from "~/lib/api";
import { useApi, type ResponseKind, type TaskDetail, type TaskList, type WorkspaceOverview } from "./api";
import { AnnouncementCard } from "./AnnouncementsPage";
import { PlatformNote, TaskBody, TaskHistory } from "./TaskPages";
import { Empty, ErrorBox, Facts, Field, FILE_ACCEPT, filesBody, Loading, OverduePill, PageTitle, Photos, PriorityPill, Section, Select, SubTabs, TaskItem, TaskStatusBadge, useAction, useM } from "./shared";

const VIEWS = ["", "pending", "overdue", "submitted", "completed"] as const;

/** Inbox of an official who receives requests: only requests addressed to this profile are returned by the server. */
export function OfficialHomePage() {
  const { s } = useM();
  const view = useSearchParams()[0].get("view") ?? "";
  const overview = useApi<WorkspaceOverview>("/workspace/overview");
  const list = useApi<TaskList>(`/workspace/tasks${view ? `?view=${encodeURIComponent(view)}` : ""}`);
  const counts = overview.data?.counts;
  return (
    <div className="space-y-5" data-testid="official-home">
      <PageTitle title={s.workspace.title} intro={s.workspace.intro} />
      {overview.data && overview.data.announcements.length > 0 && (
        <Section testid="official-announcements" title={s.announcements.title} icon={<Megaphone className="h-5 w-5" />}><ul className="space-y-3">{overview.data.announcements.map((a) => <AnnouncementCard key={a.id} a={a} />)}</ul></Section>
      )}
      <section aria-label={s.workspace.inbox}>
        <SubTabs label={s.workspace.inbox} items={VIEWS.map((v) => ({ id: `inbox-${v || "all"}`, to: v ? `?view=${v}` : "/official", label: s.tasks.views[v || "all"], active: view === v, count: counts?.[v || "all"] }))} />
        {list.loading && <Loading />}
        {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
        {list.data?.items.length === 0 && <Empty>{s.workspace.empty}</Empty>}
        {list.data && <ul className="space-y-2.5">{list.data.items.map((x) => <TaskItem key={x.reference} task={x} base="/official/tasks" />)}</ul>}
      </section>
    </div>
  );
}

function RespondForm({ task, onSaved }: { task: TaskDetail; onSaved: (t: TaskDetail) => void }) {
  const { s, n } = useM();
  const x = s.workspace;
  const survey = task.survey;
  const kinds: ResponseKind[] = survey ? ["survey_response", "progress_update", "information_request"] : ["explanation", "progress_update", "completion_report", "information_request"];
  const [kind, setKind] = useState<ResponseKind>(kinds[0]);
  const [body, setBody] = useState("");
  const [expected, setExpected] = useState("");
  const [answers, setAnswers] = useState<string[]>(() => survey?.questions.map(() => "") ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const { busy, run, note } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fields: Record<string, string> = { kind, body, ...(expected ? { expected_completion: expected } : {}), ...(kind === "survey_response" ? { answers: JSON.stringify(answers) } : {}) };
    void run(async () => onSaved(await api<TaskDetail>(`/workspace/tasks/${task.reference}/respond`, { method: "POST", body: filesBody(files, fields) })));
  };
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="respond-form">
      <Select testid="respond-kind" label={x.responseType} value={kind} onChange={(v) => setKind(v as ResponseKind)} options={kinds.map((k) => [k, s.tasks.kinds[k]])} />
      {kind === "survey_response" && survey?.questions.map((q, i) => (
        <Field key={i} label={`${n(i + 1)}. ${q}`}>{(id) => <textarea id={id} data-testid="survey-answer" required maxLength={2000} rows={2} value={answers[i]} onChange={(e) => setAnswers(answers.map((a, k) => (k === i ? e.target.value : a)))} className="form-input" />}</Field>
      ))}
      <Field label={x.body} hint={x.bodyHint}>{(id) => <textarea id={id} data-testid="respond-body" required minLength={10} maxLength={5000} rows={5} value={body} onChange={(e) => setBody(e.target.value)} className="form-input" />}</Field>
      <Field label={x.expected}>{(id) => <input id={id} type="date" value={expected} onChange={(e) => setExpected(e.target.value)} className="form-input py-2.5!" />}</Field>
      <Field label={x.files} hint={kind === "completion_report" || (kind === "survey_response" && survey?.evidence_required) ? x.evidence : s.tasks.attachHint}>
        {(id) => <input id={id} type="file" multiple accept={FILE_ACCEPT} data-testid="respond-files" required={kind === "completion_report" || (kind === "survey_response" && survey?.evidence_required)} onChange={(e) => setFiles([...(e.target.files ?? [])])} className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-brand-light file:px-4 file:font-semibold file:text-brand-strong" />}
      </Field>
      <button type="submit" disabled={busy} data-testid="respond-submit" className="btn-primary inline-flex min-h-12 items-center gap-2 disabled:opacity-60"><Send className="h-4 w-4" aria-hidden="true" />{x.submit}</button>
      {note}
    </form>
  );
}

export function OfficialTaskPage() {
  const { s, t, f, ward, date, category } = useM();
  const { reference = "" } = useParams();
  const path = `/workspace/tasks/${encodeURIComponent(reference)}`;
  const { data: task, error, loading, reload, setData } = useApi<TaskDetail>(path);
  const [sent, setSent] = useState(false);
  const { busy, run, note } = useAction();
  const x = s.workspace;
  const back = { to: "/official", label: x.title };
  if (loading) return <Loading />;
  if (error !== null || !task) return <><PageTitle title={x.title} back={back} /><ErrorBox error={error} onRetry={reload} /></>;
  const c = task.complaint;
  return (
    <article data-testid="official-task" data-status={task.status}>
      <PageTitle back={back} title={task.title}><span className="flex flex-wrap items-center gap-1.5"><PriorityPill priority={task.priority} />{task.overdue && <OverduePill />}<TaskStatusBadge status={task.status} /></span></PageTitle>
      <PlatformNote awaiting={task.allowed.length > 0} />
      {sent && <p role="status" data-testid="response-sent" className="mb-4 rounded-xl border border-brand-strong bg-brand-light p-3.5 text-sm font-semibold text-brand-strong">{x.submitted}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <TaskBody task={task} />
          {task.allowed.length > 0 ? (
            <Section title={x.respond} icon={<Send className="h-5 w-5" />}>
              {task.allowed.includes("accepted") && <div className="mb-4 border-b border-brand-border pb-4"><button type="button" disabled={busy} data-testid="accept" onClick={() => void run(async () => setData(await api<TaskDetail>(`${path}/accept`, { method: "POST" })), s.saved)} className="btn-outline min-h-11 disabled:opacity-60">{x.accept}</button>{note}</div>}
              <RespondForm key={task.responses.length} task={task} onSaved={(next) => { setSent(true); setData(next); }} />
            </Section>
          ) : (
            <p className="flex items-start gap-2 text-sm text-brand-muted"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{x.closed}</p>
          )}
        </div>
        <div className="space-y-5">
          {c && (
            <Section testid="official-matter" title={x.matter}>
              <div className="mb-3 flex flex-wrap items-center gap-2"><StatusBadge status={c.status} /><span className="font-mono text-xs text-brand-muted">{c.reference}</span></div>
              <p className="font-bold">{c.title}</p><p className="mb-3 mt-1 whitespace-pre-line text-sm">{c.description}</p>
              <Facts rows={[[s.complaints.category, category("complaint", c.category)], [s.complaints.ward, ward(c.ward)], [s.complaints.location, c.location], [s.complaints.submitted, date(c.created_at)]]} />
              <div className="mt-3"><Photos photos={c.photos} alt={(n) => f(s.complaints.photo, { n })} /></div>
            </Section>
          )}
          {task.group && (
            <Section title={x.matter}>
              <p className="font-bold">{category("group", task.group.category)}</p><p className="text-sm text-brand-muted">{ward(task.group.ward)} · {task.group.location}</p>
              <ul className="mt-2 divide-y divide-brand-border text-sm">{task.group.complaints.map((v) => <li key={v.reference} className="py-2"><span className="block font-semibold">{v.title}</span><span className="text-xs text-brand-muted">{v.location} · {t.myComplaints.statuses[v.status]}</span></li>)}</ul>
            </Section>
          )}
          {task.related && !c && !task.group && <Section title={x.matter}><p className="text-sm text-brand-muted">{s.tasks.relatedKinds[task.related.kind]}</p><p className="font-semibold">{task.related.title}</p></Section>}
          <TaskHistory task={task} />
        </div>
      </div>
    </article>
  );
}
