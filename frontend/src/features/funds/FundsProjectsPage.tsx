import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, MapPin, Search } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { PROJECT_CATEGORIES, PROJECT_STATUSES, type FundYear, type ProjectList, type ProjectSummary } from "./api";
import { DatasetToggle, DemoBadge, DemoBanner, ErrorBox, FilterRow, LoadingRow, ProjectStatusBadge, useFunds, VerificationBadge } from "./components";
import { fyLabel, num, rupeesShort } from "./format";
import { carry, useFundsParams } from "./params";

const PAGE = 20;

export function ProjectCard({ p, query = "" }: { p: ProjectSummary; query?: string }) {
  const { t, lang } = useLanguage();
  const amount = p.totals.approved ?? p.totals.budgeted;
  const amountMeasure = p.totals.approved !== null ? "approved" : "budgeted";
  return (
    <Link
      to={`/funds/projects/${p.code}${query}`}
      data-testid={`project-${p.code}`}
      className="group flex items-center gap-3 rounded-xl border border-brand-border bg-white p-4 transition-colors hover:border-brand-primary"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-brand-muted">{p.code}</span>
          <ProjectStatusBadge status={p.status} />
          <VerificationBadge status={p.verification_status} demo={p.is_demo} />
        </div>
        <p className="mt-1.5 font-semibold text-brand-text">{lang === "mr" ? p.name_mr : p.name_en}</p>
        <p className="mt-0.5 text-sm text-brand-muted">
          {t.funds.categories[p.category]}
          {p.ward !== null && <> · {wardLabel(t, lang, p.ward)}</>} · {fill(t.funds.fyShort, { fy: fyLabel(p.financial_year, lang) })}
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-xs text-brand-muted">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{p.location}</span>
        </p>
        <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {amount !== null && (
            <span>
              <span className="text-brand-muted">{t.funds.measures[amountMeasure]}: </span>
              <span className="font-semibold tabular-nums text-brand-text">{rupeesShort(amount, lang, t)}</span>
            </span>
          )}
          {p.totals.expenditure !== null && (
            <span>
              <span className="text-brand-muted">{t.funds.measures.expenditure}: </span>
              <span className="font-semibold tabular-nums text-brand-text">{rupeesShort(p.totals.expenditure, lang, t)}</span>
            </span>
          )}
          {p.progress_percent !== null && <span className="text-brand-muted">{fill(t.funds.projects.progress, { n: num(p.progress_percent, lang) })}</span>}
        </p>
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-brand-muted group-hover:text-brand-strong" aria-hidden="true" />
    </Link>
  );
}

