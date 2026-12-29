import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, BadgeCheck, CalendarDays, CheckCircle2, EyeOff, FileText, Info, Loader2, MapPin, Pencil, ShieldCheck } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { useAuth } from "~/features/auth/AuthProvider";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api } from "~/lib/api";
import { errorMessage, formatDate, formatDateTime } from "~/lib/apiMessages";
import { IDEA_TRANSITIONS, OFFICIAL_DECISION_STATUSES, type IdeaDetail, type IdeaStatus } from "./api";
import type { IdeaSavedState } from "./IdeaFormPage";
import { IdeaStatusBadge, PrototypeNote, SupportButton } from "./shared";

function AdminPanel({ idea, onSaved }: { idea: IdeaDetail; onSaved: (d: IdeaDetail) => void }) {
  const { t, lang } = useLanguage();
  const ids = { status: useId(), remarks: useId(), ref: useId(), reason: useId() };
  const next = IDEA_TRANSITIONS[idea.status];
  const [to, setTo] = useState<IdeaStatus | "">(next[0] ?? "");
  const [remarks, setRemarks] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setTo(next[0] ?? ""), [idea.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (path: string, json: unknown) => {
    setBusy(true);
    setMsg(null);
    try {
      onSaved(await api<IdeaDetail>(path, { method: "POST", json }));
      setMsg({ ok: true, text: t.ideas.admin.done });
      setRemarks("");
      setReference("");
      setReason("");
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e, t, lang) });
    } finally {
      setBusy(false);
    }
  };
  const changeStatus = (e: FormEvent) => {
    e.preventDefault();
    if (to) void run(`/admin/ideas/${idea.reference}/status`, { to_status: to, remarks: remarks || null, official_reference: reference || null });
  };
  const toggleVisibility = (e: FormEvent) => {
    e.preventDefault();
    void run(`/admin/ideas/${idea.reference}/visibility`, { published: !idea.is_published, remarks: reason });
  };
  const needsRef = to !== "" && OFFICIAL_DECISION_STATUSES.includes(to);

  return (
    <section aria-labelledby="idea-admin" data-testid="idea-admin" className="rounded-2xl border-2 border-dashed border-brand-primary/60 bg-white p-4 sm:p-5">
      <h2 id="idea-admin" className="flex items-center gap-2 text-lg font-bold text-brand-text">
        <ShieldCheck className="h-5 w-5 text-brand-primary" aria-hidden="true" />
        {t.ideas.admin.title}
      </h2>
      <p className="mt-1 text-sm text-brand-muted">{t.ideas.admin.note}</p>
      {next.length === 0 ? (
        <p className="mt-3 text-sm font-medium text-brand-text">{t.ideas.admin.noNext}</p>
      ) : (
        <form onSubmit={changeStatus} className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="idea-admin-status">
          <div>
            <label htmlFor={ids.status} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.ideas.admin.status}</label>
            <select id={ids.status} name="to_status" value={to} onChange={(e) => setTo(e.target.value as IdeaStatus)} className="form-input min-h-12 py-2">
              {next.map((s) => (
                <option key={s} value={s}>{t.ideas.statuses[s]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.ref} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.ideas.admin.reference}
              {needsRef && <span aria-hidden="true"> *</span>}
            </label>
            <input id={ids.ref} name="official_reference" value={reference} maxLength={500} onChange={(e) => setReference(e.target.value)} required={needsRef} className="form-input" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={ids.remarks} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.ideas.admin.remarks}</label>
            <textarea id={ids.remarks} name="remarks" value={remarks} maxLength={1000} onChange={(e) => setRemarks(e.target.value)} rows={2} className="form-input" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="btn-primary min-h-11 disabled:opacity-60">{t.ideas.admin.change}</button>
          </div>
        </form>
      )}
      <form onSubmit={toggleVisibility} className="mt-5 flex flex-col gap-3 border-t border-brand-border pt-4 sm:flex-row sm:items-end" data-testid="idea-admin-visibility">
        <div className="flex-1">
          <label htmlFor={ids.reason} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.ideas.admin.reason}</label>
          <input id={ids.reason} name="reason" value={reason} minLength={5} maxLength={1000} onChange={(e) => setReason(e.target.value)} required className="form-input" />
        </div>
        <button type="submit" disabled={busy} className="btn-outline min-h-12 disabled:opacity-60">
          {idea.is_published ? t.ideas.admin.hide : t.ideas.admin.show}
        </button>
      </form>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className="mt-3 text-sm font-semibold text-brand-strong">
          {msg.text}
        </p>
      )}
    </section>
  );
}

