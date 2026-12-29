import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, BadgeCheck, CalendarDays, Check, CheckCircle2, EyeOff, FileText, Info, Landmark, Loader2, MapPin, Send, ShieldCheck, Users } from "lucide-react";
import { useLanguage, type Language } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { useAuth } from "~/features/auth/AuthProvider";
import { fill } from "~/features/representatives/recipients";
import { api } from "~/lib/api";
import { errorMessage, formatDate, formatDateTime } from "~/lib/apiMessages";
import type { HistoryEntry, IssueDetail, Recipient, RecipientNote } from "./api";
import type { IssueCreatedState } from "./RaiseIssuePage";
import { areaLabel, IndependenceNote, num, PriorityBadge, StageBadge, SupportPanel, SupportProgress } from "./shared";
import { useJa, type JaStrings } from "./strings";

export function recipientName(r: Recipient, lang: Language) {
  return (lang === "mr" ? r.name_mr ?? r.name_en : r.name_en ?? r.name_mr) ?? null;
}

export function noteText(n: RecipientNote, s: JaStrings, lang: Language) {
  const office = n.office ? s.detail.offices[n.office as keyof JaStrings["detail"]["offices"]] ?? n.office : "";
  return fill(s.detail.notes[n.code], { office, ward: localizeDigits(String(n.ward ?? ""), lang) });
}

export function eventText(h: HistoryEntry, s: JaStrings, lang: Language) {
  const d = h.data ?? {};
  const v = (x: unknown) => localizeDigits(String(x ?? ""), lang);
  if (h.event === "support_milestone") return fill(s.detail.events.support_milestone, { percent: v(d.percent ?? h.to_value) });
  if (h.event === "representation_generated") return fill(s.detail.events.representation_generated, { kind: s.detail.kinds[(h.to_value as "draft" | "final") ?? "draft"] });
  if (h.event === "threshold_changed") return fill(s.detail.events.threshold_changed, { from: v(h.from_value), to: v(h.to_value) });
  if (h.event === "dispatch_recorded") return `${s.detail.events.dispatch_recorded}: ${s.detail.dispatchKinds[d.kind as keyof JaStrings["detail"]["dispatchKinds"]] ?? ""}`;
  if (h.event === "response_recorded") return `${s.detail.events.response_recorded}: ${s.detail.responseKinds[d.kind as keyof JaStrings["detail"]["responseKinds"]] ?? ""}`;
  return s.detail.events[h.event];
}