/** C. Searchable project directory. */
export function FundsProjectsPage() {
  const { t, lang } = useLanguage();
  const years = useFunds<FundYear[]>("/funds/years");
  const { params, dataset, set } = useFundsParams(years.data);
  const ids = { q: useId(), ward: useId(), category: useId(), status: useId(), fy: useId() };
  const q = params.get("q") ?? "";
  const ward = params.get("ward") ?? "";
  const category = params.get("category") ?? "";
  const status = params.get("status") ?? "";
  const fy = params.get("fy") ?? "";
  const [query, setQuery] = useState(q);
  const [data, setData] = useState<ProjectList | null>(null);
  const [items, setItems] = useState<ProjectSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const h = window.setTimeout(() => {
      if (query.trim() !== q) set("q", query.trim() || null);
    }, 300);
    return () => window.clearTimeout(h);
  }, [query, q, set]);

  const load = async (offset: number) => {
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ dataset, limit: String(PAGE), offset: String(offset) });
    for (const [k, v] of Object.entries({ q, ward, category, status, fy })) if (v) sp.set(k, v);
    try {
      const res = await api<ProjectList>(`/funds/projects?${sp}`);
      setData(res);
      setItems((prev) => (offset === 0 ? res.items : [...prev, ...res.items]));
    } catch (e) {
      setError(errorMessage(e, t, lang));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset, q, ward, category, status, fy]);

  const filtered = Boolean(q || ward || category || status || fy);
  const carryQ = carry(params, ["dataset"]);

  return (
    <div data-testid="funds-projects">
      <h2 className="text-2xl font-bold text-brand-text">{t.funds.projects.heading}</h2>
      <div className="mt-4">
        <FilterRow>
          <DatasetToggle value={dataset} onChange={(v) => set("dataset", v === "official" ? null : v)} />
          <div className="sm:w-64">
            <label htmlFor={ids.q} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.funds.projects.searchLabel}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
              <input
                id={ids.q}
                type="search"
                maxLength={80}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.funds.projects.searchPlaceholder}
                data-testid="project-search"
                className="form-input pl-9"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:contents">
            <div>
              <label htmlFor={ids.ward} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.funds.projects.ward}</label>
              <select id={ids.ward} data-testid="project-ward" value={ward} onChange={(e) => set("ward", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-40">
                <option value="">{t.funds.projects.anyWard}</option>
                {Array.from({ length: 20 }, (_, i) => i + 1).map((w) => (
                  <option key={w} value={w}>{wardLabel(t, lang, w)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={ids.fy} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.funds.projects.fy}</label>
              <select id={ids.fy} data-testid="project-fy" value={fy} onChange={(e) => set("fy", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-36">
                <option value="">{t.funds.projects.anyFy}</option>
                {(years.data ?? []).map((y) => (
                  <option key={y.code} value={y.code}>{fyLabel(y.code, lang)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={ids.category} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.funds.projects.category}</label>
              <select id={ids.category} data-testid="project-category" value={category} onChange={(e) => set("category", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-52">
                <option value="">{t.funds.projects.anyCategory}</option>
                {PROJECT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{t.funds.categories[c]}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={ids.status} className="mb-1.5 block text-sm font-semibold text-brand-text">{t.funds.projects.status}</label>
              <select id={ids.status} data-testid="project-status" value={status} onChange={(e) => set("status", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-40">
                <option value="">{t.funds.projects.anyStatus}</option>
                {PROJECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t.funds.statuses[s]}
                    {data?.status_counts[s] !== undefined ? ` (${num(data.status_counts[s]!, lang)})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </FilterRow>
      </div>

      {dataset === "demo" && <DemoBanner />}
      {error && <ErrorBox message={error} onRetry={() => void load(0)} />}

      {!error && !loading && items.length === 0 && (
        <div data-testid="projects-empty" className="rounded-2xl border border-dashed border-brand-border bg-white p-6 text-center text-brand-muted">
          <p>{dataset === "official" && !filtered ? t.funds.projects.noOfficial : t.funds.projects.empty}</p>
          {filtered && (
            <button type="button" className="btn-outline mt-3" onClick={() => { setQuery(""); for (const k of ["q", "ward", "category", "status", "fy"]) set(k, null); }}>
              {t.funds.projects.clear}
            </button>
          )}
        </div>
      )}

      {dataset === "demo" && items.length > 0 && (
        <p className="mb-3 flex items-center gap-2 text-sm text-brand-muted">
          <DemoBadge />
          {data && fill(t.funds.projects.count, { shown: num(items.length, lang), total: num(data.total, lang) })}
        </p>
      )}
      {dataset === "official" && data && items.length > 0 && (
        <p className="mb-3 text-sm text-brand-muted">{fill(t.funds.projects.count, { shown: num(items.length, lang), total: num(data.total, lang) })}</p>
      )}

      <ul data-testid="project-list" className="space-y-3" aria-busy={loading}>
        {items.map((p) => (
          <li key={p.code}>
            <ProjectCard p={p} query={carryQ} />
          </li>
        ))}
      </ul>
      {loading && <LoadingRow />}
      {data && items.length < data.total && !loading && (
        <button type="button" className="btn-outline mt-4" onClick={() => void load(items.length)}>
          {t.funds.projects.loadMore}
        </button>
      )}
    </div>
  );
}
