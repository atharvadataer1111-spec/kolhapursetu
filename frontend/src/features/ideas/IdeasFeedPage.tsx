import { useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { Loader2, Plus, Search } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { IDEA_CATEGORIES, type IdeaCategory, type IdeaList, type IdeaSummary } from "./api";
import { IdeaCard, PrototypeNote } from "./shared";

const PAGE = 12;

/** Public Idea Bank feed: published ideas only; filters live in the URL. */
export function IdeasFeedPage() {
  const { t, lang } = useLanguage();
  const [params, setParams] = useSearchParams();
  const ids = { q: useId(), ward: useId(), sort: useId() };
  const q = params.get("q") ?? "";
  const category = (IDEA_CATEGORIES as readonly string[]).includes(params.get("category") ?? "") ? (params.get("category") as IdeaCategory) : null;
  const ward = params.get("ward") ?? "";
  const sort = params.get("sort") === "supported" ? "supported" : "newest";

  const [query, setQuery] = useState(q);
  const [data, setData] = useState<IdeaList | null>(null);
  const [items, setItems] = useState<IdeaSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Compose several changes in one tick (e.g. "clear filters").
  const latest = useRef(params);
  latest.current = params;
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(latest.current);
    if (value) next.set(key, value);
    else next.delete(key);
    latest.current = next;
    setParams(next, { replace: true });
  };

  const load = async (offset: number) => {
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset), sort });
    if (q) sp.set("q", q);
    if (category) sp.set("category", category);
    if (ward) sp.set("ward", ward);
    try {
      const res = await api<IdeaList>(`/ideas?${sp}`);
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
  }, [q, category, ward, sort]);

  useEffect(() => {
    const h = window.setTimeout(() => {
      if (query.trim() !== q) set("q", query.trim() || null);
    }, 300);
    return () => window.clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, q]);

  const n = (v: number) => localizeDigits(new Intl.NumberFormat("en-IN").format(v), lang);
  const filtered = Boolean(q || category || ward);
  const chips: (IdeaCategory | null)[] = [null, ...IDEA_CATEGORIES];

  return (
    <div className="mx-auto max-w-6xl" data-testid="ideas-feed">
      <PageHeader title={t.ideas.title} intro={t.ideas.subtitle}>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/ideas/new" data-testid="share-idea" className="btn-primary inline-flex min-h-12 items-center gap-2 px-5">
            <Plus className="h-5 w-5" aria-hidden="true" />
            {t.ideas.share}
          </Link>
        </div>
      </PageHeader>

      <div className="mb-6 space-y-3">
        <PrototypeNote />
        <p className="text-sm text-brand-muted">
          {t.ideas.notJanAwaaz}{" "}
          <Link to="/jan-awaaz" className="font-semibold text-brand-strong underline">
            {t.modules.short.janAwaaz}
          </Link>
          {t.ideas.notJanAwaazOr}{" "}
          <Link to="/grievances" className="font-semibold text-brand-strong underline">
            {t.placeholder.goComplaints}
          </Link>
        </p>
      </div>

      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-brand-border bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="sm:w-72">
          <label htmlFor={ids.q} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.ideas.searchLabel}
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
            <input
              id={ids.q}
              type="search"
              maxLength={80}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.ideas.searchPlaceholder}
              data-testid="idea-search"
              className="form-input pl-9"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:contents">
          <div>
            <label htmlFor={ids.ward} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.ideas.ward}
            </label>
            <select id={ids.ward} data-testid="idea-ward" value={ward} onChange={(e) => set("ward", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-44">
              <option value="">{t.ideas.anyWard}</option>
              {WARD_NUMBERS.map((w) => (
                <option key={w} value={w}>
                  {wardLabel(t, lang, w)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.sort} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.ideas.sort}
            </label>
            <select id={ids.sort} data-testid="idea-sort" value={sort} onChange={(e) => set("sort", e.target.value === "supported" ? "supported" : null)} className="form-input min-h-12 py-2 sm:w-48">
              <option value="newest">{t.ideas.sorts.newest}</option>
              <option value="supported">{t.ideas.sorts.supported}</option>
            </select>
          </div>
        </div>
      </div>

      <div role="group" aria-label={t.ideas.category} data-testid="idea-categories" className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
        {chips.map((c) => {
          const active = c === category;
          const count = data?.counts[c ?? "all"] ?? 0;
          return (
            <button
              key={c ?? "all"}
              type="button"
              data-testid={`idea-chip-${c ?? "all"}`}
              aria-pressed={active}
              onClick={() => set("category", c)}
              className={clsx(
                "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                active ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white text-brand-text hover:border-brand-primary",
              )}
            >
              {c ? t.ideas.categories[c] : t.ideas.allCategories}
              {data && <span className={clsx("rounded-full px-1.5 text-xs", active ? "bg-white text-brand-strong" : "bg-brand-light text-brand-strong")}>{n(count)}</span>}
            </button>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
          {t.ideas.loadError} {error}
          <button type="button" onClick={() => void load(0)} className="btn-outline">
            {t.common.retry}
          </button>
        </div>
      )}

      {!error && !loading && items.length === 0 && (
        <div data-testid="ideas-empty" className="rounded-2xl border border-dashed border-brand-border bg-white p-8 text-center">
          <p className="text-brand-muted">{filtered ? t.ideas.emptyFiltered : t.ideas.empty}</p>
          {filtered ? (
            <button
              type="button"
              className="btn-outline mt-4"
              onClick={() => {
                setQuery("");
                for (const k of ["q", "category", "ward"]) set(k, null);
              }}
            >
              {t.ideas.clear}
            </button>
          ) : (
            <Link to="/ideas/new" className="btn-primary mt-4 inline-flex">
              {t.ideas.share}
            </Link>
          )}
        </div>
      )}

      {data && items.length > 0 && (
        <p className="mb-3 text-sm text-brand-muted" data-testid="ideas-count">
          {fill(t.ideas.showing, { shown: n(items.length), total: n(data.total) })}
        </p>
      )}
      <ul data-testid="idea-list" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy={loading}>
        {items.map((i) => (
          <li key={i.reference}>
            <IdeaCard idea={i} />
          </li>
        ))}
      </ul>

      {loading && (
        <p role="status" className="flex items-center justify-center gap-2 py-6 text-brand-muted">
          <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
          {t.common.loading}
        </p>
      )}
      {data && items.length < data.total && !loading && (
        <div className="mt-6 flex justify-center">
          <button type="button" onClick={() => void load(items.length)} className="btn-outline" data-testid="ideas-more">
            {t.ideas.loadMore}
          </button>
        </div>
      )}
    </div>
  );
}
