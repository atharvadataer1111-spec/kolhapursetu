import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, ExternalLink, Loader2 } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api, API_BASE } from "~/lib/api";
import { errorMessage, formatDate, formatDateTime } from "~/lib/apiMessages";
import { DISPATCH_METHODS, type AdminIssueDetail, type DispatchKind, type ResponseKind } from "./api";
import { eventText, RecipientsList } from "./IssueDetailPage";
import { AdminGate, useResult } from "./JanAwaazAdminPage";
import { areaLabel, IssueCard, num, PriorityBadge, StageBadge, SupportProgress } from "./shared";
import { useJa } from "./strings";

const CHECKS = ["location_checked", "prabhag_checked", "duplicates_checked", "content_checked", "support_integrity_checked"] as const;
const RECORD_KINDS: DispatchKind[] = ["submitted", "delivery_confirmed", "unable_to_deliver"];
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function Panel({ title, children, testid }: { title: string; children: ReactNode; testid?: string }) {
  return (
    <section className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid={testid}>
      <h2 className="mb-3 text-lg font-bold text-brand-text">{title}</h2>
      {children}
    </section>
  );
}

function AdminIssue() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const { reference = "" } = useParams();
  const [d, setD] = useState<AdminIssueDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { setMsg, view } = useResult();

  useEffect(() => {
    api<AdminIssueDetail>(`/admin/jan-awaaz/issues/${reference}`).then(setD).catch((e) => setLoadError(errorMessage(e, t, lang)));
  }, [reference]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (path: string, json: unknown, form?: HTMLFormElement) => {
    setBusy(true);
    setMsg(null);
    try {
      setD(await api<AdminIssueDetail>(`/admin/jan-awaaz/issues/${reference}/${path}`, { method: "POST", json }));
      setMsg({ ok: true, text: s.admin.done });
      form?.reset();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e, t, lang) });
    } finally {
      setBusy(false);
    }
  };
  const onForm = (path: string, build: (fd: FormData) => unknown) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void run(path, build(new FormData(e.currentTarget)), e.currentTarget);
  };
  const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

  const back = (
    <Link to="/jan-awaaz/admin" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {s.admin.back}
    </Link>
  );
  if (loadError) return <div className="mx-auto max-w-3xl">{back}<p role="alert" className="text-sm font-semibold text-brand-strong">{loadError}</p></div>;
  if (!d) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
        {t.common.loading}
      </p>
    );
  }

  const i = d.issue;
  const esc = i.escalation;
  const allowed = new Set(d.allowed_verification);
  const recordKinds = RECORD_KINDS.filter((k) => d.allowed_dispatch_events.includes(k));
  const responseKinds = d.allowed_dispatch_events.filter((k): k is ResponseKind => !RECORD_KINDS.includes(k as DispatchKind));
  const reasonField = (
    <label className="block text-sm font-semibold text-brand-text">
      {s.admin.reason}
      <textarea name="reason" required minLength={10} maxLength={2000} rows={2} className="form-input mt-1" />
    </label>
  );

  return (
    <div className="mx-auto max-w-6xl" data-testid="ja-admin-issue" data-verification={i.verification_status} data-dispatch={esc?.dispatch_status ?? ""}>
      {back}
      <PageHeader title={i.title} intro={`${i.reference} · ${s.categories[i.category]} · ${areaLabel(i, s, t, lang)}`}>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {i.priority === "high" && <PriorityBadge />}
          <StageBadge stage={i.stage} />
          <span className="rounded-full border border-brand-border px-2.5 py-0.5 text-xs font-semibold">{s.verification[i.verification_status]}</span>
          <Link to={`/jan-awaaz/issues/${i.reference}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-strong underline">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            {i.reference}
          </Link>
        </div>
      </PageHeader>
      <div aria-live="polite">{view}</div>

      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Panel title={s.admin.actions} testid="admin-verification">
            {allowed.size === 0 ? (
              <p className="text-sm text-brand-muted">{s.verification[i.verification_status]}</p>
            ) : (
              <div className="space-y-5">
                {allowed.has("under_verification") && (
                  <form onSubmit={onForm("start-review", (fd) => ({ remarks: str(fd, "remarks") || null }))} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <label className="flex-1 text-sm font-semibold text-brand-text">
                      {s.admin.remarks}
                      <input name="remarks" maxLength={2000} className="form-input mt-1" />
                    </label>
                    <button type="submit" disabled={busy} className="btn-outline min-h-11" data-testid="admin-start-review">{s.admin.startReview}</button>
                  </form>
                )}
                {allowed.has("verified") && (
                  <form
                    onSubmit={onForm("verify", (fd) => ({ ...Object.fromEntries(CHECKS.map((c) => [c, fd.get(c) === "on"])), remarks: str(fd, "remarks") || null }))}
                    className="rounded-xl border border-brand-border p-3"
                    data-testid="admin-verify-form"
                  >
                    <fieldset className="space-y-2">
                      {CHECKS.map((c) => (
                        <label key={c} className="flex items-start gap-2 text-sm text-brand-text">
                          <input type="checkbox" name={c} required className="mt-0.5 h-5 w-5 accent-brand-strong" />
                          {s.admin.checklist[c]}
                        </label>
                      ))}
                    </fieldset>
                    <label className="mt-3 block text-sm font-semibold text-brand-text">
                      {s.admin.remarks}
                      <input name="remarks" maxLength={2000} className="form-input mt-1" />
                    </label>
                    <button type="submit" disabled={busy} className="btn-primary mt-3 min-h-11" data-testid="admin-verify">{s.admin.verify}</button>
                  </form>
                )}
                {allowed.has("info_required") && (
                  <form onSubmit={onForm("request-information", (fd) => ({ reason: str(fd, "reason") }))} className="space-y-2">
                    {reasonField}
                    <button type="submit" disabled={busy} className="btn-outline min-h-11" data-testid="admin-request-info">{s.admin.requestInfo}</button>
                  </form>
                )}
                {allowed.has("duplicate") && (
                  <form onSubmit={onForm("mark-duplicate", (fd) => ({ original_reference: str(fd, "original"), reason: str(fd, "reason") }))} className="space-y-2">
                    <label className="block text-sm font-semibold text-brand-text">
                      {s.admin.duplicateOf}
                      <input name="original" required pattern="[A-Za-z0-9\-]{3,20}" className="form-input mt-1 font-mono" />
                    </label>
                    {reasonField}
                    <button type="submit" disabled={busy} className="btn-outline min-h-11" data-testid="admin-duplicate">{s.admin.markDuplicate}</button>
                  </form>
                )}
                {allowed.has("rejected") && (
                  <form onSubmit={onForm("reject", (fd) => ({ reason: str(fd, "reason") }))} className="space-y-2">
                    {reasonField}
                    <button type="submit" disabled={busy} className="btn-outline min-h-11" data-testid="admin-reject">{s.admin.reject}</button>
                  </form>
                )}
              </div>
            )}
          </Panel>

          {esc && (
            <Panel title={s.admin.dispatchTitle} testid="admin-dispatch">
              <p className="mb-3 text-sm text-brand-muted">{s.admin.dispatchNote}</p>
              <p className="mb-3 inline-flex rounded-full border border-brand-strong px-3 py-1 text-sm font-semibold text-brand-strong">{s.dispatch[esc.dispatch_status]}</p>
              {d.dispatch_records.length > 0 && (
                <ul className="mb-4 space-y-2 text-sm">
                  {d.dispatch_records.map((r, k) => (
                    <li key={k} className="rounded-xl bg-brand-background p-3">
                      <p className="font-semibold">{s.detail.dispatchKinds[r.kind]} · {s.detail.methods[r.method]} · {formatDate(r.occurred_on, lang)} · {fill(s.detail.attempt, { n: num(r.attempt, lang) })}</p>
                      <p className="text-brand-muted">{s.detail.reference}: {r.reference}</p>
                      <p className="mt-1">{r.evidence_note}</p>
                      {r.recorded_by && <p className="mt-1 text-xs text-brand-muted">{fill(s.admin.recordedBy, { name: r.recorded_by })}</p>}
                    </li>
                  ))}
                </ul>
              )}
              {recordKinds.length === 0 && responseKinds.length === 0 ? (
                <p className="text-sm text-brand-muted">{s.admin.noDispatchActions}</p>
              ) : (
                <div className="space-y-5">
                  {recordKinds.length > 0 && (
                    <form
                      onSubmit={onForm("dispatch-records", (fd) => ({
                        kind: fd.get("kind"),
                        method: fd.get("method"),
                        occurred_on: fd.get("date"),
                        reference: str(fd, "reference"),
                        evidence_note: str(fd, "evidence"),
                      }))}
                      className="grid gap-3 sm:grid-cols-3"
                      data-testid="admin-dispatch-form"
                    >
                      <label className="text-sm font-semibold text-brand-text">
                        {s.admin.kind}
                        <select name="kind" className="form-input mt-1">
                          {recordKinds.map((k) => <option key={k} value={k}>{s.detail.dispatchKinds[k]}</option>)}
                        </select>
                      </label>
                      <label className="text-sm font-semibold text-brand-text">
                        {s.admin.method}
                        <select name="method" className="form-input mt-1">
                          {DISPATCH_METHODS.map((m) => <option key={m} value={m}>{s.detail.methods[m]}</option>)}
                        </select>
                      </label>
                      <label className="text-sm font-semibold text-brand-text">
                        {s.admin.date}
                        <input name="date" type="date" max={today()} defaultValue={today()} required className="form-input mt-1" />
                      </label>
                      <label className="text-sm font-semibold text-brand-text sm:col-span-3">
                        {s.admin.officialRef}
                        <input name="reference" required minLength={3} maxLength={200} className="form-input mt-1" />
                      </label>
                      <label className="text-sm font-semibold text-brand-text sm:col-span-3">
                        {s.admin.evidence}
                        <textarea name="evidence" required minLength={10} maxLength={2000} rows={2} className="form-input mt-1" />
                      </label>
                      <div className="sm:col-span-3">
                        <button type="submit" disabled={busy} className="btn-primary min-h-11" data-testid="admin-record-dispatch">{s.admin.recordDispatch}</button>
                      </div>
                    </form>
                  )}
                  {responseKinds.length > 0 && (
                    <form
                      onSubmit={onForm("responses", (fd) => ({
                        kind: fd.get("kind"),
                        received_on: fd.get("date"),
                        from_office: str(fd, "from"),
                        official_reference: str(fd, "reference"),
                        summary: str(fd, "summary"),
                      }))}
                      className="grid gap-3 border-t border-brand-border pt-4 sm:grid-cols-3"
                      data-testid="admin-response-form"
                    >
                      <h3 className="text-base font-bold text-brand-text sm:col-span-3">{s.admin.responseTitle}</h3>
                      <label className="text-sm font-semibold text-brand-text">
                        {s.admin.kind}
                        <select name="kind" className="form-input mt-1">
                          {responseKinds.map((k) => <option key={k} value={k}>{s.detail.responseKinds[k]}</option>)}
                        </select>
                      </label>
                      <label className="text-sm font-semibold text-brand-text">
                        {s.admin.date}
                        <input name="date" type="date" max={today()} defaultValue={today()} required className="form-input mt-1" />
                      </label>
                      <label className="text-sm font-semibold text-brand-text">
                        {s.admin.fromOffice}
                        <input name="from" required minLength={3} maxLength={200} className="form-input mt-1" />
                      </label>
                      <label className="text-sm font-semibold text-brand-text sm:col-span-3">
                        {s.admin.officialRef}
                        <input name="reference" required minLength={3} maxLength={300} className="form-input mt-1" />
                      </label>
                      <label className="text-sm font-semibold text-brand-text sm:col-span-3">
                        {s.admin.summary}
                        <textarea name="summary" required minLength={10} maxLength={4000} rows={3} className="form-input mt-1" />
                      </label>
                      <div className="sm:col-span-3">
                        <button type="submit" disabled={busy} className="btn-primary min-h-11" data-testid="admin-record-response">{s.admin.recordResponse}</button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </Panel>
          )}

          {esc && (
            <Panel title={s.detail.recipientsTitle}>
              <div className="flex flex-wrap gap-2">
                <Link to={`/jan-awaaz/issues/${i.reference}/representation`} className="btn-outline inline-flex min-h-10 items-center gap-2">{s.detail.representation}</Link>
                <a href={`${API_BASE}/admin/jan-awaaz/issues/${i.reference}/recipients.csv`} className="btn-outline inline-flex min-h-10 items-center gap-2" data-testid="admin-csv">
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {s.admin.csv}
                </a>
              </div>
              <RecipientsList recipients={esc.recipients} notes={esc.recipient_notes} />
            </Panel>
          )}

          <Panel title={s.detail.timeline}>
            <ol className="space-y-3" data-testid="admin-history">
              {d.history.map((h, k) => (
                <li key={k} className="text-sm">
                  <p className="font-semibold text-brand-text">{eventText(h, s, lang)}</p>
                  <p className="text-xs text-brand-muted">
                    {formatDateTime(h.created_at, lang)} · {s.detail.by[h.actor_role]}
                    {h.actor_name && ` (${h.actor_name})`}
                  </p>
                  {h.reason && <p className="mt-0.5 whitespace-pre-line text-brand-text">{h.reason}</p>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <aside className="space-y-4">
          <Panel title={s.detail.progressTitle}>
            <SupportProgress count={i.support_count} threshold={i.threshold_required} size="lg" />
          </Panel>
          <Panel title={s.admin.integrity} testid="admin-integrity">
            <dl className="space-y-1.5 text-sm">
              {(Object.keys(s.admin.integrityItems) as (keyof typeof s.admin.integrityItems)[]).map((k) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-brand-muted">{s.admin.integrityItems[k]}</dt>
                  <dd className="font-semibold text-brand-text">{num(d.integrity[k], lang)}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 border-t border-brand-border pt-2 text-xs text-brand-muted">
              {s.admin.author}: {fill(s.admin.authorWard, { ward: d.author_home_ward ? wardLabel(t, lang, d.author_home_ward) : "—" })} · {fill(s.admin.authorDays, { n: num(d.author_account_days, lang) })}
            </p>
          </Panel>
          <Panel title={s.admin.threshold}>
            <p className="text-sm text-brand-text">{fill(s.admin.thresholdNow, { n: num(i.threshold_required, lang) })}</p>
            {i.threshold_reached_at ? (
              <p className="mt-1 text-xs text-brand-muted">{s.admin.thresholdLocked}</p>
            ) : (
              <form onSubmit={onForm("threshold", (fd) => ({ required_supporters: Number(fd.get("n")), reason: str(fd, "reason") }))} className="mt-2 space-y-2" data-testid="admin-threshold-form">
                <label className="block text-sm font-semibold text-brand-text">
                  {s.admin.newThreshold}
                  <input name="n" type="number" min={1} max={1000000} required className="form-input mt-1" />
                </label>
                {reasonField}
                <button type="submit" disabled={busy} className="btn-outline min-h-11">{s.admin.changeThreshold}</button>
              </form>
            )}
          </Panel>
          <Panel title={s.admin.candidates}>
            {d.duplicate_candidates.length === 0 ? (
              <p className="text-sm text-brand-muted">{s.admin.noCandidates}</p>
            ) : (
              <ul className="space-y-3">
                {d.duplicate_candidates.map((c) => (
                  <li key={c.reference}>
                    <IssueCard issue={c} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

export function AdminIssuePage() {
  return (
    <AdminGate>
      <AdminIssue />
    </AdminGate>
  );
}
