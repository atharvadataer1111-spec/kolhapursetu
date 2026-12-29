import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { CheckCheck, ChevronRight } from "lucide-react";
import { api } from "~/lib/api";
import { COMMISSIONER_NOTIFICATION_CATEGORIES, DEPUTY_NOTIFICATION_CATEGORIES, NOTIFICATION_CATEGORIES, useApi, type MayorNotification, type NotificationList, type SubmissionKind, type TaskStatus } from "./api";
import { CARD, Empty, ErrorBox, Loading, PageTitle, Pager, PriorityPill, Select, useAction, useBase, useFilters, useM, useMayor } from "./shared";

/** The category label. A task or submission also names who sent it, so a Mayor task never reads as a Deputy Mayor one. */
export function useNotificationLabel() {
  const { s } = useM();
  const x = s.notifications;
  return (i: MayorNotification) => {
    const sender = i.params.sender;
    if (i.category === "task_assigned" && (sender === "deputy_mayor" || sender === "commissioner")) return x.assignedBy[sender];
    if (i.category === "deputy_submission" && (sender === "deputy_mayor" || sender === "commissioner")) return x.submittedBy[sender];
    return x.categories[i.category];
  };
}

export function useNotificationText() {
  const { s, f, n, date, category } = useM();
  return (x: MayorNotification) => {
    const p = x.params;
    if (x.category === "announcement") return f(s.notifications.announcement[p.event as "published"] ?? s.notifications.announcement.published, { title: String(p.title) });
    const word = (k: string, v: unknown) =>
      typeof v === "number" ? n(v)
      : k === "category" ? category("group", String(v))
      : k === "due" && v ? date(String(v))
      : k === "kind" && x.category === "deputy_submission" ? s.deputy.submit.kinds[v as SubmissionKind]
      : k === "status" ? s.tasks.statuses[v as TaskStatus]
      : String(v ?? "");
    const vars = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, word(k, v)]));
    return f(s.notifications.text[x.category], vars);
  };
}

/** History of the workspace's own events (Mayor, Deputy Mayor or Commissioner). Reading marks an item as read; it never removes anything. */
export function NotificationsPage() {
  const { s, f, dateTime } = useM();
  const { refreshBadges } = useMayor();
  const base = useBase();
  const categories = base === "/mayor" ? NOTIFICATION_CATEGORIES : base === "/commissioner" ? COMMISSIONER_NOTIFICATION_CATEGORIES : DEPUTY_NOTIFICATION_CATEGORIES;
  const label = useNotificationLabel();
  const navigate = useNavigate();
  const filters = useFilters();
  const { get, set, query } = filters;
  const list = useApi<NotificationList>(`${base}/notifications?${query(["category"], get("unread") ? { unread: "true" } : {})}`);
  const d = list.data ?? list.last;
  const text = useNotificationText();
  const { busy, run, note } = useAction();
  const x = s.notifications;
  const read = (id: number) => run(async () => { await api(`${base}/notifications/${id}/read`, { method: "PATCH" }); list.reload(); refreshBadges(); });
  const open = (item: MayorNotification) => {
    // Open the record even if marking it as read fails.
    if (!item.read) void api(`${base}/notifications/${item.id}/read`, { method: "PATCH" }).then(refreshBadges, () => undefined);
    navigate(item.link);
  };
  return (
    <div data-testid="notifications-page">
      <PageTitle back={{ to: base, label: s.tabs.home }} title={x.title} intro={x.intro}>
        <button type="button" data-testid="read-all" disabled={busy || !d?.unread} onClick={() => void run(async () => { await api(`${base}/notifications/read-all`, { method: "POST" }); list.reload(); refreshBadges(); }, s.saved)} className="btn-outline inline-flex min-h-11 items-center gap-2 disabled:opacity-50"><CheckCheck className="h-4 w-4" aria-hidden="true" />{x.markAll}</button>
      </PageTitle>
      <div className={clsx(CARD, "mb-4 flex flex-wrap items-end gap-4")}>
        <div className="w-full sm:w-72"><Select label={s.complaints.category} any={s.all} value={get("category")} onChange={(v) => set({ category: v })} options={categories.map((c) => [c, x.categories[c]])} /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={Boolean(get("unread"))} onChange={(e) => set({ unread: e.target.checked ? "1" : "" })} className="h-5 w-5 accent-brand-strong" />{x.onlyUnread}</label>
        {d && <p className="ml-auto pb-2.5 text-sm font-semibold text-brand-strong" data-testid="unread-count" data-value={d.unread}>{f(s.unread, { n: d.unread })}</p>}
      </div>
      {note}
      {list.loading && !d && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {d?.items.length === 0 && <Empty>{x.empty}</Empty>}
      <ul className="space-y-2">
        {d?.items.map((i) => {
          const red = i.category === "vimp_issue" || i.priority === "urgent";
          return (
            <li key={i.id} data-testid="notification" data-category={i.category} data-read={i.read} className={clsx("flex items-stretch rounded-xl border bg-white", red ? "border-l-4 border-alert-border border-l-alert" : "border-brand-border", !i.read && !red && "border-l-4 border-l-brand-primary")}>
              <button type="button" onClick={() => open(i)} className="flex min-w-0 flex-1 items-center gap-3 p-3.5 text-left hover:text-brand-strong">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5"><span className={clsx("text-xs font-bold", red ? "text-alert" : "text-brand-strong")}>{label(i)}</span><PriorityPill priority={i.priority} /></span>
                  <span className={clsx("mt-0.5 block text-brand-text", !i.read && "font-bold")}>{text(i)}</span>
                  <span className="text-xs text-brand-muted">{dateTime(i.created_at)}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
              </button>
              {!i.read && <button type="button" data-testid="mark-read" disabled={busy} onClick={() => void read(i.id)} className="shrink-0 border-l border-brand-border px-3 text-xs font-semibold text-brand-strong hover:bg-brand-light">{x.markRead}</button>}
            </li>
          );
        })}
      </ul>
      {d && <Pager total={d.total} filters={filters} />}
    </div>
  );
}
