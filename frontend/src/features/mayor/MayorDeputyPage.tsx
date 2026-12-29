import { useState } from "react";
import { ClipboardList, Send } from "lucide-react";
import { api } from "~/lib/api";
import { useApi, type Submission, type SubmissionList } from "./api";
import { SubmissionCard } from "./DeputyPages";
import { ActionLink, Empty, ErrorBox, Field, Loading, PageTitle, Pager, SubTabs, taskHref, useAction, useFilters, useM } from "./shared";

function ReplyForm({ x, onSaved }: { x: Submission; onSaved: () => void }) {
  const { s } = useM();
  const d = s.deputy.mayor;
  const [reply, setReply] = useState("");
  const { busy, run, note } = useAction();
  const type = x.kind === "feasibility_request" ? "feasibility_assessment" : "platform_task";
  return (
    <div className="mt-3 border-t border-brand-border pt-3">
      <Field label={d.reply} hint={s.tasks.remarksNeeded}>{(id) => <textarea id={id} data-testid="submission-reply" rows={3} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} className="form-input" />}</Field>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" data-testid="submission-reply-send" disabled={busy || reply.trim().length < 5} onClick={() => void run(async () => { await api(`/mayor/deputy-submissions/${x.id}/review`, { method: "POST", json: { reply } }); onSaved(); }, s.saved)} className="btn-primary inline-flex min-h-11 items-center gap-2 disabled:opacity-50"><Send className="h-4 w-4" aria-hidden="true" />{d.send}</button>
        <ActionLink testid="submission-task" to={taskHref(type, x.related.kind, x.related.ref)} icon={<ClipboardList className="h-4 w-4 text-brand-primary" aria-hidden="true" />}>{d.createTask}</ActionLink>
      </div>
      {note}
    </div>
  );
}

/** What the Deputy Mayor sent to the Mayor. Replying records the Mayor's answer; follow-up goes through a task. */
export function MayorDeputySubmissionsPage() {
  const { s } = useM();
  const filters = useFilters();
  const { get, query } = filters;
  const status = get("status");
  const list = useApi<SubmissionList>(`/mayor/deputy-submissions?${query(["status"])}`);
  const d = list.data ?? list.last;
  const x = s.deputy.mayor;
  return (
    <div data-testid="mayor-deputy-submissions">
      <PageTitle back={{ to: "/mayor", label: s.tabs.home }} title={x.title} intro={x.intro} />
      <SubTabs label={x.title} items={[
        { id: "all", to: "/mayor/deputy-submissions", label: s.all, active: !status },
        { id: "submitted", to: "?status=submitted", label: x.pending, active: status === "submitted", count: d?.pending },
        { id: "reviewed", to: "?status=reviewed", label: x.reviewed, active: status === "reviewed" },
      ]} />
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{x.empty}</Empty>}
      {d && (
        <ul className="space-y-2.5">
          {d.items.map((v) => (
            <SubmissionCard key={v.id} x={v} mayor>{v.status === "submitted" && <ReplyForm x={v} onSaved={list.reload} />}</SubmissionCard>
          ))}
        </ul>
      )}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}
