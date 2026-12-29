import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { Activity as ActivityIcon, AlertTriangle, ClipboardList, FileQuestion, Flag, Lightbulb, Megaphone, MessageSquareReply, MessageSquareWarning, Repeat, Siren, Zap } from "lucide-react";
import { useApi, type Activity, type Overview, type PriorityItems, type SubmissionList } from "./api";
import { AnnouncementCard } from "./AnnouncementsPage";
import { GroupItem } from "./RecurringPages";
import { ActionLink, CARD, ComplaintItem, ErrorBox, Loading, Section, Tag, taskHref, TaskItem, useM, useMayor, useProfileText, useRecipientText, VimpCard } from "./shared";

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

function Figures({ o }: { o: Overview }) {
  const { s, f } = useM();
  const h = s.home;
  const c = o.complaints;
  return (
    <section aria-labelledby="figures" data-testid="overview">
      <h2 id="figures" className="mb-3 text-lg font-bold text-brand-text">{h.figures}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat testid="total" to="/mayor/complaints" value={c.total} label={h.totalComplaints} />
        <Stat testid="pending" to="/mayor/complaints?status=submitted" value={c.pending} label={h.pending} />
        <Stat testid="under-review" to="/mayor/complaints?status=under_review" value={c.under_review} label={h.underReview} />
        <Stat testid="in-progress" to="/mayor/complaints?status=in_progress" value={c.in_progress} label={h.inProgress} />
        <Stat testid="resolved" to="/mayor/complaints?status=resolved" value={c.resolved} label={h.resolved} />
        <Stat testid="overdue" to="/mayor/complaints/accountability?view=overdue" value={c.overdue} label={h.overdue} alert />
        <Stat testid="ideas" to="/mayor/ideas" value={o.ideas} label={h.ideas} />
        <Stat testid="issues" to="/mayor/jan-awaaz" value={o.jan_awaaz.total} label={h.issues} />
        <Stat testid="reached" to="/mayor/jan-awaaz?state=threshold_reached" value={o.jan_awaaz.threshold_reached} label={h.reached} />
        <Stat testid="tasks" to="/mayor/tasks?view=active" value={o.tasks.active} label={h.activeTasks} />
        <Stat testid="awaiting" to="/mayor/tasks?view=pending" value={o.tasks.awaiting_response} label={h.awaiting} />
        <Stat testid="overdue-tasks" to="/mayor/tasks?view=overdue" value={o.tasks.overdue} label={h.overdueTasks} alert />
      </ul>
      <p className="mt-2 text-xs text-brand-muted">{h.figuresNote} {f(h.overdueNote, { n: o.overdue_days })}</p>
    </section>
  );
}

/** One column in a half-width card, several when the card has the full width. */
const FIT = "grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]";

