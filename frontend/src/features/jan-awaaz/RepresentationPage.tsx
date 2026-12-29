import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Download, Loader2, Printer } from "lucide-react";
import { useLanguage, type Language } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { fill } from "~/features/representatives/recipients";
import { api, API_BASE } from "~/lib/api";
import { errorMessage, formatDate } from "~/lib/apiMessages";
import type { Representation } from "./api";
import { noteText, recipientName } from "./IssueDetailPage";
import { stringsFor } from "./strings";

/**
 * Print-friendly collective representation, rendered from the frozen content stored at
 * escalation/verification time. The document language is chosen independently of the site
 * language. No KMC logo, seal or signature is shown; the independence disclaimer always is.
 */
export function RepresentationPage() {
  const { lang: siteLang, t } = useLanguage();
  const { reference = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const docLang: Language = params.get("lang") === "mr" ? "mr" : params.get("lang") === "en" ? "en" : siteLang;
  const s = stringsFor(docLang);
  const ui = stringsFor(siteLang);
  const [rep, setRep] = useState<Representation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Representation>(`/jan-awaaz/issues/${reference}/representation`)
      .then(setRep)
      .catch((e) => setError(errorMessage(e, t, siteLang)));
  }, [reference]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = (
    <Link to={`/jan-awaaz/issues/${reference}`} className="print-hide mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {ui.representation.back}
    </Link>
  );
  if (error) {
    return (
      <div className="mx-auto max-w-3xl">
        {back}
        <p role="alert" className="rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">{error}</p>
      </div>
    );
  }
  if (!rep) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
        {t.common.loading}
      </p>
    );
  }

  const c = rep.content;
  const n = (v: number | string) => localizeDigits(String(v), docLang);
  const area = c.scope === "citywide" || c.ward === null ? s.citywide : `${s.prabhag} ${n(c.ward)}`;
  const field = (label: string, value: string) => (
    <div className="grid grid-cols-[10rem_1fr] gap-3 py-1 text-sm print:grid-cols-[9rem_1fr]">
      <dt className="font-semibold text-brand-muted">{label}</dt>
      <dd className="text-brand-text">{value}</dd>
    </div>
  );
  const section = (heading: string, body: string | null) =>
    body ? (
      <section className="break-inside-avoid-page">
        <h2 className="mt-5 border-b border-brand-border pb-1 text-base font-bold text-brand-strong">{heading}</h2>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-brand-text">{body}</p>
      </section>
    ) : null;

  return (
    <div className="mx-auto max-w-4xl" data-print-root data-testid="representation" lang={docLang}>
      {back}
      <div className="print-hide mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-brand-border bg-white p-3" lang={siteLang}>
        <span className="text-sm font-semibold text-brand-text">{ui.representation.language}</span>
        <div role="group" aria-label={ui.representation.language} className="inline-flex rounded-full border border-brand-border p-0.5">
          {(["en", "mr"] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={docLang === l}
              data-testid={`rep-lang-${l}`}
              onClick={() => setParams({ lang: l }, { replace: true })}
              className={clsx("min-h-9 rounded-full px-3 text-sm font-semibold", docLang === l ? "bg-brand-strong text-white" : "text-brand-text hover:bg-brand-light")}
            >
              {l === "en" ? "English" : "मराठी"}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => window.print()} className="btn-outline inline-flex min-h-10 items-center gap-2" data-testid="rep-print">
          <Printer className="h-4 w-4" aria-hidden="true" />
          {ui.representation.print}
        </button>
        <a href={`${API_BASE}/jan-awaaz/issues/${c.reference}/representation.pdf?lang=${docLang}`} className="btn-primary inline-flex min-h-10 items-center gap-2" data-testid="rep-pdf" download>
          <Download className="h-4 w-4" aria-hidden="true" />
          {ui.representation.pdf}
        </a>
      </div>

      <article className="rounded-2xl border border-brand-border bg-white p-6 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none sm:p-10">
        <div className="-mx-6 -mt-6 mb-6 h-1.5 rounded-t-2xl bg-brand-primary print:mx-0 print:mt-0 sm:-mx-10 sm:-mt-10" aria-hidden="true" />
        <p className="text-xl font-bold tracking-wide text-brand-strong">{s.representation.brand}</p>
        <h1 className="mt-1 text-base font-bold text-brand-text">{s.representation.module}</h1>
        <p className="mt-3 rounded-lg bg-brand-light py-2 text-center text-sm font-bold text-brand-strong" data-testid="rep-priority">{s.representation.priority}</p>
        <p className={clsx("mt-3 text-sm font-semibold", rep.kind === "final" ? "text-brand-text" : "text-brand-strong")} data-testid="rep-status" data-kind={rep.kind}>
          {rep.kind === "final" ? s.representation.final : s.representation.draft}
        </p>

        <dl className="mt-5">
          {field(s.representation.reference, c.reference)}
          {field(s.representation.version, `${n(c.version)} (${s.detail.kinds[c.kind]})`)}
          {field(s.representation.generated, formatDate(c.generated_at, docLang))}
          {field(s.representation.subject, c.title)}
          {field(s.form.categoryLabel, s.categories[c.category])}
          {field(s.representation.area, area)}
          {field(s.form.locationLabel, c.location)}
          {c.location_details && field(s.detail.locationDetails, c.location_details)}
          {field(s.representation.raisedOn, formatDate(c.raised_on, docLang))}
          {field(s.representation.verificationStatus, s.verification[c.verification_status])}
        </dl>

        {section(
          s.detail.progressTitle,
          fill(s.representation.supportLine, { at: n(c.support_at_threshold), thr: n(c.threshold_required), date: formatDate(c.threshold_reached_at, docLang), now: n(c.support_count) }),
        )}
        {section(s.detail.description, c.description)}
        {section(s.detail.impact, c.community_impact)}
        {section(s.detail.requested, c.requested_action)}
        {section(s.detail.supporting, c.supporting_info)}

        {c.photos.length > 0 && (
          <section className="break-inside-avoid-page">
            <h2 className="mt-5 border-b border-brand-border pb-1 text-base font-bold text-brand-strong">{s.representation.photos}</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {c.photos.map((p) => (
                <img key={p.id} src={p.url} width={p.width} height={p.height} alt={fill(s.photoAlt, { title: c.title })} className="h-auto max-h-72 w-full rounded-lg border border-brand-border object-cover" />
              ))}
            </div>
          </section>
        )}

        <section>
          <h2 className="mt-5 border-b border-brand-border pb-1 text-base font-bold text-brand-strong">{s.detail.recipientsTitle}</h2>
          <p className="mt-2 text-xs text-brand-muted">{s.detail.recipientsNote}</p>
          <table className="mt-3 w-full border-collapse text-left text-sm" data-testid="rep-recipients">
            <thead>
              <tr className="bg-brand-light">
                <th scope="col" className="p-2 font-semibold text-brand-text">{s.representation.name}</th>
                <th scope="col" className="p-2 font-semibold text-brand-text">{s.representation.designation}</th>
                <th scope="col" className="p-2 font-semibold text-brand-text">{s.representation.basis}</th>
              </tr>
            </thead>
            <tbody>
              {c.recipients.map((r) => (
                <tr key={r.position} className="break-inside-avoid border-b border-brand-border align-top">
                  <td className="p-2 text-brand-text">{recipientName(r, docLang) ?? "—"}</td>
                  <td className="p-2 text-brand-text">
                    {docLang === "mr" ? r.designation_mr : r.designation_en}
                    {!r.is_verified && <span className="block text-xs text-brand-muted">{s.detail.unverified}</span>}
                  </td>
                  <td className="p-2 text-brand-muted">{r.reasons.map((x) => s.detail.reasons[x]).join("; ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.recipient_notes.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-bold text-brand-text">{s.representation.notesTitle}</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-brand-text">
                {c.recipient_notes.map((x, i) => (
                  <li key={i}>{noteText(x, s, docLang)}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        <p className="mt-6 text-xs text-brand-muted">{s.representation.privacy}</p>
        <p className="mt-2 rounded-lg bg-brand-light p-3 text-xs text-brand-text" data-testid="rep-disclaimer">{s.representation.disclaimer}</p>
      </article>

      {rep.versions.length > 1 && (
        <p className="print-hide mt-3 text-xs text-brand-muted" lang={siteLang}>
          {ui.representation.versions}: {rep.versions.map((v) => `${localizeDigits(String(v.version), siteLang)} (${ui.detail.kinds[v.kind]}, ${formatDate(v.created_at, siteLang)})`).join(" · ")}
        </p>
      )}
    </div>
  );
}
