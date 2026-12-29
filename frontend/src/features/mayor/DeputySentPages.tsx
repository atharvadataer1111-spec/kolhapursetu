/** The Deputy Mayor's requests to the Commissioner's office: the sender's side of those tasks. The server allows only that recipient. */
import { Link } from "react-router-dom";
import clsx from "clsx";
import { Plus } from "lucide-react";
import { DEPUTY_TASK_TYPES, TASK_VIEWS, useApi, type TaskList } from "./api";
import { useCommissionerStrings } from "./commissionerStrings";
import { DEPUTY, HierarchyNote } from "./DeputyPages";
import { PlatformNote, SenderTaskForm, SenderTaskPage, type SenderCfg } from "./TaskPages";
import { CARD, Empty, ErrorBox, Loading, PageTitle, Pager, SearchBox, SubTabs, TaskItem, useFilters, useM } from "./shared";

export const DEPUTY_SENDER: SenderCfg = {
  api: `${DEPUTY}/sent/tasks`, ui: `${DEPUTY}/sent`, records: DEPUTY, types: DEPUTY_TASK_TYPES, recipients: `${DEPUTY}/sent/recipients`, escalate: true,
};

export function DeputySentPage() {
  const { s } = useM();
  const c = useCommissionerStrings();
  const filters = useFilters();
  const { get, set, query } = filters;
  const view = get("view");
  const list = useApi<TaskList>(`${DEPUTY}/sent/tasks?${query(["view", "q"])}`);
  const d = list.data ?? list.last;
  const viewHref = (v: string) => (v ? `?view=${v}` : `${DEPUTY}/sent`);
  return (
    <div data-testid="deputy-sent">
      <PageTitle back={{ to: `${DEPUTY}/tasks`, label: s.deputy.tasks.title }} title={c.deputySent.title} intro={c.deputySent.intro}>
        <Link to={`${DEPUTY}/sent/new`} data-testid="new-request" className="btn-primary inline-flex min-h-11 items-center gap-2"><Plus className="h-5 w-5" aria-hidden="true" />{c.deputySent.new}</Link>
      </PageTitle>
      <HierarchyNote />
      <PlatformNote />
      <SubTabs label={c.deputySent.title} items={["", ...TASK_VIEWS].map((v) => ({ id: `view-${v || "all"}`, to: viewHref(v), label: s.tasks.views[(v || "all") as keyof typeof s.tasks.views], active: view === v, count: d?.counts[(v || "all") as keyof TaskList["counts"]] }))} />
      <div className={clsx(CARD, "mb-4")}><SearchBox label={`${s.search}: ${s.tasks.taskTitle}`} value={get("q")} onChange={(q) => set({ q })} /></div>
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{c.deputySent.empty}</Empty>}
      {d && d.items.length > 0 && <ul className={clsx("space-y-2.5", list.loading && "opacity-60")} data-testid="sent-list">{d.items.map((x) => <TaskItem key={x.reference} task={x} base={`${DEPUTY}/sent`} />)}</ul>}
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}

export function DeputySentFormPage() {
  const c = useCommissionerStrings();
  return <SenderTaskForm cfg={DEPUTY_SENDER} intro={c.deputySent.intro} />;
}

/** The Deputy Mayor sees the Commissioner's linked departmental tasks only as progress: they are the Commissioner's records. */
export function DeputySentTaskPage() {
  const c = useCommissionerStrings();
  return <SenderTaskPage cfg={DEPUTY_SENDER} linkedTitle={c.deputySent.linked} />;
}