function Attention({ p }: { p: PriorityItems }) {
  const { s, dateTime } = useM();
  const text = useRecipientText();
  const h = s.home;
  const none = !p.complaints.length && !p.recurring.length && !p.overdue_tasks.length && !p.awaiting_explanation.length && !p.responses.length;
  return (
    <section aria-labelledby="attention" data-testid="priority-attention">
      <h2 id="attention" className="mb-3 text-lg font-bold text-brand-text">{h.priority}</h2>
      {none && <p className={clsx(CARD, "text-sm text-brand-muted")}>{h.nothingUrgent}</p>}
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:[&>*:only-child]:col-span-2">
        {p.complaints.length > 0 && (
          <Section testid="attention-complaints" title={h.importantComplaints} icon={<Flag className="h-5 w-5" />} link={{ to: "/mayor/complaints?view=important&sort=priority", label: s.viewAll }}>
            <ul className={FIT}>{p.complaints.slice(0, 4).map((c) => <ComplaintItem key={c.reference} c={c} />)}</ul>
          </Section>
        )}
        {p.recurring.length > 0 && (
          <Section testid="attention-recurring" title={h.recurring} icon={<Repeat className="h-5 w-5" />} link={{ to: "/mayor/complaints/recurring", label: s.viewAll }}>
            <ul className={FIT}>{p.recurring.slice(0, 3).map((g) => <GroupItem key={g.id} g={g} />)}</ul>
          </Section>
        )}
        {p.overdue_tasks.length > 0 && (
          <Section testid="attention-overdue-tasks" tone="alert" title={h.overdueTasks} icon={<AlertTriangle className="h-5 w-5" />} link={{ to: "/mayor/tasks?view=overdue", label: s.viewAll }}>
            <ul className={FIT}>{p.overdue_tasks.map((x) => <TaskItem key={x.reference} task={x} />)}</ul>
          </Section>
        )}
        {p.awaiting_explanation.length > 0 && (
          <Section testid="attention-awaiting" title={h.awaitingExplanation} icon={<FileQuestion className="h-5 w-5" />} link={{ to: "/mayor/complaints?view=awaiting_explanation", label: s.viewAll }}>
            <ul className={FIT}>{p.awaiting_explanation.map((c) => <ComplaintItem key={c.reference} c={c} />)}</ul>
          </Section>
        )}
        {p.responses.length > 0 && (
          <Section testid="attention-responses" title={h.responses} icon={<MessageSquareReply className="h-5 w-5" />} link={{ to: "/mayor/tasks?view=submitted", label: s.viewAll }}>
            <ul className="divide-y divide-brand-border">
              {p.responses.map((r) => (
                <li key={r.id}>
                  <Link to={`/mayor/tasks/${r.task.reference}`} className="group block py-3">
                    <span className="flex flex-wrap items-center gap-1.5"><Tag strong>{s.tasks.kinds[r.kind]}</Tag>{r.is_demo && <Tag>{s.demoTag}</Tag>}</span>
                    <span className="mt-1 block font-semibold text-brand-text group-hover:text-brand-strong">{r.task.title}</span>
                    <span className="mt-0.5 line-clamp-2 text-sm text-brand-muted">{r.body}</span>
                    <span className="mt-0.5 block text-xs text-brand-muted">{text.name(r.task.recipient)} · {dateTime(r.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </section>
  );
}

const ACTIVITY_ICON: Record<Activity["kind"], ReactNode> = {
  complaint_submitted: <MessageSquareWarning className="h-4 w-4" />,
  complaint_resolved: <ClipboardList className="h-4 w-4" />,
  task_created: <ClipboardList className="h-4 w-4" />,
  official_response: <MessageSquareReply className="h-4 w-4" />,
  issue_escalated: <Siren className="h-4 w-4" />,
  idea_submitted: <Lightbulb className="h-4 w-4" />,
};

function RecentActivity() {
  const { s, ward, dateTime } = useM();
  const { data, error, loading, reload } = useApi<Activity[]>("/mayor/dashboard/activity?limit=12");
  return (
    <Section testid="activity" title={s.home.activity} icon={<ActivityIcon className="h-5 w-5" />}>
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {data?.length === 0 && <p className="text-sm text-brand-muted">{s.home.noActivity}</p>}
      {data && data.length > 0 && (
        <ul className="divide-y divide-brand-border">
          {data.map((a) => (
            <li key={`${a.kind}-${a.ref}-${a.at}`} data-kind={a.kind}>
              <Link to={a.link} className="group flex items-start gap-3 py-2.5">
                <span aria-hidden="true" className={clsx("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full", a.kind === "issue_escalated" ? "bg-alert-light text-alert" : "bg-brand-light text-brand-strong")}>{ACTIVITY_ICON[a.kind]}</span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-brand-strong">{s.home.kinds[a.kind]}</span>
                  <span className="block truncate font-semibold text-brand-text group-hover:text-brand-strong">{a.title}</span>
                  <span className="block text-xs text-brand-muted">{ward(a.ward)} · {dateTime(a.at)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function QuickActions() {
  const { s } = useM();
  const q = s.home.quickItems;
  const i = "h-4 w-4 text-brand-primary";
  return (
    <Section testid="quick-actions" title={s.home.quick} icon={<Zap className="h-5 w-5" />}>
      <div className="flex flex-wrap gap-2">
        <ActionLink testid="quick-important" to="/mayor/announcements/new?priority=important" icon={<Megaphone className={i} aria-hidden="true" />}>{q.important}</ActionLink>
        <Link data-testid="quick-urgent" to="/mayor/announcements/new?priority=urgent" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-alert bg-white px-3.5 py-2 text-sm font-semibold text-alert hover:bg-alert-light"><Siren className="h-4 w-4" aria-hidden="true" />{q.urgent}</Link>
        <ActionLink testid="quick-complaints" to="/mayor/complaints?view=important&sort=priority" icon={<Flag className={i} aria-hidden="true" />}>{q.complaints}</ActionLink>
        <ActionLink testid="quick-task" to={taskHref("platform_task")} icon={<ClipboardList className={i} aria-hidden="true" />}>{q.task}</ActionLink>
        <ActionLink testid="quick-explanation" to={taskHref("explanation_request")} icon={<FileQuestion className={i} aria-hidden="true" />}>{q.explanation}</ActionLink>
        <ActionLink testid="quick-survey" to={taskHref("ward_survey_request")} icon={<ClipboardList className={i} aria-hidden="true" />}>{q.survey}</ActionLink>
        <ActionLink testid="quick-issues" to="/mayor/jan-awaaz?state=vimp" icon={<Siren className={i} aria-hidden="true" />}>{q.issues}</ActionLink>
      </div>
    </Section>
  );
}

export function MayorHomePage() {
  const { s, f } = useM();
  const { profile } = useMayor();
  const text = useProfileText();
  const overview = useApi<Overview>("/mayor/dashboard/overview");
  const items = useApi<PriorityItems>("/mayor/dashboard/priority-items");
  const fromDeputy = useApi<SubmissionList>("/mayor/deputy-submissions?status=submitted&limit=1");
  const name = text.name(profile).replace(/^(Mrs?\.|Dr\.|सौ\.|श्री\.|डॉ\.|मा\.)\s*/, "");
  const p = items.data;
  return (
    <div className="space-y-6" data-testid="mayor-home">
      <header className="rounded-3xl border border-brand-border bg-gradient-to-br from-brand-light to-white p-5 sm:p-7">
        <h1 className="text-2xl font-bold leading-tight text-brand-text sm:text-4xl" data-testid="welcome">{f(s.home.welcome, { name })}</h1>
        <p className="mt-1.5 text-brand-muted sm:text-lg">{s.home.subtitle}</p>
      </header>

      {items.loading && <Loading />}
      {items.error !== null && <ErrorBox error={items.error} onRetry={items.reload} />}
      {(fromDeputy.data?.pending ?? 0) > 0 && (
        <Link to="/mayor/deputy-submissions" data-testid="deputy-submissions-notice" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-strong bg-brand-light p-4 font-semibold text-brand-strong hover:bg-white">
          <span className="flex items-center gap-2"><MessageSquareReply className="h-5 w-5" aria-hidden="true" />{f(s.deputy.mayor.home, { n: fromDeputy.data?.pending ?? 0 })}</span>
          <span className="rounded-md bg-brand-strong px-4 py-2 text-sm text-white">{s.open}</span>
        </Link>
      )}
      {p && p.vimp.length > 0 && (
        <section aria-labelledby="vimp" data-testid="vimp-section" className="space-y-3">
          <h2 id="vimp" className="flex items-center gap-2 text-lg font-bold text-alert"><Siren className="h-5 w-5" aria-hidden="true" />{s.vimp.section}</h2>
          {p.vimp.map((i) => <VimpCard key={i.reference} issue={i} />)}
          <p className="text-xs text-brand-muted">{s.vimp.stays}</p>
        </section>
      )}
      {p && (
        <Section testid="home-announcements" title={s.home.announcements} icon={<Megaphone className="h-5 w-5" />} link={{ to: "/mayor/announcements", label: s.home.manage }}>
          {p.announcements.length === 0 ? <p className="text-sm text-brand-muted">{s.home.noAnnouncements}</p> : <ul className="space-y-3">{p.announcements.map((a) => <AnnouncementCard key={a.id} a={a} />)}</ul>}
        </Section>
      )}

      {overview.loading && <Loading />}
      {overview.error !== null && <ErrorBox error={overview.error} onRetry={overview.reload} />}
      {overview.data && <Figures o={overview.data} />}
      {p && <Attention p={p} />}
      <QuickActions />
      <RecentActivity />
    </div>
  );
}
