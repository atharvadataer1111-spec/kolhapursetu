import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, Info } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { MEASURES, type FundYear, type MeasureTotals, type ProjectList, type WardDetail, type WardsOverview } from "./api";
import { BarList, DatasetToggle, DemoBanner, ErrorBox, FilterRow, FySelect, LoadingRow, MeasureTile, Segmented, SourceNote, useFunds } from "./components";
import { fyLabel, num, rupeesFull } from "./format";
import { carry, useFundsParams } from "./params";
import { ProjectCard } from "./FundsProjectsPage";

function OfficialMissing({ text }: { text: string }) {
  return (
    <p role="note" data-testid="official-missing" className="mb-5 flex items-start gap-3 rounded-xl border border-dashed border-brand-primary/60 bg-white p-4 text-sm font-medium text-brand-text">
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
      {text}
    </p>
  );
}

/** B. All 20 prabhags for one financial year and one dataset. */
export function FundsWardsPage() {
  const { t, lang } = useLanguage();
  const years = useFunds<FundYear[]>("/funds/years");
  const { fy, codes, dataset, measure, set, params } = useFundsParams(years.data);
  const data = useFunds<WardsOverview>(fy ? `/funds/wards?fy=${fy}&dataset=${dataset}` : null);
  if (years.error) return <ErrorBox message={years.error.message} onRetry={years.reload} />;
  if (!fy) return <LoadingRow />;
  const d = data.data && data.data.financial_year === fy && data.data.dataset === dataset ? data.data : null;
  const hasFigures = d ? d.wards.some((w) => MEASURES.some((m) => w.totals[m] !== null)) : false;
  const q = carry(params);

  return (
    <div data-testid="funds-prabhags">
      <h2 className="text-2xl font-bold text-brand-text">{t.funds.prabhags.heading}</h2>
      <p className="mb-5 mt-2 max-w-3xl text-brand-muted">{t.funds.prabhags.intro}</p>
      <FilterRow>
        <FySelect value={fy} years={codes} onChange={(v) => set("fy", v)} />
        <DatasetToggle value={dataset} onChange={(v) => set("dataset", v === "official" ? null : v)} />
      </FilterRow>
      {dataset === "demo" && <DemoBanner />}
      {data.error && <ErrorBox message={data.error.message} onRetry={data.reload} />}
      {data.loading && !d && <LoadingRow />}
      {d && (
        <>
          {dataset === "official" && !hasFigures && <OfficialMissing text={t.funds.prabhags.noOfficial} />}
          {hasFigures ? (
            <>
              <div className="mb-4">
                <Segmented
                  label={t.funds.prabhags.measureChoice}
                  value={measure}
                  testid="ward-measure"
                  onChange={(v) => set("measure", v)}
                  options={MEASURES.map((m) => ({ value: m, label: t.funds.measures[m] }))}
                />
              </div>
              <BarList
                testid="ward-chart"
                title={`${fill(t.funds.prabhags.chartTitle, { measure: t.funds.measures[measure], fy: fyLabel(fy, lang) })}${dataset === "demo" ? ` — ${t.funds.demoBadge}` : ""}`}
                rows={d.wards.map((w) => ({
                  key: String(w.ward),
                  label: wardLabel(t, lang, w.ward),
                  sublabel: fill(t.funds.prabhags.projects, { n: num(w.projects, lang) }),
                  value: w.totals[measure] === null ? null : Number(w.totals[measure]),
                  href: `/funds/prabhags/${w.ward}${q}`,
                }))}
              />
            </>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="ward-list">
              {d.wards.map((w) => (
                <li key={w.ward}>
                  <Link
                    to={`/funds/prabhags/${w.ward}${q}`}
                    className="flex min-h-12 items-center justify-between rounded-xl border border-brand-border bg-white px-4 py-3 font-semibold text-brand-text hover:border-brand-primary"
                  >
                    {wardLabel(t, lang, w.ward)}
                    <ChevronRight className="h-4 w-4 text-brand-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <SourceNote sources={d.sources} />
        </>
      )}
    </div>
  );
}

function TotalsTable({ rows, head }: { rows: { key: string; label: string; totals: MeasureTotals }[]; head: string }) {
  const { t, lang } = useLanguage();
  return (
    <div className="overflow-x-auto rounded-2xl border border-brand-border bg-white">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr className="border-b border-brand-border text-brand-muted">
            <th scope="col" className="px-4 py-2.5 font-semibold">{head}</th>
            {MEASURES.map((m) => (
              <th key={m} scope="col" className="px-3 py-2.5 text-right font-semibold">{t.funds.measures[m]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-brand-border/60 last:border-0">
              <th scope="row" className="px-4 py-2.5 font-medium text-brand-text">{r.label}</th>
              {MEASURES.map((m) => (
                <td key={m} className={r.totals[m] === null ? "px-3 py-2.5 text-right text-brand-muted" : "whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-brand-text"}>
                  {r.totals[m] === null ? t.funds.noRecord : rupeesFull(r.totals[m]!, lang)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One prabhag: allocations by category, year-by-year comparison and its projects. */
export function FundsWardDetailPage() {
  const { t, lang } = useLanguage();
  const { ward } = useParams();
  const n = Number(ward);
  const years = useFunds<FundYear[]>("/funds/years");
  const { fy, codes, dataset, measure, set, params } = useFundsParams(years.data);
  const valid = Number.isInteger(n) && n >= 1 && n <= 99;
  const data = useFunds<WardDetail>(fy && valid ? `/funds/wards/${n}?fy=${fy}&dataset=${dataset}` : null);
  const projects = useFunds<ProjectList>(valid ? `/funds/projects?dataset=${dataset}&ward=${n}&limit=50` : null);
  const q = carry(params);

  const back = (
    <Link to={`/funds/prabhags${carry(params, ["fy", "dataset", "measure"])}`} className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t.funds.prabhags.allPrabhags}
    </Link>
  );
  if (!valid || data.error?.status === 404) {
    return (
      <div>
        {back}
        <ErrorBox message={t.funds.prabhags.notFound} />
      </div>
    );
  }
  if (years.error) return <ErrorBox message={years.error.message} onRetry={years.reload} />;
  if (!fy) return <LoadingRow />;
  const d = data.data && data.data.financial_year === fy && data.data.dataset === dataset && data.data.ward === n ? data.data : null;
  const hasFigures = d ? MEASURES.some((m) => d.totals[m] !== null) : false;
  const pl = projects.data && projects.data.dataset === dataset ? projects.data : null;

  return (
    <div data-testid="funds-prabhag-detail">
      {back}
      <h2 className="text-2xl font-bold text-brand-text">{wardLabel(t, lang, n)}</h2>
      <div className="mt-4">
        <FilterRow>
          <FySelect value={fy} years={codes} onChange={(v) => set("fy", v)} />
          <DatasetToggle value={dataset} onChange={(v) => set("dataset", v === "official" ? null : v)} />
        </FilterRow>
      </div>
      {dataset === "demo" && <DemoBanner />}
      {data.error && <ErrorBox message={data.error.message} onRetry={data.reload} />}
      {data.loading && !d && <LoadingRow />}
      {d && (
        <div className="space-y-8">
          {dataset === "official" && !hasFigures && <OfficialMissing text={t.funds.prabhags.noOfficial} />}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {MEASURES.map((m) => (
              <MeasureTile key={m} measure={m} value={d.totals[m]} state={dataset === "official" ? "notPublished" : "noRecord"} demo={dataset === "demo"} />
            ))}
          </div>

          {d.categories.length > 0 && (
            <section aria-labelledby="by-category" className="space-y-4">
              <h3 id="by-category" className="text-xl font-bold text-brand-text">
                {t.funds.prabhags.byCategory} · {fill(t.funds.fyShort, { fy: fyLabel(fy, lang) })}
              </h3>
              <Segmented
                label={t.funds.prabhags.measureChoice}
                value={measure}
                testid="category-measure"
                onChange={(v) => set("measure", v)}
                options={MEASURES.map((m) => ({ value: m, label: t.funds.measures[m] }))}
              />
              <BarList
                testid="ward-categories"
                title={`${t.funds.measures[measure]} — ${wardLabel(t, lang, n)}${dataset === "demo" ? ` — ${t.funds.demoBadge}` : ""}`}
                rows={d.categories.map((c) => ({ key: c.category, label: t.funds.categories[c.category], value: c.totals[measure] === null ? null : Number(c.totals[measure]) }))}
              />
              <TotalsTable head={t.funds.prabhags.category} rows={d.categories.map((c) => ({ key: c.category, label: t.funds.categories[c.category], totals: c.totals }))} />
            </section>
          )}

          {d.years.length > 0 && (
            <section aria-labelledby="by-year" className="space-y-3" data-testid="ward-years">
              <h3 id="by-year" className="text-xl font-bold text-brand-text">
                {t.funds.prabhags.byYear}
              </h3>
              <p className="text-sm text-brand-muted">{t.funds.prabhags.byYearNote}</p>
              <TotalsTable
                head={t.funds.fy}
                rows={d.years.map((y) => ({ key: y.financial_year, label: fill(t.funds.fyShort, { fy: fyLabel(y.financial_year, lang) }), totals: y.totals }))}
              />
            </section>
          )}

          <SourceNote sources={d.sources} />
        </div>
      )}

      <section aria-labelledby="ward-projects" className="mt-10">
        <h3 id="ward-projects" className="mb-3 text-xl font-bold text-brand-text">
          {t.funds.prabhags.projectsHeading}
        </h3>
        {projects.error && <ErrorBox message={projects.error.message} onRetry={projects.reload} />}
        {pl && pl.total === 0 && <p className="text-sm text-brand-muted">{dataset === "official" ? t.funds.projects.noOfficial : t.funds.projects.empty}</p>}
        <ul className="space-y-3">
          {pl?.items.map((p) => (
            <li key={p.code}>
              <ProjectCard p={p} query={q} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
