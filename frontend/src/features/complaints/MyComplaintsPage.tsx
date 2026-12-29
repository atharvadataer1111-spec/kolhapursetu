import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ChevronRight, Image, Info, Loader2, Plus, Search } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api, COMPLAINT_STATUSES, type ComplaintList, type ComplaintStatus, type ComplaintSummary } from "~/lib/api";
import { errorMessage, formatDate } from "~/lib/apiMessages";
import { apiRecipientName, DemoPill, StatusBadge } from "./shared";

const PAGE = 20;

/** The signed-in citizen's own complaints (the API only ever returns theirs). */
export function MyComplaintsPage() {
  const { t, lang } = useLanguage();
  const [params, setParams] = useSearchParams();
  const status = (COMPLAINT_STATUSES as readonly string[]).includes(params.get("status") ?? "") ? (params.get("status") as ComplaintStatus) : null;
  const q = params.get("q") ?? "";

  const [query, setQuery] = useState(q);
  const [data, setData] = useState<ComplaintList | null>(null);
  const [items, setItems] = useState<ComplaintSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      setError(null);
      const sp = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (status) sp.set("status", status);
      if (q) sp.set("q", q);
      try {
        const res = await api<ComplaintList>(`/complaints?${sp}`);
        setData(res);
        setItems((prev) => (offset === 0 ? res.items : [...prev, ...res.items]));
      } catch (e) {
        setError(errorMessage(e, t, lang));
      } finally {
        setLoading(false);
      }
    },
    [status, q, t, lang],
  );

  useEffect(() => {
    void load(0);
    // Reload only when the filter or search changes (not on language change).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, q]);

  // Debounced search into the URL, so the filter survives reloads and back navigation.
  useEffect(() => {
    const id = window.setTimeout(() => {
      const trimmed = query.trim();
      if (trimmed === q) return;
      const next = new URLSearchParams(params);
      if (trimmed) next.set("q", trimmed);
      else next.delete("q");
      setParams(next, { replace: true });
    }, 300);
    return () => window.clearTimeout(id);
  }, [query, q, params, setParams]);

  const setStatus = (s: ComplaintStatus | null) => {
    const next = new URLSearchParams(params);
    if (s) next.set("status", s);
    else next.delete("status");
    setParams(next, { replace: true });
  };

  const n = (v: number) => localizeDigits(String(v), lang);
  const counts = data?.counts;
  const chips: (ComplaintStatus | null)[] = [null, ...COMPLAINT_STATUSES];

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t.myComplaints.title} intro={t.myComplaints.intro} />

      <div role="note" data-testid="my-complaints-demo-note" className="mb-6 flex items-start gap-3 rounded-xl border border-brand-border bg-white p-4">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
        <p className="text-sm font-medium text-brand-text">{t.myComplaints.demoNote}</p>
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full sm:max-w-xs">
          <label htmlFor="complaint-search" className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.myComplaints.searchLabel}
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
            <input
              id="complaint-search"
              data-testid="complaint-search"
              type="search"
              value={query}
              maxLength={20}
              autoCapitalize="characters"
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.myComplaints.searchPlaceholder}
              className="form-input pl-9 font-mono uppercase placeholder:normal-case"
            />
          </div>
        </div>
        <Link to="/grievances" className="btn-primary inline-flex items-center justify-center gap-2">
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t.myComplaints.newComplaint}
        </Link>
      </div>

      <div role="group" aria-label={t.myComplaints.filterLabel} data-testid="status-filter" className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
        {chips.map((s) => {
          const active = s === status;
          const count = counts ? counts[s ?? "all"] : null;
          return (
            <button
              key={s ?? "all"}
              type="button"
              data-testid={`status-chip-${s ?? "all"}`}
              aria-pressed={active}
              onClick={() => setStatus(s)}
              className={clsx(
                "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                active ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white text-brand-text hover:border-brand-primary",
              )}
            >
              {s ? t.myComplaints.statuses[s] : t.myComplaints.all}
              {count !== null && <span className={clsx("rounded-full px-1.5 text-xs", active ? "bg-white text-brand-strong" : "bg-brand-light text-brand-strong")}>{n(count)}</span>}
            </button>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
          {error}
          <button type="button" onClick={() => void load(0)} className="btn-outline">
            {t.common.retry}
          </button>
        </div>
      )}

      {!error && !loading && items.length === 0 && (
        <div data-testid="complaints-empty" className="rounded-2xl border border-dashed border-brand-border bg-white p-8 text-center">
          <p className="text-brand-muted">{status || q ? t.myComplaints.emptyFiltered : t.myComplaints.empty}</p>
          {!status && !q && (
            <Link to="/grievances" className="btn-primary mt-4 inline-flex">
              {t.myComplaints.newComplaint}
            </Link>
          )}
        </div>
      )}

      <ul data-testid="complaint-list" className="space-y-3" aria-busy={loading}>
        {items.map((c) => (
          <li key={c.reference}>
            <Link
              to={`/complaints/${c.reference}`}
              data-testid={`complaint-${c.reference}`}
              className="group flex items-center gap-3 rounded-xl border border-brand-border bg-white p-4 transition-colors hover:border-brand-primary focus-visible:border-brand-primary"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-brand-text">{c.reference}</span>
                  <StatusBadge status={c.status} />
                  <DemoPill />
                </div>
                <p className="mt-1.5 truncate font-semibold text-brand-text">{c.title}</p>
                <p className="mt-0.5 text-sm text-brand-muted">
                  {t.complaint.categories[c.category]} · {wardLabel(t, lang, c.ward)} · {apiRecipientName(c.recipient, t, lang)}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-brand-muted">
                  <span>{fill(t.myComplaints.recorded, { date: formatDate(c.created_at, lang) })}</span>
                  {c.attachment_count > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Image className="h-3.5 w-3.5" aria-hidden="true" />
                      {fill(t.myComplaints.photos, { n: n(c.attachment_count) })}
                    </span>
                  )}
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-brand-muted group-hover:text-brand-strong" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>

      {loading && (
        <p role="status" className="flex items-center justify-center gap-2 py-6 text-brand-muted">
          <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
          {t.common.loading}
        </p>
      )}

      {data && items.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-brand-muted">
          <span>{fill(t.myComplaints.showing, { shown: n(items.length), total: n(data.total) })}</span>
          {items.length < data.total && !loading && (
            <button type="button" onClick={() => void load(items.length)} className="btn-outline">
              {t.myComplaints.loadMore}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
