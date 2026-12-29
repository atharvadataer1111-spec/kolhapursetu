import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, ExternalLink, Info, Loader2, UserRound } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { KMC_PAGES } from "~/data/kmcOfficial";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api, ApiError, type ComplaintDetail } from "~/lib/api";
import { errorMessage, formatDateTime } from "~/lib/apiMessages";
import { apiRecipientDesignation, apiRecipientName, DemoPill, localRecipient, StatusBadge } from "./shared";

export type ComplaintCreatedState = { created?: boolean };

export function ComplaintDetailPage() {
  const { reference = "" } = useParams();
  const { t, lang } = useLanguage();
  const created = Boolean((useLocation().state as ComplaintCreatedState | null)?.created);
  const [c, setC] = useState<ComplaintDetail | null>(null);
  const [error, setError] = useState<{ notFound: boolean; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setC(null);
    setError(null);
    api<ComplaintDetail>(`/complaints/${encodeURIComponent(reference)}`)
      .then((d) => !cancelled && setC(d))
      .catch((e) => {
        if (cancelled) return;
        const notFound = e instanceof ApiError && (e.status === 404 || e.status === 422);
        setError({ notFound, message: errorMessage(e, t, lang) });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference]);

  const back = (
    <Link to="/complaints" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t.complaintDetail.back}
    </Link>
  );

  if (error) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <p role="alert" data-testid="complaint-error" className="rounded-xl border border-brand-primary/40 bg-brand-light p-4 font-medium text-brand-strong">
          {error.notFound ? t.complaintDetail.notFound : error.message}
        </p>
      </div>
    );
  }

  if (!c) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <p role="status" className="flex items-center gap-2 py-10 text-brand-muted">
          <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
          {t.common.loading}
        </p>
      </div>
    );
  }

  const rec = localRecipient(c.recipient);
  const recName = apiRecipientName(c.recipient, t, lang);
  const designation = apiRecipientDesignation(c.recipient, t, lang);

  return (
    <div className="mx-auto max-w-3xl" data-testid="complaint-detail">
      {back}

      {created && (
        <div data-testid="complaint-success" role="status" className="mb-6 rounded-2xl border border-brand-primary/50 bg-brand-light p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-brand-strong" aria-hidden="true" />
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-brand-text">{t.complaint.successTitle}</h2>
              <p className="text-brand-text">{fill(t.complaint.successBody, { ref: c.reference, recipient: recName })}</p>
              <p className="text-sm text-brand-muted">{t.complaint.realComplaint}</p>
              <div className="flex flex-wrap gap-3 pt-1">
                <a href={KMC_PAGES.onlineServices} target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex items-center gap-2">
                  {t.complaint.openOfficial}
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">{t.common.opensInNewTab}</span>
                </a>
                <Link to="/grievances" className="btn-outline">
                  {t.complaint.another}
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      <article className="overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm">
        <header className="space-y-2 border-b border-brand-border bg-brand-background p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-brand-muted">{t.complaintDetail.reference}</span>
            <span data-testid="detail-reference" className="font-mono font-bold text-brand-text">
              {c.reference}
            </span>
            <StatusBadge status={c.status} />
            <DemoPill />
          </div>
          <h1 className="text-xl font-bold text-brand-text sm:text-2xl">{c.title}</h1>
        </header>

        <div className="space-y-6 p-5 sm:p-6">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-brand-muted">{t.complaintDetail.category}</dt>
              <dd className="mt-0.5 text-brand-text">{t.complaint.categories[c.category]}</dd>
            </div>
            <div>
              <dt className="font-semibold text-brand-muted">{t.complaintDetail.ward}</dt>
              <dd className="mt-0.5 text-brand-text">{wardLabel(t, lang, c.ward)}</dd>
            </div>
            <div>
              <dt className="font-semibold text-brand-muted">{t.complaintDetail.location}</dt>
              <dd className="mt-0.5 break-words text-brand-text">{c.location}</dd>
            </div>
            <div>
              <dt className="font-semibold text-brand-muted">{t.complaintDetail.recordedOn}</dt>
              <dd className="mt-0.5 text-brand-text">{formatDateTime(c.created_at, lang)}</dd>
            </div>
          </dl>

          <section>
            <h2 className="text-sm font-semibold text-brand-muted">{t.complaintDetail.description}</h2>
            <p className="mt-1 whitespace-pre-line break-words text-brand-text">{c.description}</p>
          </section>

          <section>
            <h2 className="text-sm font-semibold text-brand-muted">{t.complaintDetail.recipient}</h2>
            <div data-testid="detail-recipient" className="mt-2 flex items-center gap-3 rounded-xl border border-brand-border bg-brand-background p-3">
              {rec.kind === "general" ? (
                <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand-primary">
                  <UserRound className="h-6 w-6" aria-hidden="true" />
                </div>
              ) : (
                <img src={rec.photo} alt="" className="h-14 w-12 shrink-0 rounded-lg object-cover object-top" />
              )}
              <div className="min-w-0">
                <p className="font-semibold text-brand-text">{recName}</p>
                {designation && <p className="text-sm text-brand-strong">{designation}</p>}
              </div>
            </div>
            <p className="mt-2 text-sm text-brand-muted">{t.complaint.notDelivered}</p>
          </section>

          {c.attachments.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-brand-muted">{t.complaintDetail.photos}</h2>
              <ul data-testid="detail-photos" className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {c.attachments.map((a, i) => (
                  <li key={a.id}>
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block overflow-hidden rounded-lg border border-brand-border bg-brand-background"
                      aria-label={fill(t.complaintDetail.openPhoto, { n: i + 1 })}
                    >
                      <img src={a.url} alt="" loading="lazy" width={a.width} height={a.height} className="aspect-[4/3] w-full object-cover" />
                    </a>
                    <p className="mt-1 truncate text-xs text-brand-muted">{a.original_name}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </article>

      <section aria-labelledby="timeline-title" className="mt-8">
        <h2 id="timeline-title" className="text-lg font-bold text-brand-text">
          {t.complaintDetail.timelineTitle}
        </h2>
        <p className="mt-1 flex items-start gap-2 text-sm text-brand-muted">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
          {t.complaintDetail.timelineNote}
        </p>
        <ol data-testid="status-timeline" className="mt-4 space-y-0">
          {c.history.map((h, i) => {
            const last = i === c.history.length - 1;
            return (
              <li key={`${h.to_status}-${h.changed_at}-${i}`} className="relative flex gap-4 pb-6 last:pb-0">
                {!last && <span className="absolute left-[11px] top-6 h-full w-0.5 bg-brand-border" aria-hidden="true" />}
                <span
                  className={`relative mt-0.5 h-6 w-6 shrink-0 rounded-full border-4 ${last ? "border-brand-light bg-brand-primary" : "border-white bg-brand-strong/60"}`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 rounded-xl border border-brand-border bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={h.to_status} />
                    <time dateTime={h.changed_at} className="text-xs text-brand-muted">
                      {formatDateTime(h.changed_at, lang)}
                    </time>
                  </div>
                  <p className="mt-1 text-sm text-brand-muted">{t.complaintDetail.changedBy[h.changed_by]}</p>
                  {h.remarks && (
                    <p className="mt-1 break-words text-sm text-brand-text">
                      <span className="font-semibold">{t.complaintDetail.remarks}:</span> {h.remarks}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
