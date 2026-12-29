import { useEffect, useId, useState } from "react";
import { Search } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { fill } from "~/features/representatives/recipients";
import { api } from "~/lib/api";
import { MEASURES, type BudgetLine, type BudgetLines, type BudgetSummary, type FundYear, type WardsOverview } from "./api";
import { BarList, DemoBanner, ErrorBox, FilterRow, FySelect, LoadingRow, MeasureTile, Segmented, SourceNote, useFunds, VerificationBadge } from "./components";
import { fyLabel, num, rupeesFull, rupeesShort } from "./format";
import { useFundsParams } from "./params";

const PAGE = 20;

/** A. Budget overview: the official annual budget estimate for one financial year, plus a labelled demo breakdown. */
export function FundsOverviewPage() {
  const { t, lang } = useLanguage();
  const years = useFunds<FundYear[]>("/funds/years");
  const { fy, codes, set, measure } = useFundsParams(years.data);
  const officialYears = (years.data ?? []).filter((y) => y.official_budget_lines > 0).map((y) => y.code);
  const summary = useFunds<BudgetSummary>(fy ? `/funds/budget/${fy}` : null);
  const demo = useFunds<WardsOverview>(fy ? `/funds/wards?fy=${fy}&dataset=demo` : null);

  if (years.error) return <ErrorBox message={years.error.message} onRetry={years.reload} />;
  if (!fy) return <LoadingRow />;
  const s = summary.data && summary.data.financial_year === fy ? summary.data : null;
  const fyText = fyLabel(fy, lang);

  return (
    <div data-testid="funds-overview">
      <FilterRow>
        <FySelect value={fy} years={officialYears.length ? officialYears : codes} onChange={(v) => set("fy", v)} />
      </FilterRow>

      {summary.error && <ErrorBox message={summary.error.status === 404 ? t.funds.overview.noBudget : summary.error.message} onRetry={summary.reload} />}
      {summary.loading && !s && <LoadingRow />}

      {s && (
        <section aria-labelledby="budget-heading" className="space-y-8">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="budget-heading" className="text-2xl font-bold text-brand-text">
                {fill(t.funds.overview.heading, { fy: fyText })}
              </h2>
              <VerificationBadge status="verified" date={s.source.last_verified_on} />
            </div>
            <p className="mt-2 max-w-3xl text-brand-muted">{t.funds.overview.intro}</p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div data-testid="budget-receipts" className="rounded-2xl border border-brand-border bg-white p-5">
                <p className="text-sm font-semibold text-brand-muted">{t.funds.overview.receipts}</p>
                <p className="mt-1 text-3xl font-bold text-brand-text sm:text-4xl">{rupeesShort(s.receipts_total, lang, t)}</p>
                <p className="mt-1 text-sm tabular-nums text-brand-muted">{rupeesFull(s.receipts_total, lang)}</p>
                <p className="mt-2 text-sm text-brand-muted">{fill(t.funds.overview.receiptsNote, { amount: rupeesShort(s.opening_balance_total, lang, t) })}</p>
              </div>
              <div data-testid="budget-expenditure" className="rounded-2xl border border-brand-border bg-white p-5">
                <p className="text-sm font-semibold text-brand-muted">{t.funds.overview.expenditure}</p>
                <p className="mt-1 text-3xl font-bold text-brand-text sm:text-4xl">{rupeesShort(s.expenditure_total, lang, t)}</p>
                <p className="mt-1 text-sm tabular-nums text-brand-muted">{rupeesFull(s.expenditure_total, lang)}</p>
                <p className="mt-2 text-sm text-brand-muted">
                  {fill(t.funds.overview.expenditureNote, { n: num(s.groups.filter((g) => g.side === "expenditure").reduce((a, g) => a + g.lines, 0), lang) })}
                </p>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-xl font-bold text-brand-text">{t.funds.overview.measuresHeading}</h3>
            <p className="mt-1 max-w-3xl text-sm text-brand-muted">{t.funds.overview.measuresIntro}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="official-measures">
              {s.measures.map((m) => (
                <MeasureTile key={m.measure} measure={m.measure} value={m.available ? m.total : null} state="notPublished" />
              ))}
            </div>
          </div>

          <div>
            <p className="mb-3 text-sm text-brand-muted">{fill(t.funds.overview.largestIntro, { fy: fyText })}</p>
            <BarList
              testid="largest-heads"
              title={t.funds.overview.largestHeading}
              rows={s.largest_expenditure_lines.map((l) => ({
                key: String(l.id),
                label: l.head_name_mr,
                sublabel: `${l.group_code}-${num(String(l.account_code), lang)}`,
                value: Number(l.amount),
              }))}
            />
          </div>

          <BudgetGroups summary={s} />
          <BudgetSearch fy={fy} />
          <SourceNote sources={[s.source]} />
        </section>
      )}

      <section aria-labelledby="demo-heading" className="mt-12 border-t border-brand-border pt-8" data-testid="overview-demo">
        <h2 id="demo-heading" className="text-2xl font-bold text-brand-text">
          {t.funds.overview.demoHeading}
        </h2>
        <p className="mb-4 mt-2 max-w-3xl text-brand-muted">{t.funds.overview.demoIntro}</p>
        <DemoBanner />
        {demo.error && <ErrorBox message={demo.error.message} onRetry={demo.reload} />}
        {demo.data && demo.data.financial_year === fy && (
          <>
            <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {MEASURES.map((m) => (
                <MeasureTile key={m} measure={m} value={demo.data!.city_totals[m]} state="noRecord" demo />
              ))}
            </div>
            <div className="mb-4">
              <Segmented
                label={t.funds.prabhags.measureChoice}
                value={measure}
                testid="overview-measure"
                onChange={(v) => set("measure", v)}
                options={MEASURES.map((m) => ({ value: m, label: t.funds.measures[m] }))}
              />
            </div>
            <BarList
              testid="demo-categories"
              title={`${fill(t.funds.overview.categoryChart, { measure: t.funds.measures[measure], fy: fyText })} — ${t.funds.demoBadge}`}
              rows={demo.data.city_categories
                .map((c) => ({ key: c.category, label: t.funds.categories[c.category], value: c.totals[measure] === null ? null : Number(c.totals[measure]) }))
                .sort((a, b) => (b.value ?? -1) - (a.value ?? -1))}
            />
          </>
        )}
      </section>
    </div>
  );
}

