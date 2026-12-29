import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import {
  Award,
  Ban,
  CheckCircle2,
  CircleDot,
  Clock,
  Forward,
  Heart,
  Info,
  Lightbulb,
  Loader2,
  MapPin,
  Search,
  Star,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { useAuth } from "~/features/auth/AuthProvider";
import { api } from "~/lib/api";
import { errorMessage, formatDate } from "~/lib/apiMessages";
import type { IdeaStatus, IdeaSummary, SupportState } from "./api";

// Orange/white palette only: statuses differ by icon and shade, never by extra colours.
const STATUS_STYLE: Record<IdeaStatus, { icon: LucideIcon; className: string }> = {
  submitted: { icon: CircleDot, className: "border-brand-border bg-white text-brand-text" },
  under_review: { icon: Search, className: "border-brand-primary/40 bg-brand-light text-brand-strong" },
  shortlisted: { icon: Star, className: "border-brand-primary/60 bg-brand-light text-brand-strong" },
  forwarded: { icon: Forward, className: "border-brand-primary bg-brand-light text-brand-strong" },
  accepted: { icon: CheckCircle2, className: "border-brand-strong bg-white text-brand-strong" },
  in_progress: { icon: Clock, className: "border-brand-strong bg-brand-light text-brand-strong" },
  implemented: { icon: Award, className: "border-brand-strong bg-brand-strong text-white" },
  not_accepted: { icon: Ban, className: "border-brand-text/30 bg-brand-text/5 text-brand-text" },
};

export function IdeaStatusBadge({ status, className }: { status: IdeaStatus; className?: string }) {
  const { t } = useLanguage();
  const { icon: Icon, className: tone } = STATUS_STYLE[status];
  return (
    <span data-status={status} className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold", tone, className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {t.ideas.statuses[status]}
    </span>
  );
}

export function supportersText(n: number, t: ReturnType<typeof useLanguage>["t"], lang: "en" | "mr") {
  if (n === 0) return t.ideas.noSupporters;
  if (n === 1) return localizeDigits(t.ideas.supporter, lang);
  return fill(t.ideas.supporters, { n: localizeDigits(new Intl.NumberFormat("en-IN").format(n), lang) });
}

export function PrototypeNote() {
  const { t } = useLanguage();
  return (
    <p role="note" data-testid="ideas-prototype-note" className="flex items-start gap-3 rounded-xl border border-brand-border bg-white p-4 text-sm font-medium text-brand-text">
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
      {t.ideas.prototypeNote}
    </p>
  );
}

export function IdeaCard({ idea }: { idea: IdeaSummary }) {
  const { t, lang } = useLanguage();
  return (
    <Link
      to={`/ideas/${idea.reference}`}
      data-testid={`idea-${idea.reference}`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm transition-colors hover:border-brand-primary"
    >
      {idea.photo_url ? (
        <img src={idea.photo_url} alt={fill(t.ideas.photoAlt, { title: idea.title })} loading="lazy" className="aspect-[16/9] w-full object-cover" />
      ) : (
        <div className="flex aspect-[16/9] w-full items-center justify-center bg-brand-light text-brand-primary" aria-hidden="true">
          <Lightbulb className="h-10 w-10" />
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex flex-wrap items-center gap-2">
          <IdeaStatusBadge status={idea.status} />
          {idea.is_mine && <span className="rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-semibold text-brand-strong">{t.ideas.yours}</span>}
          {!idea.is_published && <span className="rounded-full border border-brand-text/30 px-2.5 py-0.5 text-xs font-semibold text-brand-text">{t.ideas.hidden}</span>}
        </div>
        <h3 className="mt-2 text-lg font-bold leading-snug text-brand-text group-hover:text-brand-strong">{idea.title}</h3>
        <p className="mt-1 line-clamp-3 text-sm text-brand-muted">{idea.summary}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-brand-muted">
          <span className="font-semibold text-brand-text">{t.ideas.categories[idea.category]}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {idea.ward === null ? t.ideas.citywide : wardLabel(t, lang, idea.ward)}
          </span>
          <span aria-hidden="true">·</span>
          <span>{fill(t.ideas.submitted, { date: formatDate(idea.created_at, lang) })}</span>
        </p>
        <p className="mt-auto flex items-center gap-1.5 pt-3 text-sm font-semibold text-brand-text" data-testid="support-count" data-count={idea.support_count}>
          {idea.supported_by_me ? <Heart className="h-4 w-4 fill-brand-strong text-brand-strong" aria-hidden="true" /> : <Users className="h-4 w-4 text-brand-primary" aria-hidden="true" />}
          {supportersText(idea.support_count, t, lang)}
        </p>
      </div>
    </Link>
  );
}

/** Support / withdraw. The count shown is the server's count after each action, never a guess. */
export function SupportButton({
  reference,
  supported,
  count,
  canSupport,
  isMine,
  onChange,
}: {
  reference: string;
  supported: boolean;
  count: number;
  canSupport: boolean;
  isMine: boolean;
  onChange: (s: SupportState) => void;
}) {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      onChange(await api<SupportState>(`/ideas/${reference}/support`, { method: supported ? "DELETE" : "POST" }));
    } catch (e) {
      setError(errorMessage(e, t, lang));
    } finally {
      setBusy(false);
    }
  };

  const countLine = (
    <p className="flex items-center gap-2 text-2xl font-bold text-brand-text" data-testid="detail-support-count" data-count={count}>
      <Users className="h-6 w-6 text-brand-primary" aria-hidden="true" />
      {supportersText(count, t, lang)}
    </p>
  );

  return (
    <div className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="support-panel" aria-live="polite">
      {countLine}
      <div className="mt-3">
        {!user ? (
          <Link to="/login" state={{ from: location.pathname }} data-testid="support-login" className="btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 sm:w-auto">
            <Heart className="h-5 w-5" aria-hidden="true" />
            {t.ideas.detail.loginToSupport}
          </Link>
        ) : isMine ? (
          <p className="text-sm text-brand-muted">{t.ideas.detail.ownIdea}</p>
        ) : !canSupport && !supported ? (
          <p className="text-sm text-brand-muted">{t.ideas.detail.staffCannotSupport}</p>
        ) : (
          <button
            type="button"
            onClick={() => void toggle()}
            disabled={busy}
            aria-pressed={supported}
            data-testid="support-button"
            className={clsx(
              "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-md px-5 font-semibold transition-colors disabled:opacity-70 sm:w-auto",
              supported ? "border-2 border-brand-strong bg-white text-brand-strong hover:bg-brand-light" : "bg-brand-strong text-white hover:bg-brand-strong-hover",
            )}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Heart className={clsx("h-5 w-5", supported && "fill-brand-strong")} aria-hidden="true" />}
            {supported ? t.ideas.detail.withdraw : t.ideas.detail.support}
          </button>
        )}
        {supported && user && (
          <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-brand-strong" data-testid="supported-note">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {t.ideas.detail.supported}
          </p>
        )}
        <p className="mt-2 text-xs text-brand-muted">{t.ideas.detail.supportNote}</p>
        {error && (
          <p role="alert" className="mt-2 text-sm font-medium text-brand-strong">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

