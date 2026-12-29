import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock,
  ExternalLink,
  FileText,
  Gavel,
  Loader2,
  PauseCircle,
  ShieldQuestion,
  Table2,
  BarChart3,
  type LucideIcon,
} from "lucide-react";
import { useLanguage, type Language } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { api } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { fill } from "~/features/representatives/recipients";
import type { Dataset, FundSource, Measure, ProjectStatus, Verification } from "./api";
import { day, rupeesFull, rupeesShort } from "./format";

// ---------- data loading ----------

export function useFunds<T>(path: string | null) {
  const { t, lang } = useLanguage();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const seq = useRef(0);
  const tRef = useRef({ t, lang });
  tRef.current = { t, lang };

  const load = useCallback(async () => {
    if (path === null) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api<T>(path);
      if (id === seq.current) setData(res);
    } catch (e) {
      if (id === seq.current) {
        setError({ message: errorMessage(e, tRef.current.t, tRef.current.lang), status: (e as { status?: number }).status ?? 0 });
      }
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load };
}

export function LoadingRow() {
  const { t } = useLanguage();
  return (
    <p role="status" className="flex items-center justify-center gap-2 py-8 text-brand-muted">
      <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
      {t.common.loading}
    </p>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-outline">
          {t.common.retry}
        </button>
      )}
    </div>
  );
}

// ---------- labels and badges ----------

export function DemoBadge({ className }: { className?: string }) {
  const { t } = useLanguage();
  return (
    <span
      data-testid="demo-badge"
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md border-2 border-dashed border-brand-strong bg-white px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-brand-strong",
        className,
      )}
    >
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      {t.funds.demoBadge}
    </span>
  );
}

export function DemoBanner() {
  const { t } = useLanguage();
  return (
    <div
      role="note"
      data-testid="demo-banner"
      className="mb-5 flex items-start gap-3 rounded-xl border-2 border-dashed border-brand-strong bg-brand-light p-4 text-sm font-semibold text-brand-strong"
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <p>{t.funds.demoBanner}</p>
    </div>
  );
}

export function VerificationBadge({ status, date, demo }: { status: Verification; date?: string | null; demo?: boolean }) {
  const { t, lang } = useLanguage();
  if (demo) return <DemoBadge />;
  const ok = status === "verified";
  const Icon = ok ? BadgeCheck : ShieldQuestion;
  return (
    <span
      data-verification={status}
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        ok ? "border-brand-strong bg-white text-brand-strong" : "border-brand-text/30 bg-brand-text/5 text-brand-text",
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {ok ? (date ? fill(t.funds.lastVerified, { date: day(date, lang) }) : t.funds.verified) : t.funds.unverified}
    </span>
  );
}

// Orange/white only: statuses differ by icon and shade, never by extra colours.
const STATUS_ICON: Record<ProjectStatus, LucideIcon> = {
  proposed: CircleDashed,
  approved: CircleDot,
  tendered: Gavel,
  in_progress: Clock,
  on_hold: PauseCircle,
  completed: CheckCircle2,
  cancelled: Ban,
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const { t } = useLanguage();
  const Icon = STATUS_ICON[status];
  return (
    <span
      data-status={status}
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        status === "completed"
          ? "border-brand-strong bg-brand-strong text-white"
          : status === "cancelled" || status === "on_hold"
            ? "border-brand-text/30 bg-brand-text/5 text-brand-text"
            : "border-brand-primary/50 bg-brand-light text-brand-strong",
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {t.funds.statuses[status]}
    </span>
  );
}