export function RecipientsList({ recipients, notes }: { recipients: Recipient[]; notes: RecipientNote[] }) {
  const s = useJa();
  const { lang } = useLanguage();
  return (
    <>
      <ul className="mt-3 divide-y divide-brand-border" data-testid="recipients">
        {recipients.map((r) => (
          <li key={r.position} className="flex items-start gap-3 py-2.5" data-recipient={r.identifier} data-type={r.recipient_type}>
            <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
            <div className="min-w-0 text-sm">
              {recipientName(r, lang) && <p className="font-semibold text-brand-text">{recipientName(r, lang)}</p>}
              <p className={clsx(recipientName(r, lang) ? "text-brand-muted" : "font-semibold text-brand-text")}>{lang === "mr" ? r.designation_mr : r.designation_en}</p>
              <p className="mt-0.5 text-xs text-brand-muted">
                {r.reasons.map((x) => s.detail.reasons[x]).join(" · ")}
                {!r.is_verified && <span className="ml-1 inline-block rounded-full border border-brand-text/30 px-2 py-px font-semibold text-brand-text">{s.detail.unverified}</span>}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {notes.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-brand-muted" data-testid="recipient-notes">
          {notes.map((n, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {noteText(n, s, lang)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Stepper({ issue }: { issue: IssueDetail }) {
  const s = useJa();
  const esc = issue.escalation;
  const done = [
    true,
    issue.support_count > 0 || issue.support_status !== "submitted",
    issue.threshold_reached_at !== null,
    issue.verification_status === "verified",
    (esc?.dispatch_records.length ?? 0) > 0,
    (esc?.responses.length ?? 0) > 0,
  ];
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="ja-stepper">
      {s.detail.steps.map((label, i) => (
        <li key={i} data-done={done[i]} className={clsx("flex items-center gap-2 rounded-xl border p-2.5 text-xs font-semibold", done[i] ? "border-brand-strong bg-brand-light text-brand-strong" : "border-brand-border bg-white text-brand-muted")}>
          <span className={clsx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", done[i] ? "bg-brand-strong text-white" : "border border-brand-border")} aria-hidden="true">
            {done[i] ? <Check className="h-3.5 w-3.5" /> : null}
          </span>
          <span>{label}</span>
          <span className="sr-only">{done[i] ? "✓" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

function InformationForm({ reference, onSaved }: { reference: string; onSaved: (d: IssueDetail) => void }) {
  const s = useJa();
  const { t, lang } = useLanguage();
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      onSaved(await api<IssueDetail>(`/jan-awaaz/issues/${reference}/information`, { method: "POST", json: { information: text } }));
      setMsg({ ok: true, text: s.detail.infoDone });
      setText("");
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err, t, lang) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="rounded-2xl border-2 border-brand-strong bg-white p-5" data-testid="info-form">
      <h2 className="text-lg font-bold text-brand-text">{s.detail.infoTitle}</h2>
      <label htmlFor={id} className="mt-3 mb-1.5 block text-sm font-semibold text-brand-text">{s.detail.infoLabel}</label>
      <textarea id={id} value={text} onChange={(e) => setText(e.target.value)} minLength={20} maxLength={2000} required rows={4} className="form-input" />
      <button type="submit" disabled={busy || text.trim().length < 20} className="btn-primary mt-3 min-h-11 disabled:opacity-60">{s.detail.infoSubmit}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className="mt-2 text-sm font-semibold text-brand-strong">{msg.text}</p>}
    </form>
  );
}

/** Community issue detail: text, photos, support, progress, recipients, dispatch records, timeline. */
export function IssueDetailPage() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const { reference = "" } = useParams();
  const location = useLocation();
  const created = (location.state as IssueCreatedState | null)?.issueCreated;
  const [issue, setIssue] = useState<IssueDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [error, setError] = useState("");

  const load = () => {
    setState("loading");
    api<IssueDetail>(`/jan-awaaz/issues/${reference}`)
      .then((d) => {
        setIssue(d);
        setState("ready");
      })
      .catch((e) => {
        if ((e as { status?: number }).status === 404) setState("missing");
        else {
          setError(errorMessage(e, t, lang));
          setState("error");
        }
      });
  };
  useEffect(load, [reference, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = (
    <Link to="/jan-awaaz" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {s.detail.back}
    </Link>
  );
  if (state === "loading" && !issue) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
        {t.common.loading}
      </p>
    );
  }
  if (state === "missing" || state === "error" || !issue) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
          {state === "missing" ? s.detail.notFound : error}
          {state === "error" && <button type="button" className="btn-outline" onClick={load}>{t.common.retry}</button>}
        </div>
      </div>
    );
  }

  const esc = issue.escalation;
  const by = (h: HistoryEntry) => s.detail.by[h.actor_role];

  return (
    <article className="mx-auto max-w-5xl" data-testid="ja-detail" data-stage={issue.stage}>
      {back}
      {created && (
        <p role="status" data-testid="issue-created" className="mb-4 flex items-start gap-2 rounded-xl border border-brand-strong bg-white p-4 text-sm font-semibold text-brand-strong">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {s.form.created}
        </p>
      )}
      {!issue.is_published && (
        <p role="note" className="mb-4 flex items-start gap-2 rounded-xl border border-brand-text/30 bg-white p-4 text-sm font-medium text-brand-text">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {s.detail.hiddenNote}
        </p>
      )}

      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          {issue.priority === "high" && <PriorityBadge />}
          <StageBadge stage={issue.stage} />
          <span className="rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-semibold text-brand-strong">{s.categories[issue.category]}</span>
          <span className="font-mono text-xs text-brand-muted" data-testid="ja-reference">{issue.reference}</span>
        </div>
        <h1 className="mt-3 text-2xl font-bold leading-tight text-brand-text sm:text-3xl">{issue.title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-brand-muted">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-4 w-4 text-brand-primary" aria-hidden="true" />
            {areaLabel(issue, s, t, lang)} · {issue.location}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="h-4 w-4 text-brand-primary" aria-hidden="true" />
            {fill(s.raisedOn, { date: formatDate(issue.created_at, lang) })}
          </span>
        </p>
        {issue.duplicate_of && (
          <p className="mt-3 text-sm font-semibold text-brand-text" data-testid="duplicate-of">
            {s.detail.duplicateOf}{" "}
            <Link to={`/jan-awaaz/issues/${issue.duplicate_of}`} className="font-mono text-brand-strong underline">{issue.duplicate_of}</Link>
          </p>
        )}
        {user?.role === "admin" && (
          <Link to={`/jan-awaaz/admin/issues/${issue.reference}`} data-testid="admin-open" className="btn-outline mt-4 inline-flex min-h-11 items-center gap-2">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            {s.detail.adminLink}
          </Link>
        )}
      </header>

      <section aria-label={s.detail.stepperTitle} className="mb-6">
        <Stepper issue={issue} />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {issue.can_provide_info && <InformationForm reference={issue.reference} onSaved={setIssue} />}
          {issue.attachments.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2" data-testid="ja-photos">
              {issue.attachments.map((a, i) => (
                <li key={a.id} className={issue.attachments.length === 1 ? "sm:col-span-2" : undefined}>
                  <a href={a.url} target="_blank" rel="noopener noreferrer">
                    <img src={a.url} width={a.width} height={a.height} loading={i === 0 ? "eager" : "lazy"} alt={fill(s.photoAlt, { title: issue.title })} className="h-auto max-h-96 w-full rounded-xl border border-brand-border bg-brand-light object-cover" />
                    <span className="sr-only">{t.common.opensInNewTab}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}

          <section className="space-y-5 rounded-2xl border border-brand-border bg-white p-5 sm:p-6">
            {([
              [s.detail.description, issue.description, "ja-description"],
              [s.detail.locationDetails, issue.location_details, "ja-location-details"],
              [s.detail.impact, issue.community_impact, "ja-impact"],
              [s.detail.requested, issue.requested_action, "ja-requested"],
              [s.detail.supporting, issue.supporting_info, "ja-supporting"],
            ] as const).map(([h, body, id]) =>
              body ? (
                <div key={id}>
                  <h2 className="text-lg font-bold text-brand-text">{h}</h2>
                  <p className="mt-1.5 whitespace-pre-line text-brand-text" data-testid={id}>{body}</p>
                </div>
              ) : null,
            )}
          </section>

          {esc && (
            <section aria-labelledby="ja-recipients" className="rounded-2xl border border-brand-border bg-white p-5 sm:p-6">
              <h2 id="ja-recipients" className="flex items-center gap-2 text-lg font-bold text-brand-text">
                <Users className="h-5 w-5 text-brand-primary" aria-hidden="true" />
                {s.detail.recipientsTitle}
              </h2>
              <p className="mt-1 text-sm text-brand-muted">{s.detail.recipientsNote}</p>
              <RecipientsList recipients={esc.recipients} notes={esc.recipient_notes} />
            </section>
          )}

          {esc && (
            <section aria-labelledby="ja-dispatch" className="rounded-2xl border border-brand-border bg-white p-5 sm:p-6" data-testid="ja-dispatch" data-dispatch={esc.dispatch_status}>
              <h2 id="ja-dispatch" className="flex items-center gap-2 text-lg font-bold text-brand-text">
                <Send className="h-5 w-5 text-brand-primary" aria-hidden="true" />
                {s.detail.dispatchTitle}
              </h2>
              <p className="mt-2 inline-flex rounded-full border border-brand-strong px-3 py-1 text-sm font-semibold text-brand-strong">{s.dispatch[esc.dispatch_status]}</p>
              {esc.dispatch_records.length === 0 && esc.responses.length === 0 ? (
                <p className="mt-2 text-sm text-brand-muted">{esc.dispatch_status === "pending_verification" ? s.detail.dispatchPending : esc.dispatch_status === "awaiting_dispatch" ? s.detail.dispatchNone : ""}</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {esc.dispatch_records.map((d, i) => (
                    <li key={`d${i}`} className="rounded-xl bg-brand-background p-3 text-sm" data-record={d.kind}>
                      <p className="font-semibold text-brand-text">
                        {s.detail.dispatchKinds[d.kind]} · {s.detail.methods[d.method]} · {formatDate(d.occurred_on, lang)}
                      </p>
                      <p className="mt-0.5 text-brand-muted">
                        {fill(s.detail.attempt, { n: num(d.attempt, lang) })} · {s.detail.reference}: <span className="break-words">{d.reference}</span>
                      </p>
                    </li>
                  ))}
                  {esc.responses.map((r, i) => (
                    <li key={`r${i}`} className="rounded-xl bg-brand-background p-3 text-sm" data-response={r.kind}>
                      <p className="flex items-center gap-1.5 font-semibold text-brand-text">
                        <BadgeCheck className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                        {s.detail.responseKinds[r.kind]} · {formatDate(r.received_on, lang)}
                      </p>
                      <p className="mt-0.5 text-brand-muted">
                        {s.detail.from}: {r.from_office} · {s.detail.reference}: <span className="break-words">{r.official_reference}</span>
                      </p>
                      <p className="mt-1 whitespace-pre-line text-brand-text">{r.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section aria-labelledby="ja-timeline">
            <h2 id="ja-timeline" className="mb-1 text-lg font-bold text-brand-text">{s.detail.timeline}</h2>
            <p className="mb-4 flex items-start gap-1.5 text-xs text-brand-muted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {s.detail.timelineNote}
            </p>
            <ol className="relative space-y-4 border-l-2 border-brand-border pl-5" data-testid="ja-timeline">
              {issue.history.map((h, i) => (
                <li key={i} className="relative" data-event={h.event}>
                  <span className="absolute -left-[1.72rem] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-deep" aria-hidden="true" />
                  <p className="text-sm font-semibold text-brand-text">{eventText(h, s, lang)}</p>
                  <p className="text-xs text-brand-muted">{formatDateTime(h.created_at, lang)} · {by(h)}</p>
                  {h.reason && <p className="mt-1 whitespace-pre-line text-sm text-brand-text">{h.reason}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="support-panel">
            <h2 className="mb-3 text-base font-bold text-brand-text">{s.detail.progressTitle}</h2>
            <SupportProgress count={issue.support_count} threshold={issue.threshold_required} size="lg" />
            {issue.threshold_reached_at && issue.support_at_threshold !== null && (
              <p className="mt-2 text-sm text-brand-text" data-testid="reached-note">
                {fill(s.detail.reached, { n: num(issue.support_at_threshold, lang), date: formatDate(issue.threshold_reached_at, lang) })}
                {issue.support_count < issue.threshold_required && <> {fill(s.detail.belowNow, { n: num(issue.support_count, lang) })}</>}
              </p>
            )}
            <SupportPanel
              reference={issue.reference}
              supported={issue.supported_by_me}
              canSupport={issue.can_support}
              isMine={issue.is_mine}
              closed={issue.support_closed}
              onChange={(st) =>
                st.threshold_reached !== (issue.threshold_reached_at !== null)
                  ? load() // the escalation was just created: reload to show it
                  : setIssue((d) => (d ? { ...d, supported_by_me: st.supported, support_count: st.support_count, support_status: st.support_status } : d))
              }
            />
          </div>
          {issue.priority === "high" && (
            <p className="rounded-xl border border-brand-strong bg-brand-light p-3 text-sm font-medium text-brand-strong" data-testid="priority-note">{s.detail.priorityNote}</p>
          )}
          {esc && (
            <div className="rounded-2xl border border-brand-border bg-white p-4">
              <Link to={`/jan-awaaz/issues/${issue.reference}/representation`} data-testid="representation-link" className="btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2">
                <FileText className="h-5 w-5" aria-hidden="true" />
                {s.detail.representation}
              </Link>
              <p className="mt-2 text-xs text-brand-muted">
                {fill(s.detail.representationNote, { v: num(esc.representation_version, lang), kind: s.detail.kinds[esc.representation_kind], date: formatDate(esc.representation_generated_at, lang) })}
              </p>
            </div>
          )}
          <IndependenceNote compact />
          <p className="text-xs text-brand-muted">{s.inAppOnly}</p>
        </aside>
      </div>
    </article>
  );
}
