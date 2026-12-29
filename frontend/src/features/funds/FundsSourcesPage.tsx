import type { ReactNode } from "react";
import { ExternalLink, FileSpreadsheet, SearchX } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import type { FundSource } from "./api";
import { DemoBadge, ErrorBox, LoadingRow, useFunds, VerificationBadge } from "./components";
import { day } from "./format";

function SourceCard({ s }: { s: FundSource }) {
  const { t, lang } = useLanguage();
  const row = (label: string, value: ReactNode) => (
    <div className="grid gap-0.5 sm:grid-cols-[10rem_1fr] sm:gap-3">
      <dt className="text-brand-muted">{label}</dt>
      <dd className="min-w-0 break-words text-brand-text">{value}</dd>
    </div>
  );
  return (
    <li data-testid={`source-${s.code}`} className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-brand-text">{lang === "mr" && s.title_mr ? s.title_mr : s.title_en}</h3>
          <div className="mt-1.5">{s.is_demo ? <DemoBadge /> : <VerificationBadge status="verified" date={s.last_verified_on} />}</div>
        </div>
      </div>
      <dl className="mt-4 space-y-2 text-sm">
        {row(t.funds.sources.publisher, s.publisher)}
        {s.url &&
          row(
            t.funds.sources.link,
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all font-semibold text-brand-strong underline">
              {s.url}
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">{t.common.opensInNewTab}</span>
            </a>,
          )}
        {s.file_name && row(t.funds.sources.file, <span className="font-mono text-xs">{s.file_name}</span>)}
        {s.file_sha256 && row(t.funds.sources.checksum, <span className="break-all font-mono text-xs">{s.file_sha256}</span>)}
        {!s.is_demo && row(t.funds.sources.published, s.published_on ? day(s.published_on, lang) : t.funds.sources.notPrinted)}
        {s.retrieved_on && row(t.funds.sources.retrieved, day(s.retrieved_on, lang))}
        {s.notes && row(t.funds.sources.notes, <span lang="en">{s.notes}</span>)}
      </dl>
    </li>
  );
}

export function FundsSourcesPage() {
  const { t } = useLanguage();
  const { data, error, loading, reload } = useFunds<FundSource[]>("/funds/sources");
  return (
    <div data-testid="funds-sources">
      <h2 className="text-2xl font-bold text-brand-text">{t.funds.sources.heading}</h2>
      <p className="mb-6 mt-2 max-w-3xl text-brand-muted">{t.funds.sources.intro}</p>
      {error && <ErrorBox message={error.message} onRetry={reload} />}
      {loading && !data && <LoadingRow />}
      {data && (
        <div className="space-y-8">
          <section aria-labelledby="src-official">
            <h3 id="src-official" className="mb-3 text-xl font-bold text-brand-text">{t.funds.sources.official}</h3>
            <ul className="space-y-3">
              {data.filter((s) => !s.is_demo).map((s) => (
                <SourceCard key={s.id} s={s} />
              ))}
            </ul>
          </section>
          <section aria-labelledby="src-missing" className="rounded-2xl border border-dashed border-brand-primary/60 bg-white p-4 sm:p-5" data-testid="sources-not-found">
            <h3 id="src-missing" className="flex items-center gap-2 text-lg font-bold text-brand-text">
              <SearchX className="h-5 w-5 text-brand-primary" aria-hidden="true" />
              {t.funds.sources.notFoundHeading}
            </h3>
            <p className="mt-2 text-sm text-brand-text">{t.funds.sources.notFoundBody}</p>
            <p className="mt-2 text-sm font-semibold text-brand-text">{t.funds.sources.limits}</p>
          </section>
          <section aria-labelledby="src-demo">
            <h3 id="src-demo" className="mb-3 text-xl font-bold text-brand-text">{t.funds.sources.demo}</h3>
            <ul className="space-y-3">
              {data.filter((s) => s.is_demo).map((s) => (
                <SourceCard key={s.id} s={s} />
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