// ---------- controls ----------

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  testid,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  testid?: string;
}) {
  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold text-brand-text">{label}</span>
      <div role="group" aria-label={label} data-testid={testid} className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-brand-border bg-white p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={clsx(
              "min-h-10 rounded-lg px-3 text-sm font-semibold transition-colors",
              o.value === value ? "bg-brand-strong text-white" : "text-brand-text hover:bg-brand-light",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FySelect({ value, years, onChange }: { value: string; years: string[]; onChange: (v: string) => void }) {
  const { t, lang } = useLanguage();
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-brand-text">
        {t.funds.fy}
      </label>
      <select id={id} data-testid="fy-select" value={value} onChange={(e) => onChange(e.target.value)} className="form-input min-h-12 py-2 sm:w-44">
        {years.map((y) => (
          <option key={y} value={y}>
            {fill(t.funds.fyShort, { fy: localizeDigits(y, lang) })}
          </option>
        ))}
      </select>
    </div>
  );
}

export function DatasetToggle({ value, onChange }: { value: Dataset; onChange: (v: Dataset) => void }) {
  const { t } = useLanguage();
  return (
    <Segmented
      label={t.funds.dataset}
      value={value}
      testid="dataset-toggle"
      onChange={onChange}
      options={[
        { value: "official", label: t.funds.datasets.official },
        { value: "demo", label: t.funds.datasets.demo },
      ]}
    />
  );
}

/** One row above the content it scopes (financial year, dataset, measure…). */
export function FilterRow({ children }: { children: ReactNode }) {
  return <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-brand-border bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end">{children}</div>;
}

// ---------- figures ----------

/** Stat tile for one measure. A missing figure is stated, never shown as zero. */
export function MeasureTile({
  measure,
  value,
  state,
  demo,
  note,
}: {
  measure: Measure;
  value: string | null;
  state?: "notPublished" | "noRecord";
  demo?: boolean;
  note?: string;
}) {
  const { t, lang } = useLanguage();
  const missing = value === null;
  return (
    <div data-testid={`measure-${measure}`} data-missing={missing || undefined} className={clsx("flex flex-col rounded-2xl border bg-white p-4", missing ? "border-dashed border-brand-border" : "border-brand-border")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-brand-text">{t.funds.measures[measure]}</h3>
        {demo && !missing && <DemoBadge />}
      </div>
      {missing ? (
        <p className="mt-2 flex items-center gap-1.5 text-lg font-semibold text-brand-muted">
          <Ban className="h-4 w-4" aria-hidden="true" />
          {state === "notPublished" ? t.funds.notPublished : t.funds.noRecord}
        </p>
      ) : (
        <p className="mt-2 text-2xl font-bold text-brand-text">{rupeesShort(value, lang, t)}</p>
      )}
      <p className="mt-1 text-xs text-brand-muted">{note ?? (missing && state === "notPublished" ? t.funds.notPublishedNote : t.funds.measureHelp[measure])}</p>
      {!missing && <p className="mt-1 text-xs tabular-nums text-brand-muted">{rupeesFull(value, lang)}</p>}
    </div>
  );
}

export type BarRow = { key: string; label: string; sublabel?: string; value: number | null; href?: string };

/**
 * Horizontal bar list — one series, one colour (#E56B10, 3.3:1 on white). Every bar is named by
 * its row label and carries its value at the tip; hover or focus shows the exact amount; a
 * table view gives the same numbers without the chart. Missing values say "No record".
 */
export function BarList({ title, rows, testid, valueLabel }: { title: string; rows: BarRow[]; testid?: string; valueLabel?: string }) {
  const { t, lang } = useLanguage();
  const [asTable, setAsTable] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(0, ...rows.map((r) => r.value ?? 0));
  const total = rows.reduce((s, r) => s + (r.value ?? 0), 0);

  return (
    <figure data-testid={testid} className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <figcaption className="text-base font-semibold text-brand-text">{title}</figcaption>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          aria-pressed={asTable}
          data-testid={testid ? `${testid}-toggle` : undefined}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-strong hover:bg-brand-light"
        >
          {asTable ? <BarChart3 className="h-4 w-4" aria-hidden="true" /> : <Table2 className="h-4 w-4" aria-hidden="true" />}
          {asTable ? t.funds.showChart : t.funds.showTable}
        </button>
      </div>

      {asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[18rem] text-left text-sm">
            <thead>
              <tr className="border-b border-brand-border text-brand-muted">
                <th scope="col" className="py-2 pr-3 font-semibold">{title}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{valueLabel ?? t.funds.amount}</th>
                <th scope="col" className="py-2 text-right font-semibold">{t.funds.share}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-brand-border/60 last:border-0">
                  <th scope="row" className="py-2 pr-3 font-medium text-brand-text">{r.label}</th>
                  <td className="py-2 pr-3 text-right tabular-nums text-brand-text">{r.value === null ? t.funds.noRecord : rupeesFull(r.value, lang)}</td>
                  <td className="py-2 text-right tabular-nums text-brand-muted">
                    {r.value === null || total === 0 ? "—" : localPct(r.value / total, lang)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const width = r.value === null || max === 0 ? 0 : Math.max(0.5, (r.value / max) * 100);
            const exact = r.value === null ? t.funds.noRecord : rupeesFull(r.value, lang);
            const short = r.value === null ? t.funds.noRecord : rupeesShort(r.value, lang, t);
            const body = (
              <>
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 font-medium text-brand-text">
                    {r.label}
                    {r.sublabel && <span className="ml-1.5 text-xs font-normal text-brand-muted">{r.sublabel}</span>}
                  </span>
                </span>
                <span className="mt-1 flex items-center gap-2">
                  {/* 2px surface gap is the row spacing; 4px rounded data-end, square at the baseline. */}
                  <span className="relative h-3.5 min-w-0 flex-1" aria-hidden="true">
                    {r.value !== null && <span className="absolute inset-y-0 left-0 rounded-r-[4px] bg-brand-deep" style={{ width: `${width}%` }} />}
                  </span>
                  <span className={clsx("w-28 shrink-0 text-right text-sm tabular-nums sm:w-36", r.value === null ? "text-brand-muted" : "font-semibold text-brand-text")}>{short}</span>
                </span>
                {hover === r.key && r.value !== null && (
                  <span role="tooltip" className="pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-brand-text px-2.5 py-1.5 text-xs font-semibold text-white shadow">
                    {r.label}: {exact}
                  </span>
                )}
              </>
            );
            const common = {
              onMouseEnter: () => setHover(r.key),
              onMouseLeave: () => setHover(null),
              onFocus: () => setHover(r.key),
              onBlur: () => setHover(null),
              "aria-label": `${r.label}${r.sublabel ? ` (${r.sublabel})` : ""}: ${exact}`,
              className: clsx("relative block rounded-lg px-1 py-1", r.href && "transition-colors hover:bg-brand-light"),
            };
            return (
              <li key={r.key} data-bar={r.key} data-value={r.value ?? ""}>
                {r.href ? (
                  <Link to={r.href} {...common}>
                    {body}
                  </Link>
                ) : (
                  <span tabIndex={0} {...common}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}

function localPct(share: number, lang: Language) {
  return new Intl.NumberFormat(lang === "mr" ? "mr-IN" : "en-IN", { style: "percent", maximumFractionDigits: 1 }).format(share);
}

// ---------- sources ----------

export function SourceNote({ sources }: { sources: FundSource[] }) {
  const { t, lang } = useLanguage();
  if (sources.length === 0) return null;
  return (
    <div data-testid="source-note" className="mt-4 space-y-2 rounded-xl border border-brand-border bg-brand-background p-4 text-sm">
      <p className="font-semibold text-brand-text">{t.funds.project.sources}</p>
      {sources.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <FileText className="h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
          <span className="min-w-0 text-brand-text">{lang === "mr" && s.title_mr ? s.title_mr : s.title_en}</span>
          {s.is_demo ? <DemoBadge /> : <VerificationBadge status="verified" date={s.last_verified_on} />}
          {s.url && (
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-strong underline">
              {t.funds.sources.link}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">{t.common.opensInNewTab}</span>
            </a>
          )}
        </div>
      ))}
      <Link to="/funds/sources" className="inline-block font-semibold text-brand-strong underline">
        {t.funds.tabs.sources}
      </Link>
    </div>
  );
}
