import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleDot,
  Clock,
  Copy,
  FileCheck2,
  Flag,
  HandHeart,
  Heart,
  Info,
  Loader2,
  MailCheck,
  MapPin,
  Megaphone,
  Search,
  Send,
  ShieldCheck,
  Undo2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useLanguage, type Language } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { useAuth } from "~/features/auth/AuthProvider";
import { api } from "~/lib/api";
import { errorMessage, formatDate } from "~/lib/apiMessages";
import type { IssueSummary, JaNotification, Stage, SupportState } from "./api";
import { useJa, type JaStrings } from "./strings";

/** Locale number formatting (Devanagari digits in Marathi). */
export function num(n: number, lang: Language) {
  return localizeDigits(new Intl.NumberFormat("en-IN").format(n), lang);
}

// Orange/white palette only: stages differ by icon and shade, never by extra colours.
const STAGE_STYLE: Record<Stage, { icon: LucideIcon; className: string }> = {
  submitted: { icon: CircleDot, className: "border-brand-border bg-white text-brand-text" },
  gaining_support: { icon: Users, className: "border-brand-primary/40 bg-brand-light text-brand-strong" },
  awaiting_verification: { icon: Flag, className: "border-brand-primary bg-brand-light text-brand-strong" },
  under_verification: { icon: Search, className: "border-brand-primary bg-brand-light text-brand-strong" },
  info_required: { icon: Info, className: "border-brand-strong bg-white text-brand-strong" },
  rejected: { icon: Ban, className: "border-brand-text/30 bg-brand-text/5 text-brand-text" },
  duplicate: { icon: Copy, className: "border-brand-text/30 bg-brand-text/5 text-brand-text" },
  awaiting_dispatch: { icon: ShieldCheck, className: "border-brand-strong bg-white text-brand-strong" },
  submitted_dispatch: { icon: Send, className: "border-brand-strong bg-brand-light text-brand-strong" },
  delivery_confirmed: { icon: MailCheck, className: "border-brand-strong bg-brand-light text-brand-strong" },
  acknowledged: { icon: FileCheck2, className: "border-brand-strong bg-brand-light text-brand-strong" },
  action_initiated: { icon: Clock, className: "border-brand-strong bg-brand-light text-brand-strong" },
  resolved: { icon: CheckCircle2, className: "border-brand-strong bg-brand-strong text-white" },
  returned_for_information: { icon: Undo2, className: "border-brand-strong bg-white text-brand-strong" },
  unable_to_deliver: { icon: AlertTriangle, className: "border-brand-strong bg-white text-brand-strong" },
  declined: { icon: Ban, className: "border-brand-text/30 bg-brand-text/5 text-brand-text" },
};

export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  const s = useJa();
  const { icon: Icon, className: tone } = STAGE_STYLE[stage] ?? STAGE_STYLE.submitted;
  return (
    <span data-stage={stage} className={clsx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", tone, className)}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {s.stages[stage]}
    </span>
  );
}

export function PriorityBadge() {
  const s = useJa();
  return (
    <span data-testid="high-priority" className="inline-flex items-center gap-1 rounded-full bg-brand-strong px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
      <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
      {s.highPriority}
    </span>
  );
}

export function areaLabel(i: { scope: "prabhag" | "citywide"; ward: number | null }, s: JaStrings, t: ReturnType<typeof useLanguage>["t"], lang: Language) {
  return i.scope === "citywide" || i.ward === null ? s.citywide : wardLabel(t, lang, i.ward);
}

