import { useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { Activity, Loader2, Megaphone, Plus, Search, ShieldCheck } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { useAuth } from "~/features/auth/AuthProvider";
import { api } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { FEED_SORTS, FEED_STATUSES, JA_CATEGORIES, type FeedSort, type FeedStatus, type IssueList, type IssueSummary, type JaCategory, type Overview, type Stats } from "./api";
import { IndependenceNote, IssueCard, num } from "./shared";
import { useJa } from "./strings";

const PAGE = 12;
const STAT_KEYS: (keyof Stats)[] = ["total_issues", "unique_supporters", "gaining_support", "threshold_reached", "verified", "under_action_or_resolved"];

function pick<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

/** Jan Awaaz home: statistics, verified high-priority issues, how it works and the public feed. */
export function JanAwaazHomePage() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const ids = { q: useId(), ward: useId(), status: useId(), sort: useId() };
  const q = params.get("q") ?? "";
  const category = pick<JaCategory>(params.get("category"), JA_CATEGORIES);
  const wardParam = params.get("ward") ?? "";
  const ward = wardParam === "citywide" || /^\d{1,2}$/.test(wardParam) ? wardParam : "";
  const status = pick<FeedStatus>(params.get("status"), FEED_STATUSES);
  const sort: FeedSort = pick<FeedSort>(params.get("sort"), FEED_SORTS) ?? "newest";

  const [overview, setOverview] = useState<Overview | null>(null);
  const [defaults, setDefaults] = useState<{ p: number; c: number } | null>(null);
  const [query, setQuery] = useState(q);
  const [data, setData] = useState<IssueList | null>(null);
  const [items, setItems] = useState<IssueSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const latest = useRef(params);
  latest.current = params;
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(latest.current);
    if (value) next.set(key, value);
    else next.delete(key);
    latest.current = next;
    setParams(next, { replace: true });
  };

  useEffect(() => {
    api<Overview>("/jan-awaaz/overview").then(setOverview).catch(() => setOverview(null));
    Promise.all([
      api<{ required_supporters: number }>("/jan-awaaz/threshold?category=other&scope=prabhag"),
      api<{ required_supporters: number }>("/jan-awaaz/threshold?category=other&scope=citywide"),
    ])
      .then(([p, c]) => setDefaults({ p: p.required_supporters, c: c.required_supporters }))
      .catch(() => setDefaults(null));
  }, [user?.id]);

  const load = async (offset: number) => {
    setLoading(true);
    setError(null);
    const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset), sort });
    if (q) sp.set("q", q);
    if (category) sp.set("category", category);
    if (ward) sp.set("ward", ward);
    if (status) sp.set("status", status);
    try {
      const res = await api<IssueList>(`/jan-awaaz/issues?${sp}`);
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
  }, [q, category, ward, status, sort, user?.id]);

  useEffect(() => {
    const h = window.setTimeout(() => {
      if (query.trim() !== q) set("q", query.trim() || null);
    }, 300);
    return () => window.clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, q]);

  const n = (v: number) => num(v, lang);
  const filtered = Boolean(q || category || ward || status);

  return (
    <div className="mx-auto max-w-6xl" data-testid="jan-awaaz-home">
      <PageHeader title={s.title} intro={s.subtitle}>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to="/jan-awaaz/new" data-testid="raise-issue" className="btn-primary inline-flex min-h-12 items-center gap-2 px-5">
            <Plus className="h-5 w-5" aria-hidden="true" />
            {s.raise}
          </Link>
          {user && (
            <Link to="/jan-awaaz/my-activity" data-testid="my-activity-link" className="btn-outline inline-flex min-h-12 items-center gap-2">
              <Activity className="h-5 w-5" aria-hidden="true" />
              {s.myActivity}
            </Link>
          )}
          {user?.role === "admin" && (
            <Link to="/jan-awaaz/admin" data-testid="ja-admin-link" className="btn-outline inline-flex min-h-12 items-center gap-2">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              {s.adminLabel}
            </Link>
          )}
        </div>
      </PageHeader>

      <div className="mb-8 space-y-3">
        <IndependenceNote />
        <p className="text-sm text-brand-muted">
          {s.notComplaint}{" "}
          <Link to="/grievances" className="font-semibold text-brand-strong underline">
            {s.goComplaint}
          </Link>
        </p>
      </div>

      <section aria-labelledby="ja-stats" className="mb-10">
        <h2 id="ja-stats" className="sr-only">{s.home.statsNote}</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="ja-stats">
          {STAT_KEYS.map((k) => (
            <div key={k} className="rounded-2xl border border-brand-border bg-white p-4">
              <dt className="text-xs font-semibold text-brand-muted">{s.home.stats[k]}</dt>
              <dd className="mt-1 text-2xl font-bold text-brand-text" data-stat={k}>
                {overview ? n(overview.stats[k]) : "–"}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-brand-muted">{s.home.statsNote}</p>
      </section>

      <div className="mb-10 grid gap-6 lg:grid-cols-5">
        <section aria-labelledby="ja-featured" className="lg:col-span-3">
          <h2 id="ja-featured" className="mb-3 flex items-center gap-2 text-xl font-bold text-brand-text">
            <Megaphone className="h-5 w-5 text-brand-primary" aria-hidden="true" />
            {s.home.featured}
          </h2>
          {overview && overview.featured.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-brand-border bg-white p-6 text-sm text-brand-muted" data-testid="featured-none">
              {s.home.featuredNone}
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2" data-testid="featured-list">
              {overview?.featured.map((i) => (
                <li key={i.reference}>
                  <IssueCard issue={i} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="ja-how" className="rounded-2xl border border-brand-border bg-white p-5 lg:col-span-2" data-testid="ja-how">
          <h2 id="ja-how" className="text-xl font-bold text-brand-text">{s.home.howTitle}</h2>
          <ol className="mt-4 space-y-3">
            {s.home.how.map((step, i) => (
              <li key={i} className="flex gap-3 text-sm text-brand-text">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-light text-sm font-bold text-brand-strong" aria-hidden="true">
                  {num(i + 1, lang)}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {defaults && (
            <p className="mt-4 border-t border-brand-border pt-3 text-xs text-brand-muted" data-testid="ja-threshold-note">
              {fill(s.home.thresholdNote, { p: n(defaults.p), c: n(defaults.c) })}
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="ja-feed">
        <h2 id="ja-feed" className="mb-4 text-xl font-bold text-brand-text">{s.home.feedTitle}</h2>
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-brand-border bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="sm:w-72">
            <label htmlFor={ids.q} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.home.searchLabel}</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
              <input id={ids.q} type="search" maxLength={80} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={s.home.searchPlaceholder} data-testid="ja-search" className="form-input pl-9" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:contents">
            <div>
              <label htmlFor={ids.ward} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.home.ward}</label>
              <select id={ids.ward} data-testid="ja-ward" value={ward} onChange={(e) => set("ward", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-48">
                <option value="">{s.anyWard}</option>
                <option value="citywide">{s.citywide}</option>
                {WARD_NUMBERS.map((w) => (
                  <option key={w} value={w}>{wardLabel(t, lang, w)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={ids.status} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.home.status}</label>
              <select id={ids.status} data-testid="ja-status" value={status ?? ""} onChange={(e) => set("status", e.target.value || null)} className="form-input min-h-12 py-2 sm:w-48">
                <option value="">{s.home.anyStatus}</option>
                {FEED_STATUSES.map((st) => (
                  <option key={st} value={st}>{s.home.statuses[st]}</option>
                ))}
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor={ids.sort} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.home.sort}</label>
              <select id={ids.sort} data-testid="ja-sort" value={sort} onChange={(e) => set("sort", e.target.value === "newest" ? null : e.target.value)} className="form-input min-h-12 py-2 sm:w-52">
                {FEED_SORTS.map((so) => (
                  <option key={so} value={so}>{s.home.sorts[so]}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div role="group" aria-label={s.home.category} data-testid="ja-categories" className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
          {([null, ...JA_CATEGORIES] as (JaCategory | null)[]).map((c) => {
            const active = c === category;
            const count = data?.counts[c ?? "all"] ?? 0;
            return (
              <button
                key={c ?? "all"}
                type="button"
                data-testid={`ja-chip-${c ?? "all"}`}
                aria-pressed={active}
                onClick={() => set("category", c)}
                className={clsx(
                  "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                  active ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white text-brand-text hover:border-brand-primary",
                )}
              >
                {c ? s.categories[c] : s.home.allCategories}
                {data && <span className={clsx("rounded-full px-1.5 text-xs", active ? "bg-white text-brand-strong" : "bg-brand-light text-brand-strong")}>{n(count)}</span>}
              </button>
            );
          })}
        </div>

        {error && (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
            {s.home.loadError} {error}
            <button type="button" onClick={() => void load(0)} className="btn-outline">{t.common.retry}</button>
          </div>
        )}

        {!error && !loading && items.length === 0 && (
          <div data-testid="ja-empty" className="rounded-2xl border border-dashed border-brand-border bg-white p-8 text-center">
            <p className="text-brand-muted">{filtered ? s.home.emptyFiltered : s.home.empty}</p>
            {filtered ? (
              <button
                type="button"
                className="btn-outline mt-4"
                onClick={() => {
                  setQuery("");
                  for (const k of ["q", "category", "ward", "status"]) set(k, null);
                }}
              >
                {s.home.clear}
              </button>
            ) : (
              <Link to="/jan-awaaz/new" className="btn-primary mt-4 inline-flex">{s.raise}</Link>
            )}
          </div>
        )}

        {data && items.length > 0 && (
          <p className="mb-3 text-sm text-brand-muted" data-testid="ja-count">
            {fill(s.home.showing, { shown: n(items.length), total: n(data.total) })}
          </p>
        )}
        <ul data-testid="ja-list" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy={loading}>
          {items.map((i) => (
            <li key={i.reference}>
              <IssueCard issue={i} />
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
            <button type="button" onClick={() => void load(items.length)} className="btn-outline" data-testid="ja-more">{s.home.loadMore}</button>
          </div>
        )}
      </section>
    </div>
  );
}