/** Idea detail: full text, photos, supporters, status timeline and official updates. */
export function IdeaDetailPage() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const { reference = "" } = useParams();
  const location = useLocation();
  const saved = (location.state as IdeaSavedState | null)?.ideaSaved;
  const [idea, setIdea] = useState<IdeaDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [error, setError] = useState("");

  const load = () => {
    setState("loading");
    api<IdeaDetail>(`/ideas/${reference}`)
      .then((d) => {
        setIdea(d);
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
  // Reload when the account changes (supported_by_me / can_support depend on it).
  useEffect(load, [reference, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = (
    <Link to="/ideas" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t.ideas.detail.back}
    </Link>
  );
  if (state === "loading" && !idea) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
        {t.common.loading}
      </p>
    );
  }
  if (state === "missing" || state === "error" || !idea) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
          {state === "missing" ? t.ideas.detail.notFound : error}
          {state === "error" && (
            <button type="button" className="btn-outline" onClick={load}>
              {t.common.retry}
            </button>
          )}
        </div>
      </div>
    );
  }

  const official = idea.history.filter((h) => h.official_reference);
  const by = (h: IdeaDetail["history"][number]) => (h.changed_by === "author" ? t.ideas.detail.byAuthor : h.changed_by === "admin" ? t.ideas.detail.byAdmin : t.ideas.detail.bySystem);

  return (
    <article className="mx-auto max-w-4xl" data-testid="idea-detail">
      {back}
      {saved && (
        <p role="status" data-testid="idea-saved" className="mb-4 flex items-start gap-2 rounded-xl border border-brand-strong bg-white p-4 text-sm font-semibold text-brand-strong">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {saved === "created" ? t.ideas.form.created : t.ideas.form.saved}
        </p>
      )}
      {!idea.is_published && (
        <p role="note" className="mb-4 flex items-start gap-2 rounded-xl border border-brand-text/30 bg-white p-4 text-sm font-medium text-brand-text">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {t.ideas.detail.hiddenNote}
        </p>
      )}

      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <IdeaStatusBadge status={idea.status} />
          <span className="rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-semibold text-brand-strong">{t.ideas.categories[idea.category]}</span>
          <span className="font-mono text-xs text-brand-muted">{idea.reference}</span>
        </div>
        <h1 className="mt-3 text-2xl font-bold leading-tight text-brand-text sm:text-3xl">{idea.title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-brand-muted">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-4 w-4 text-brand-primary" aria-hidden="true" />
            {idea.ward === null ? t.ideas.citywide : wardLabel(t, lang, idea.ward)}
            {idea.location && <> · {idea.location}</>}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="h-4 w-4 text-brand-primary" aria-hidden="true" />
            {fill(t.ideas.submitted, { date: formatDate(idea.created_at, lang) })}
          </span>
        </p>
        {idea.can_edit && (
          <Link to={`/ideas/${idea.reference}/edit`} data-testid="edit-idea" className="btn-outline mt-4 inline-flex min-h-11 items-center gap-2">
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {t.ideas.detail.edit}
          </Link>
        )}
        {idea.can_edit && <p className="mt-2 text-xs text-brand-muted">{t.ideas.form.editNote}</p>}
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {idea.attachments.length > 0 && (
            <section aria-labelledby="idea-photos">
              <h2 id="idea-photos" className="sr-only">{t.ideas.detail.photos}</h2>
              <ul className="grid gap-2 sm:grid-cols-2" data-testid="idea-photos">
                {idea.attachments.map((a, i) => (
                  <li key={a.id} className={idea.attachments.length === 1 ? "sm:col-span-2" : undefined}>
                    <a href={a.url} target="_blank" rel="noopener noreferrer">
                      <img
                        src={a.url}
                        width={a.width}
                        height={a.height}
                        loading={i === 0 ? "eager" : "lazy"}
                        alt={fill(t.ideas.photoAlt, { title: idea.title })}
                        className="h-auto max-h-96 w-full rounded-xl border border-brand-border bg-brand-light object-cover"
                      />
                      <span className="sr-only">{t.common.opensInNewTab}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="idea-desc" className="rounded-2xl border border-brand-border bg-white p-5 sm:p-6">
            <h2 id="idea-desc" className="text-lg font-bold text-brand-text">{t.ideas.detail.description}</h2>
            <p className="mt-2 whitespace-pre-line text-brand-text" data-testid="idea-description">{idea.description}</p>
            <h2 className="mt-5 text-lg font-bold text-brand-text">{t.ideas.detail.benefit}</h2>
            <p className="mt-2 whitespace-pre-line text-brand-text" data-testid="idea-benefit">{idea.expected_benefit}</p>
          </section>

          <section aria-labelledby="idea-official" className="rounded-2xl border border-brand-border bg-white p-5 sm:p-6" data-testid="idea-official">
            <h2 id="idea-official" className="flex items-center gap-2 text-lg font-bold text-brand-text">
              <BadgeCheck className="h-5 w-5 text-brand-primary" aria-hidden="true" />
              {t.ideas.detail.officialUpdates}
            </h2>
            {official.length === 0 ? (
              <p className="mt-2 text-sm text-brand-muted">{t.ideas.detail.noOfficialUpdates}</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {official.map((h, i) => (
                  <li key={i} className="rounded-xl bg-brand-background p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <IdeaStatusBadge status={h.to_status} />
                      <span className="text-brand-muted">{formatDate(h.changed_at, lang)}</span>
                    </div>
                    <p className="mt-2 flex items-start gap-1.5 text-brand-text">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
                      <span>
                        <span className="font-semibold">{t.ideas.detail.officialReference}:</span>{" "}
                        {/^https:\/\//.test(h.official_reference!) ? (
                          <a href={h.official_reference!} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-brand-strong underline">
                            {h.official_reference}
                          </a>
                        ) : (
                          <span className="break-words">{h.official_reference}</span>
                        )}
                      </span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="idea-timeline">
            <h2 id="idea-timeline" className="mb-1 text-lg font-bold text-brand-text">{t.ideas.detail.timeline}</h2>
            <p className="mb-4 flex items-start gap-1.5 text-xs text-brand-muted">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {t.ideas.detail.notOfficial}
            </p>
            <ol className="relative space-y-4 border-l-2 border-brand-border pl-5" data-testid="idea-timeline">
              {idea.history.map((h, i) => (
                <li key={i} className="relative" data-action={h.action}>
                  <span className="absolute -left-[1.72rem] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-deep" aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-2">
                    {h.action === "status" || h.action === "created" ? (
                      <IdeaStatusBadge status={h.to_status} />
                    ) : (
                      <span className="rounded-full border border-brand-border px-2.5 py-0.5 text-xs font-semibold text-brand-text">{t.ideas.detail.actions[h.action]}</span>
                    )}
                    <span className="text-sm text-brand-muted">
                      {formatDateTime(h.changed_at, lang)} · {by(h)}
                    </span>
                  </div>
                  {h.remarks && <p className="mt-1 text-sm text-brand-text">{h.remarks}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <SupportButton
            reference={idea.reference}
            supported={idea.supported_by_me}
            count={idea.support_count}
            canSupport={idea.can_support}
            isMine={idea.is_mine}
            onChange={(s) => setIdea((d) => (d ? { ...d, supported_by_me: s.supported, support_count: s.support_count } : d))}
          />
          <PrototypeNote />
          {user?.role === "admin" && <AdminPanel idea={idea} onSaved={setIdea} />}
        </aside>
      </div>
    </article>
  );
}