/** Support progress toward the issue's own (frozen) threshold. */
export function SupportProgress({ count, threshold, size = "sm" }: { count: number; threshold: number; size?: "sm" | "lg" }) {
  const s = useJa();
  const { lang } = useLanguage();
  const pct = Math.min(100, Math.floor((count * 100) / Math.max(1, threshold)));
  const label = fill(s.progress, { n: num(count, lang), thr: num(threshold, lang) });
  return (
    <div data-testid="support-progress" data-count={count} data-threshold={threshold}>
      <div className={clsx("flex items-baseline justify-between gap-2", size === "lg" ? "text-base" : "text-xs")}>
        <span className="font-semibold text-brand-text">{label}</span>
        {count < threshold && <span className="text-brand-muted">{fill(s.remaining, { n: num(threshold - count, lang) })}</span>}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={threshold}
        aria-valuenow={Math.min(count, threshold)}
        className={clsx("mt-1.5 w-full overflow-hidden rounded-full bg-brand-light", size === "lg" ? "h-3" : "h-2")}
      >
        <div className="h-full rounded-full bg-brand-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function IndependenceNote({ compact = false }: { compact?: boolean }) {
  const s = useJa();
  return (
    <p role="note" data-testid="ja-independence-note" className={clsx("flex items-start gap-3 rounded-xl border border-brand-border bg-white text-sm font-medium text-brand-text", compact ? "p-3" : "p-4")}>
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
      {s.independence}
    </p>
  );
}

export function IssueCard({ issue }: { issue: IssueSummary }) {
  const s = useJa();
  const { t, lang } = useLanguage();
  return (
    <Link
      to={`/jan-awaaz/issues/${issue.reference}`}
      data-testid={`issue-${issue.reference}`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm transition-colors hover:border-brand-primary"
    >
      {issue.photo_url ? (
        <img src={issue.photo_url} alt={fill(s.photoAlt, { title: issue.title })} loading="lazy" className="aspect-[16/9] w-full object-cover" />
      ) : (
        <div className="flex aspect-[16/9] w-full items-center justify-center bg-brand-light text-brand-primary" aria-hidden="true">
          <Megaphone className="h-10 w-10" />
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center gap-2">
          {issue.priority === "high" && <PriorityBadge />}
          <StageBadge stage={issue.stage} />
          {issue.is_mine && <span className="rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-semibold text-brand-strong">{s.yours}</span>}
          {!issue.is_published && <span className="rounded-full border border-brand-text/30 px-2.5 py-0.5 text-xs font-semibold text-brand-text">{s.hidden}</span>}
        </div>
        <h3 className="mt-2 text-lg font-bold leading-snug text-brand-text group-hover:text-brand-strong">{issue.title}</h3>
        <p className="mt-1 line-clamp-3 text-sm text-brand-muted">{issue.summary}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-brand-muted">
          <span className="font-semibold text-brand-text">{s.categories[issue.category]}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {areaLabel(issue, s, t, lang)}
          </span>
          <span aria-hidden="true">·</span>
          <span>{fill(s.raisedOn, { date: formatDate(issue.created_at, lang) })}</span>
        </p>
        <div className="mt-auto pt-3">
          <SupportProgress count={issue.support_count} threshold={issue.threshold_required} />
          {issue.supported_by_me && (
            <p className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-brand-strong">
              <Heart className="h-3.5 w-3.5 fill-brand-strong" aria-hidden="true" />
              {s.detail.supported}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}

/** Support / withdraw. Counts shown are the server's counts after each action, never a guess. */
export function SupportPanel({
  reference,
  supported,
  canSupport,
  isMine,
  closed,
  onChange,
}: {
  reference: string;
  supported: boolean;
  canSupport: boolean;
  isMine: boolean;
  closed: boolean;
  onChange: (st: SupportState) => void;
}) {
  const s = useJa();
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      onChange(await api<SupportState>(`/jan-awaaz/issues/${reference}/support`, { method: supported ? "DELETE" : "POST" }));
    } catch (e) {
      setError(errorMessage(e, t, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3" aria-live="polite">
      {!user ? (
        closed ? (
          <p className="text-sm text-brand-muted">{s.detail.supportClosed}</p>
        ) : (
          <Link to="/login" state={{ from: location.pathname }} data-testid="support-login" className="btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2">
            <HandHeart className="h-5 w-5" aria-hidden="true" />
            {s.detail.loginToSupport}
          </Link>
        )
      ) : isMine ? (
        <p className="text-sm text-brand-muted">{s.detail.ownIssue}</p>
      ) : closed && !supported ? (
        <p className="text-sm text-brand-muted" data-testid="support-closed">{s.detail.supportClosed}</p>
      ) : !canSupport && !supported ? (
        <p className="text-sm text-brand-muted">{s.detail.cannotSupport}</p>
      ) : (
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={busy || (closed && supported)}
          aria-pressed={supported}
          data-testid="support-button"
          className={clsx(
            "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md px-5 font-semibold transition-colors disabled:opacity-60",
            supported ? "border-2 border-brand-strong bg-white text-brand-strong hover:bg-brand-light" : "bg-brand-strong text-white hover:bg-brand-strong-hover",
          )}
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <HandHeart className="h-5 w-5" aria-hidden="true" />}
          {supported ? s.detail.withdraw : s.detail.support}
        </button>
      )}
      {supported && user && (
        <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-brand-strong" data-testid="supported-note">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {s.detail.supported}
        </p>
      )}
      <p className="mt-2 text-xs text-brand-muted">{s.detail.supportNote}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-brand-strong">
          {error}
        </p>
      )}
    </div>
  );
}

/** Text of an in-app notification, in the citizen's language. */
export function notificationText(n: JaNotification, s: JaStrings, lang: Language): string {
  const p = n.params ?? {};
  const v = (x: unknown) => localizeDigits(String(x ?? ""), lang);
  switch (n.kind) {
    case "support_milestone":
      return fill(s.activity.kinds.support_milestone, { percent: v(p.percent), supporters: v(p.supporters), threshold: v(p.threshold) });
    case "verification_completed":
      if (n.key === "verified") return s.activity.kinds.verification_completed_verified;
      if (n.key === "duplicate") return fill(s.activity.kinds.verification_completed_duplicate, { original: String(p.original ?? "") });
      return s.activity.kinds.verification_completed_rejected;
    case "dispatch_status_changed":
      return fill(s.activity.kinds.dispatch_status_changed, { status: s.dispatch[p.status as keyof JaStrings["dispatch"]] ?? String(p.status) });
    case "official_response":
      return fill(s.activity.kinds.official_response, { kind: s.detail.responseKinds[p.kind as keyof JaStrings["detail"]["responseKinds"]] ?? String(p.kind) });
    default:
      return s.activity.kinds[n.kind];
  }
}