function BudgetGroups({ summary }: { summary: BudgetSummary }) {
  const { t, lang } = useLanguage();
  return (
    <details className="group rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="budget-groups">
      <summary className="cursor-pointer list-none text-lg font-semibold text-brand-text marker:hidden">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block transition-transform group-open:rotate-90" aria-hidden="true">
            ›
          </span>
          {t.funds.overview.groupsHeading}
        </span>
      </summary>
      <p className="mt-3 text-sm text-brand-muted">{t.funds.overview.groupsIntro}</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead>
            <tr className="border-b border-brand-border text-brand-muted">
              <th scope="col" className="py-2 pr-3 font-semibold">{t.funds.overview.group}</th>
              <th scope="col" className="py-2 pr-3 font-semibold">{t.funds.overview.side}</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">{t.funds.overview.lines}</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">{t.funds.amount}</th>
              <th scope="col" className="py-2 font-semibold">{t.funds.overview.examples}</th>
            </tr>
          </thead>
          <tbody>
            {summary.groups.map((g) => (
              <tr key={g.group_code} className="border-b border-brand-border/60 align-top last:border-0">
                <th scope="row" className="py-2 pr-3 font-mono font-semibold text-brand-text">{g.group_code}</th>
                <td className="py-2 pr-3 text-brand-text">{t.funds.overview.sides[g.side]}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{num(g.lines, lang)}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{rupeesFull(g.total, lang)}</td>
                <td className="py-2 text-brand-muted" lang="mr">{g.first_heads.join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function BudgetSearch({ fy }: { fy: string }) {
  const { t, lang } = useLanguage();
  const id = useId();
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [side, setSide] = useState<"all" | "receipt" | "expenditure">("expenditure");
  const [items, setItems] = useState<BudgetLine[]>([]);
  const [meta, setMeta] = useState<{ total: number; sum: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const h = window.setTimeout(() => setQ(query.trim()), 300);
    return () => window.clearTimeout(h);
  }, [query]);

  const load = async (offset: number) => {
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (q) sp.set("q", q);
    if (side !== "all") sp.set("side", side);
    try {
      const res = await api<BudgetLines>(`/funds/budget/${fy}/lines?${sp}`);
      setItems((prev) => (offset === 0 ? res.items : [...prev, ...res.items]));
      setMeta({ total: res.total, sum: res.sum });
    } catch {
      setError(t.funds.loadError);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fy, q, side]);

  return (
    <section aria-labelledby="budget-search" className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="budget-search">
      <h3 id="budget-search" className="text-lg font-semibold text-brand-text">
        {t.funds.overview.searchHeading}
      </h3>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="sm:w-72">
          <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.funds.overview.searchLabel}
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
            <input
              id={id}
              type="search"
              lang="mr"
              maxLength={60}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.funds.overview.searchPlaceholder}
              data-testid="budget-search-input"
              className="form-input pl-9"
            />
          </div>
        </div>
        <Segmented
          label={t.funds.overview.side}
          value={side}
          onChange={setSide}
          testid="budget-side"
          options={[
            { value: "expenditure", label: t.funds.overview.sides.expenditure },
            { value: "receipt", label: t.funds.overview.sides.receipt },
            { value: "all", label: t.funds.overview.allSides },
          ]}
        />
      </div>

      {error && <ErrorBox message={error} onRetry={() => void load(0)} />}
      {meta && (
        <p className="mt-4 text-sm font-semibold text-brand-text" data-testid="budget-search-count">
          {fill(t.funds.overview.results, { n: num(meta.total, lang), amount: rupeesFull(meta.sum, lang) })}
        </p>
      )}
      {meta && meta.total === 0 && <p className="mt-2 text-sm text-brand-muted">{t.funds.overview.noResults}</p>}
      <ul className="mt-3 divide-y divide-brand-border" aria-busy={loading}>
        {items.map((l) => (
          <li key={l.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block text-brand-text" lang="mr">
                {l.head_name_mr}
              </span>
              <span className="text-xs text-brand-muted">
                {t.funds.overview.code} {l.group_code}-{num(String(l.account_code), lang)} · {t.funds.overview.sides[l.side]}
              </span>
            </span>
            <span className="shrink-0 text-right font-semibold tabular-nums text-brand-text">{rupeesFull(l.amount, lang)}</span>
          </li>
        ))}
      </ul>
      {loading && <LoadingRow />}
      {meta && items.length < meta.total && !loading && (
        <button type="button" className="btn-outline mt-3" onClick={() => void load(items.length)}>
          {t.funds.overview.loadMore}
        </button>
      )}
    </section>
  );
}
