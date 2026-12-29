import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Download, ExternalLink, FileText, ImageIcon, MapPin } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { MEASURES, type ProjectDetail, type ProjectDocument } from "./api";
import { BarList, DemoBanner, ErrorBox, LoadingRow, MeasureTile, ProjectStatusBadge, SourceNote, useFunds, VerificationBadge } from "./components";
import { day, fyLabel, num, rupeesFull } from "./format";
import { carry } from "./params";

function DocumentItem({ d, evidence }: { d: ProjectDocument; evidence: boolean }) {
  const { t, lang } = useLanguage();
  const title = lang === "mr" && d.title_mr ? d.title_mr : d.title_en;
  const image = d.content_type?.startsWith("image/");
  const href = d.file_url ?? d.url;
  return (
    <li data-testid={`document-${d.id}`} className="rounded-xl border border-brand-border bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        {image && d.file_url ? (
          <img src={d.file_url} alt={title} loading="lazy" className="h-auto w-full max-w-xs rounded-lg border border-brand-border sm:w-48" />
        ) : (
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-brand-light text-brand-strong">
            {image ? <ImageIcon className="h-6 w-6" aria-hidden="true" /> : <FileText className="h-6 w-6" aria-hidden="true" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-semibold text-brand-strong">{t.funds.project.kinds[d.kind]}</span>
            {evidence && <span className="rounded-full border border-brand-strong px-2.5 py-0.5 text-xs font-semibold text-brand-strong">{t.funds.project.evidence}</span>}
            <VerificationBadge status={d.verification_status} demo={d.is_demo} />
          </div>
          <p className="mt-1.5 font-semibold text-brand-text">{title}</p>
          {d.record_date && <p className="text-xs text-brand-muted">{day(d.record_date, lang)}</p>}
          {d.credit && <p className="text-xs text-brand-muted">{fill(t.funds.project.credit, { credit: d.credit })}</p>}
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong underline"
            >
              {d.content_type === "application/pdf" ? <Download className="h-4 w-4" aria-hidden="true" /> : <ExternalLink className="h-4 w-4" aria-hidden="true" />}
              {d.content_type === "application/pdf" ? t.funds.project.download : t.funds.project.open}
              <span className="sr-only">{t.common.opensInNewTab}</span>
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

/** D. One project: overview, money by measure, progress, timeline, documents and sources. */
export function FundsProjectDetailPage() {
  const { t, lang } = useLanguage();
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  const valid = /^[A-Za-z0-9-]{3,32}$/.test(code);
  const { data: p, error, loading, reload } = useFunds<ProjectDetail>(valid ? `/funds/projects/${code}` : null);

  const back = (
    <Link to={`/funds/projects${carry(params, ["dataset"])}`} className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t.funds.project.back}
    </Link>
  );
  if (!valid || error?.status === 404) {
    return (
      <div>
        {back}
        <ErrorBox message={t.funds.project.notFound} />
      </div>
    );
  }
  if (error) return <ErrorBox message={error.message} onRetry={reload} />;
  if (loading || !p) return <LoadingRow />;

  const name = lang === "mr" ? p.name_mr : p.name_en;
  const description = lang === "mr" ? p.description_mr : p.description_en;
  const completion = p.status === "completed" ? p.history.find((h) => h.to_status === "completed") : undefined;
  const evidenceIds = new Set(p.history.map((h) => h.evidence_document_id).filter(Boolean));
  const evidenceDoc = completion?.evidence_document_id ? p.documents.find((d) => d.id === completion.evidence_document_id) : undefined;
  const present = MEASURES.filter((m) => p.totals[m] !== null);

  return (
    <article data-testid="funds-project-detail">
      {back}
      {p.is_demo && <DemoBanner />}
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-brand-muted">{p.code}</span>
          <ProjectStatusBadge status={p.status} />
          <VerificationBadge status={p.verification_status} date={p.last_verified_on} demo={p.is_demo} />
        </div>
        <h2 className="mt-2 text-2xl font-bold text-brand-text sm:text-3xl">{name}</h2>
        <p className="mt-2 max-w-3xl text-brand-muted">{description}</p>
      </header>

      <section aria-labelledby="p-overview" className="mb-8">
        <h3 id="p-overview" className="sr-only">{t.funds.project.overview}</h3>
        <dl className="grid gap-3 rounded-2xl border border-brand-border bg-white p-4 text-sm sm:grid-cols-2 sm:p-5">
          <div>
            <dt className="text-brand-muted">{t.funds.project.category}</dt>
            <dd className="font-semibold text-brand-text">{t.funds.categories[p.category]}</dd>
          </div>
          <div>
            <dt className="text-brand-muted">{t.funds.project.fy}</dt>
            <dd className="font-semibold text-brand-text">{fill(t.funds.fyShort, { fy: fyLabel(p.financial_year, lang) })}</dd>
          </div>
          <div>
            <dt className="text-brand-muted">{t.funds.project.prabhag}</dt>
            <dd className="font-semibold text-brand-text">
              {p.ward !== null ? (
                <Link to={`/funds/prabhags/${p.ward}${p.is_demo ? "?dataset=demo" : ""}`} className="text-brand-strong underline">
                  {wardLabel(t, lang, p.ward)}
                </Link>
              ) : (
                "—"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-brand-muted">{t.funds.project.location}</dt>
            <dd className="flex items-start gap-1 font-semibold text-brand-text">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
              {p.location}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="p-money" className="mb-8 space-y-4" data-testid="project-financial">
        <div>
          <h3 id="p-money" className="text-xl font-bold text-brand-text">{t.funds.project.financial}</h3>
          <p className="mt-1 text-sm text-brand-muted">{t.funds.project.financialIntro}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MEASURES.map((m) => (
            <MeasureTile key={m} measure={m} value={p.totals[m]} state="noRecord" demo={p.is_demo} />
          ))}
        </div>
        {present.length >= 2 && (
          <BarList
            testid="project-measures"
            title={`${t.funds.project.financial}${p.is_demo ? ` — ${t.funds.demoBadge}` : ""}`}
            rows={MEASURES.map((m) => ({ key: m, label: t.funds.measures[m], value: p.totals[m] === null ? null : Number(p.totals[m]) }))}
          />
        )}
        <div className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="project-remaining">
          <h4 className="font-semibold text-brand-text">{t.funds.project.remainingHeading}</h4>
          {p.remaining.approved_not_spent === null && p.remaining.released_not_spent === null ? (
            <p className="mt-1 text-sm text-brand-muted">{t.funds.project.remainingNone}</p>
          ) : (
            <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              {(["approved_not_spent", "released_not_spent"] as const).map((k) => (
                <div key={k}>
                  <dt className="text-brand-muted">{k === "approved_not_spent" ? t.funds.project.approvedNotSpent : t.funds.project.releasedNotSpent}</dt>
                  <dd className="font-semibold tabular-nums text-brand-text">{p.remaining[k] === null ? t.funds.noRecord : rupeesFull(p.remaining[k]!, lang)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {p.transactions.length > 0 && (
          <div className="overflow-x-auto rounded-2xl border border-brand-border bg-white">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <caption className="px-4 pt-3 text-left font-semibold text-brand-text">{t.funds.project.transactions}</caption>
              <thead>
                <tr className="border-b border-brand-border text-brand-muted">
                  <th scope="col" className="px-4 py-2 font-semibold">{t.funds.project.date}</th>
                  <th scope="col" className="px-3 py-2 font-semibold">{t.funds.project.measure}</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">{t.funds.amount}</th>
                  <th scope="col" className="px-3 py-2 font-semibold">{t.funds.project.reference}</th>
                </tr>
              </thead>
              <tbody>
                {p.transactions.map((x) => (
                  <tr key={x.id} className="border-b border-brand-border/60 last:border-0">
                    <td className="whitespace-nowrap px-4 py-2">{day(x.transaction_date, lang)}</td>
                    <td className="px-3 py-2">{t.funds.measures[x.kind]}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{rupeesFull(x.amount, lang)}</td>
                    <td className="px-3 py-2 font-mono text-xs text-brand-muted">{x.reference_no ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="p-progress" className="mb-8 rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="project-progress">
        <h3 id="p-progress" className="text-xl font-bold text-brand-text">{t.funds.project.progressHeading}</h3>
        {p.progress_percent !== null && p.progress_reported_on ? (
          <div className="mt-3">
            <div className="h-2 w-full rounded-full bg-brand-light" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.progress_percent} aria-label={t.funds.project.progressHeading}>
              <div className="h-2 rounded-full bg-brand-deep" style={{ width: `${p.progress_percent}%` }} />
            </div>
            <p className="mt-2 text-sm text-brand-text">{fill(t.funds.project.progressValue, { n: num(p.progress_percent, lang), date: day(p.progress_reported_on, lang) })}</p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-brand-muted">{t.funds.project.noProgress}</p>
        )}
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {p.start_date && (
            <div>
              <dt className="text-brand-muted">{t.funds.project.started}</dt>
              <dd className="font-semibold text-brand-text">{day(p.start_date, lang)}</dd>
            </div>
          )}
          {p.status === "completed" && p.completion_date && evidenceDoc && (
            <div>
              <dt className="text-brand-muted">{t.funds.project.completed}</dt>
              <dd className="font-semibold text-brand-text">{day(p.completion_date, lang)}</dd>
            </div>
          )}
        </dl>
        {p.status === "completed" && evidenceDoc ? (
          <p className="mt-2 text-sm text-brand-muted" data-testid="completion-evidence">
            {t.funds.project.completedEvidence} <span className="font-semibold text-brand-text">{lang === "mr" && evidenceDoc.title_mr ? evidenceDoc.title_mr : evidenceDoc.title_en}</span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-brand-muted">{t.funds.project.notCompleted}</p>
        )}
      </section>

      <section aria-labelledby="p-timeline" className="mb-8">
        <h3 id="p-timeline" className="mb-3 text-xl font-bold text-brand-text">{t.funds.project.timeline}</h3>
        <ol className="relative space-y-4 border-l-2 border-brand-border pl-5" data-testid="project-timeline">
          {p.history.map((h, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[1.72rem] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-deep" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-2">
                <ProjectStatusBadge status={h.to_status} />
                {h.reported_on && (
                  <span className="inline-flex items-center gap-1 text-sm text-brand-muted">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    {day(h.reported_on, lang)}
                  </span>
                )}
              </div>
              {h.remarks && <p className="mt-1 text-sm text-brand-muted">{h.remarks}</p>}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="p-docs" className="mb-8">
        <h3 id="p-docs" className="mb-3 text-xl font-bold text-brand-text">{t.funds.project.documents}</h3>
        {p.documents.length === 0 ? (
          <p className="text-sm text-brand-muted">{t.funds.project.noDocuments}</p>
        ) : (
          <ul className="space-y-3">
            {p.documents.map((d) => (
              <DocumentItem key={d.id} d={d} evidence={evidenceIds.has(d.id)} />
            ))}
          </ul>
        )}
      </section>

      <SourceNote sources={p.sources} />
    </article>
  );
}
