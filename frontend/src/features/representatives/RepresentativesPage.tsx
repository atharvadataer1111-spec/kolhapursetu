import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, FlaskConical, HandHelping, Info, Lock, MessageSquareWarning, Search, UserRound, X } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { useAuth } from "~/features/auth/AuthProvider";
import {
  REPRESENTATIVES_SOURCE,
  WARD_NUMBERS,
  getWardMember,
  leaderRoleOf,
  type Leader,
  type WardMember,
} from "~/data/representatives";
import { LEADERSHIP, WARD_MEMBERS, complaintHref, fill, searchWardMembers, seatLabel, wardLabel } from "./recipients";
import { HELP_ICONS, HELP_ITEMS, type DutyRole } from "./responsibilities";

/** Localised "26 December 2026" / "२६ डिसेंबर २०२६". */
function formatDate(iso: string, lang: "en" | "mr"): string {
  const d = new Date(`${iso}T00:00:00`);
  return new Intl.DateTimeFormat(lang === "mr" ? "mr-IN" : "en-IN", { day: "numeric", month: "long", year: "numeric" }).format(d);
}

/** Official photo; falls back to a neutral placeholder if the file cannot be loaded. Never substitutes another photo. */
function Portrait({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div role="img" aria-label={alt} className={`${className} flex items-center justify-center bg-brand-light text-brand-primary`}>
        <UserRound className="h-1/2 w-1/2" aria-hidden="true" />
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className={`${className} object-cover object-top`} />;
}

function ComplaintButton({ id, name, compact = false }: { id: string; name: string; compact?: boolean }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  return (
    <Link
      to={complaintHref(id)}
      aria-label={`${t.representatives.fileComplaint}: ${name}`}
      className={`btn-primary inline-flex w-full items-center justify-center gap-2 whitespace-nowrap ${compact ? "min-h-10 px-3 text-sm" : ""}`}
    >
      {user ? <MessageSquareWarning className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {t.representatives.fileComplaint}
    </Link>
  );
}

/**
 * "What can they help you with?" — a short, always-visible description of the role and what to contact it about.
 * `compact` renders the contact list as small chips so the 81 ward cards stay short.
 */
function Responsibilities({ role, compact = false }: { role: DutyRole; compact?: boolean }) {
  const { t } = useLanguage();
  const items = HELP_ITEMS[role];
  return (
    <div data-testid={`duties-${role}`} className="rounded-xl border border-brand-border bg-brand-background p-3 text-left">
      <p className="flex items-center gap-1.5 text-sm font-bold text-brand-strong">
        <HandHelping className="h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
        {t.representatives.helpTitle}
      </p>
      <p className="mt-1 text-sm leading-snug text-brand-text">{t.representatives.duties[role]}</p>
      <p className="mt-2 text-xs font-semibold text-brand-muted">{t.representatives.contactFor}</p>
      <ul className={compact ? "mt-1 flex flex-wrap gap-1" : "mt-1 space-y-1"}>
        {items.map((key) => {
          const Icon = HELP_ICONS[key];
          return compact ? (
            <li key={key} className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-white px-2 py-0.5 text-xs text-brand-text">
              <Icon className="h-3 w-3 shrink-0 text-brand-primary" aria-hidden="true" />
              {t.representatives.helpItems[key]}
            </li>
          ) : (
            <li key={key} className="flex items-start gap-2 text-sm leading-snug text-brand-text">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
              {t.representatives.helpItems[key]}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LeaderCard({ leader }: { leader: Leader }) {
  const { t, lang } = useLanguage();
  const name = lang === "mr" ? leader.nameMr : leader.nameEn;
  const ward = leader.wardMemberId ? getWardMember(leader.wardMemberId)?.ward : undefined;
  return (
    <li
      data-testid={`leader-${leader.id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm transition-shadow duration-200 hover:shadow-md"
    >
      <div className="relative bg-gradient-to-b from-brand-light to-white px-6 pt-6">
        <Portrait
          src={leader.photo}
          alt={fill(t.representatives.photoAlt, { name })}
          className="mx-auto aspect-[4/5] w-full max-w-[11rem] rounded-xl border-4 border-white shadow-md sm:max-w-[12rem]"
        />
        <span className="absolute left-4 top-4 rounded-full bg-brand-strong px-3 py-1 text-xs font-semibold text-white">
          {t.representatives.roleShort[leader.role]}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-5 text-center">
        <h3 className="text-lg font-bold text-brand-text">{name}</h3>
        {lang === "en" && (
          <p lang="mr" className="text-sm text-brand-muted">
            {leader.nameMr}
          </p>
        )}
        <p className="mt-1 text-sm font-semibold text-brand-strong">{t.representatives.roles[leader.role]}</p>
        {ward !== undefined && (
          <p className="text-sm text-brand-muted">{fill(t.representatives.representsWard, { n: localizeDigits(String(ward), lang) })}</p>
        )}
        <div className="mt-3 mb-4">
          <Responsibilities role={leader.role} />
        </div>
        <div className="mt-auto">
          <ComplaintButton id={leader.id} name={name} />
        </div>
      </div>
    </li>
  );
}

function MemberCard({ member }: { member: WardMember }) {
  const { t, lang } = useLanguage();
  const name = lang === "mr" ? member.nameMr : member.nameEn;
  const role = leaderRoleOf(member.id);
  return (
    <li
      data-testid={`member-${member.id}`}
      className="flex flex-col overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm transition-shadow duration-200 hover:shadow-md"
    >
      {/* Photo beside the name keeps 81 cards short; KMC's source photos are ~270px wide, so this size stays sharp. */}
      <div className="flex gap-3 p-3 sm:gap-4 sm:p-4">
        <div className="w-24 shrink-0 overflow-hidden rounded-lg border border-brand-border sm:w-28">
          <Portrait src={member.photo} alt={fill(t.representatives.photoAlt, { name })} className="aspect-[4/5] w-full bg-brand-light" />
        </div>
        <div className="min-w-0">
          {role && (
            <span className="mb-1 inline-block rounded-full bg-brand-strong px-2.5 py-0.5 text-xs font-semibold text-white">
              {t.representatives.roleShort[role]}
            </span>
          )}
          <h3 className="font-bold leading-snug text-brand-text">{name}</h3>
          {lang === "en" && (
            <p lang="mr" className="text-sm text-brand-muted">
              {member.nameMr}
            </p>
          )}
          <p className="mt-1 text-sm text-brand-muted">
            {t.representatives.corporator} · {wardLabel(t, lang, member.ward)} · {seatLabel(t, lang, member.seat, member.seatMr)}
          </p>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 px-3 pb-3 sm:px-4 sm:pb-4">
        <Responsibilities role="corporator" compact />
        <div className="mt-auto">
          <ComplaintButton id={member.id} name={name} compact />
        </div>
      </div>
    </li>
  );
}

/** Dedicated page at /representatives: municipal leadership + ward-wise corporator directory. */
export function RepresentativesPage() {
  const { t, lang } = useLanguage();
  const [ward, setWard] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const searchId = useId();
  const wardSelectId = useId();

  const trimmed = query.trim();
  const searching = trimmed.length >= 2;
  const results = useMemo<readonly WardMember[]>(() => {
    if (searching) {
      const found = searchWardMembers(trimmed);
      return ward === null ? found : found.filter((m) => m.ward === ward);
    }
    return ward === null ? [] : WARD_MEMBERS.filter((m) => m.ward === ward);
  }, [searching, trimmed, ward]);

  const n = (v: number) => localizeDigits(String(v), lang);
  let status = t.representatives.prompt;
  if (searching) {
    status = results.length
      ? fill(t.representatives.resultCount, { count: n(results.length), query: trimmed })
      : fill(t.representatives.noResults, { query: trimmed });
  } else if (ward !== null) {
    status = `${wardLabel(t, lang, ward)} · ${fill(t.representatives.wardCount, { count: n(results.length) })}`;
  }

  return (
    <div id="representatives">
      <PageHeader title={t.representatives.heading} intro={t.representatives.subheading} />

      {/* Plain statements: role descriptions are general; complaints filed here are a local demo and are not delivered. */}
      <div data-testid="reps-notes" role="note" className="mb-10 space-y-2 rounded-xl border border-brand-border bg-brand-light p-4 text-sm text-brand-text">
        <p className="flex items-start gap-3">
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
          <span>{t.complaint.notDelivered}</span>
        </p>
        <p className="flex items-start gap-3">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
          <span>{t.representatives.dutiesNote}</span>
        </p>
      </div>

      <div>
        {/* Municipal leadership */}
        <h2 className="mb-5 flex items-center gap-3 text-xl font-bold text-brand-text">
          <span className="h-6 w-1.5 rounded-full bg-brand-primary" aria-hidden="true" />
          {t.representatives.leadershipTitle}
        </h2>
        <ul data-testid="leader-list" className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {LEADERSHIP.map((l) => (
            <LeaderCard key={l.id} leader={l} />
          ))}
        </ul>

        {/* Ward directory */}
        <div className="mt-14 rounded-3xl border border-brand-border bg-white p-4 sm:p-8">
          <h2 className="flex items-center gap-3 text-xl font-bold text-brand-text">
            <span className="h-6 w-1.5 rounded-full bg-brand-primary" aria-hidden="true" />
            {t.representatives.directoryTitle}
          </h2>
          <p className="mt-1 text-brand-muted">{t.representatives.directoryIntro}</p>

          <div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,16rem)_1fr]">
            <div>
              <label htmlFor={wardSelectId} className="mb-1.5 block text-sm font-semibold text-brand-text">
                {t.representatives.wardLabel}
              </label>
              <select
                id={wardSelectId}
                data-testid="ward-select"
                className="form-input"
                value={ward ?? ""}
                onChange={(e) => setWard(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">{t.representatives.selectWard}</option>
                {WARD_NUMBERS.map((w) => (
                  <option key={w} value={w}>
                    {wardLabel(t, lang, w)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={searchId} className="mb-1.5 block text-sm font-semibold text-brand-text">
                {t.representatives.searchLabel}
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-muted" aria-hidden="true" />
                <input
                  id={searchId}
                  data-testid="rep-search"
                  type="search"
                  className="form-input pl-11 pr-11"
                  placeholder={t.representatives.searchPlaceholder}
                  value={query}
                  autoComplete="off"
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-brand-muted hover:bg-brand-light hover:text-brand-strong"
                    aria-label={t.representatives.clearSearch}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Quick prabhag chips (tablet/desktop convenience; the select above covers every screen size). */}
          <div role="group" aria-label={t.representatives.wardLabel} className="mt-4 hidden flex-wrap gap-2 sm:flex">
            {WARD_NUMBERS.map((w) => (
              <button
                key={w}
                type="button"
                data-testid={`ward-chip-${w}`}
                aria-pressed={ward === w}
                aria-label={wardLabel(t, lang, w)}
                onClick={() => setWard(ward === w ? null : w)}
                className={`h-9 min-w-9 rounded-full border px-3 text-sm font-semibold transition-colors ${
                  ward === w
                    ? "border-brand-strong bg-brand-strong text-white"
                    : "border-brand-border bg-white text-brand-text hover:border-brand-primary hover:text-brand-strong"
                }`}
              >
                {n(w)}
              </button>
            ))}
          </div>

          <p data-testid="rep-status" role="status" aria-live="polite" className="mt-6 text-sm font-medium text-brand-muted">
            {status}
          </p>

          {results.length > 0 && (
            <ul data-testid="rep-results" className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {results.map((m) => (
                <MemberCard key={m.id} member={m} />
              ))}
            </ul>
          )}
        </div>

        {/* Source, transliteration and independence notes */}
        <div className="mt-8 space-y-2 text-sm text-brand-muted">
          {lang === "en" && <p>{t.representatives.transliterationNote}</p>}
          <p>{fill(t.representatives.sourceNote, { date: formatDate(REPRESENTATIVES_SOURCE.lastVerified, lang) })}</p>
          <p className="font-medium text-brand-text">{t.representatives.independenceNote}</p>
          <a
            href={REPRESENTATIVES_SOURCE.pages.wardMembers}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-semibold text-brand-strong hover:underline"
          >
            {t.representatives.viewOfficial}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only">{t.common.opensInNewTab}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
