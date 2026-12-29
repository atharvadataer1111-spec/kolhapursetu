import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeftRight, ChevronRight, Heart, Info, Lightbulb, Loader2, Plus, ShieldCheck, UserRound } from "lucide-react";
import type { IdeaSummary } from "~/features/ideas/api";
import { IdeaStatusBadge, supportersText } from "~/features/ideas/shared";
import { DashboardJanAwaaz } from "~/features/jan-awaaz/DashboardJanAwaaz";
import { OfficialProfilesCard } from "~/features/mayor/OfficialProfilesCard";
import { SERVICES, ANNOUNCEMENTS } from "~/data/demo";
import { ServiceCard } from "~/components/ui/ServiceCard";
import { useAuth } from "~/features/auth/AuthProvider";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { StatusBadge } from "~/features/complaints/shared";
import { api, COMPLAINT_STATUSES, type ComplaintList } from "~/lib/api";
import { errorMessage, formatDate } from "~/lib/apiMessages";

const getServiceDescription = (serviceId: string): string => {
  const descriptions: Record<string, string> = {
    "property-tax": "View property assessment, outstanding dues, and payment history.",
    "water-tax": "Check water connection status, outstanding dues, and payment records.",
    "birth-certificate": "Apply for or check the status of a birth certificate application.",
    "death-certificate": "Apply for or check the status of a death certificate application.",
    "property-services": "Manage property registration, ownership transfer, and self-assessment.",
    "grievances": "Register a new complaint, track status, or view complaint history.",
  };
  return descriptions[serviceId] || "Manage your municipal services.";
};

function DashIdeas({ kind }: { kind: "mine" | "supported" }) {
  const { t, lang } = useLanguage();
  const [items, setItems] = useState<IdeaSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    api<IdeaSummary[]>(`/ideas/${kind}`)
      .then((d) => !cancelled && setItems(d))
      .catch((e) => !cancelled && setError(errorMessage(e, t, lang)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  const id = `dash-ideas-${kind}`;
  const title = kind === "mine" ? t.ideas.dashboard.title : t.ideas.dashboard.supportedTitle;
  return (
    <section aria-labelledby={id} data-testid={id} className="rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="flex items-center gap-2 text-lg font-bold text-brand-text">
          {kind === "mine" ? <Lightbulb className="h-5 w-5 text-brand-primary" aria-hidden="true" /> : <Heart className="h-5 w-5 text-brand-primary" aria-hidden="true" />}
          {title}
          {items && <span className="text-sm font-semibold text-brand-muted">({localizeDigits(String(items.length), lang)})</span>}
        </h2>
        <Link to={kind === "mine" ? "/ideas/new" : "/ideas"} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-strong hover:underline">
          {kind === "mine" ? t.ideas.share : t.ideas.dashboard.browse}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-brand-strong">
          {t.dashboard.loadError} {error}
        </p>
      )}
      {!items && !error && (
        <p role="status" className="mt-4 flex items-center gap-2 text-brand-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand-primary" aria-hidden="true" />
          {t.common.loading}
        </p>
      )}
      {items && items.length === 0 && <p className="mt-3 text-sm text-brand-muted">{kind === "mine" ? t.ideas.dashboard.none : t.ideas.dashboard.noneSupported}</p>}
      {items && items.length > 0 && (
        <ul className="mt-2 divide-y divide-brand-border">
          {items.slice(0, 5).map((i) => (
            <li key={i.reference}>
              <Link to={`/ideas/${i.reference}`} className="flex items-center gap-3 py-3 hover:text-brand-strong">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-brand-text">{i.title}</p>
                  <p className="text-xs text-brand-muted">
                    {supportersText(i.support_count, t, lang)} · {formatDate(i.created_at, lang)}
                    {!i.is_published && <> · {t.ideas.hidden}</>}
                  </p>
                </div>
                <IdeaStatusBadge status={i.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Citizen dashboard: the signed-in person's own account and activity.
 * The role shown comes from the server; official/admin dashboards are a later phase.
 */
export function DashboardPage() {
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const [list, setList] = useState<ComplaintList | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<ComplaintList>("/complaints?limit=3")
      .then((d) => !cancelled && setList(d))
      .catch((e) => !cancelled && setError(errorMessage(e, t, lang)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) return null; // RequireAuth guarantees a user
  const n = (v: number) => localizeDigits(String(v), lang);

  return (
    <div className="space-y-8">
      {/* Upper left of My Account. The next page lists only the profiles the server has authorised for this account. */}
      <div className="flex">
        <Link to="/switch-profile" data-testid="dashboard-switch-profile" className="btn-outline inline-flex min-h-11 items-center gap-2 bg-white">
          <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          {t.nav.switchProfile}
        </Link>
      </div>
      <section className="rounded-2xl bg-brand-strong p-6 text-white shadow-lg sm:p-8">
        <h1 data-testid="dashboard-welcome" className="text-2xl font-bold leading-tight sm:text-3xl">
          {fill(t.dashboard.welcome, { name: user.name })}
        </h1>
        <p className="mt-1 text-white/95">{t.dashboard.intro}</p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <Link to="/grievances" className="inline-flex items-center justify-center gap-2 rounded-md bg-white px-5 py-2.5 font-semibold text-brand-strong transition-colors hover:bg-brand-light">
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t.dashboard.newComplaint}
          </Link>
          <Link to="/complaints" className="inline-flex items-center justify-center rounded-md border-2 border-white px-5 py-2 font-semibold text-white transition-colors hover:bg-white/10">
            {t.myComplaints.title}
          </Link>
        </div>
      </section>

      {/* Only for accounts with an authorised official profile; other citizens see no trace of it. */}
      <OfficialProfilesCard />

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Account */}
        <section aria-labelledby="account-title" className="rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
          <h2 id="account-title" className="flex items-center gap-2 text-lg font-bold text-brand-text">
            <UserRound className="h-5 w-5 text-brand-primary" aria-hidden="true" />
            {t.dashboard.accountTitle}
          </h2>
          <dl data-testid="account-info" className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-brand-muted">{t.dashboard.name}</dt>
              <dd className="text-right font-semibold text-brand-text">{user.name}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-brand-muted">{t.dashboard.mobile}</dt>
              <dd className="text-right font-semibold text-brand-text">{localizeDigits(user.mobile, lang)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-brand-muted">{t.dashboard.ward}</dt>
              <dd className="text-right font-semibold text-brand-text">{user.home_ward ? wardLabel(t, lang, user.home_ward) : t.dashboard.wardNone}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-brand-muted">{t.dashboard.role}</dt>
              <dd data-testid="account-role" className="text-right font-semibold text-brand-text">
                {t.dashboard.roles[user.role]}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-brand-muted">{t.dashboard.memberSince}</dt>
              <dd className="text-right font-semibold text-brand-text">{formatDate(user.created_at, lang)}</dd>
            </div>
          </dl>
          <p className="mt-4 flex items-start gap-2 text-xs text-brand-muted">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
            {t.dashboard.roleNote}
          </p>
          {user.role !== "citizen" && (
            <p data-testid="staff-note" role="note" className="mt-3 flex items-start gap-2 rounded-lg bg-brand-light p-3 text-sm text-brand-strong">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {t.dashboard.staffNote}
            </p>
          )}
        </section>

        {/* Complaint activity */}
        <section aria-labelledby="dash-complaints" className="rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-6 lg:col-span-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="dash-complaints" className="text-lg font-bold text-brand-text">
              {t.dashboard.complaintsTitle}
            </h2>
            <Link to="/complaints" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-strong hover:underline">
              {t.dashboard.viewAll}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          {error && (
            <p role="alert" className="mt-3 text-sm font-medium text-brand-strong">
              {t.dashboard.loadError} {error}
            </p>
          )}
          {!list && !error && (
            <p role="status" className="mt-4 flex items-center gap-2 text-brand-muted">
              <Loader2 className="h-4 w-4 animate-spin text-brand-primary" aria-hidden="true" />
              {t.common.loading}
            </p>
          )}
          {list && (
            <>
              <ul data-testid="complaint-stats" className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                <li className="rounded-xl bg-brand-strong p-3 text-center text-white">
                  <span className="block text-2xl font-bold">{n(list.counts.all)}</span>
                  <span className="block text-xs">{t.dashboard.total}</span>
                </li>
                {COMPLAINT_STATUSES.map((s) => (
                  <li key={s}>
                    <Link to={`/complaints?status=${s}`} className="block h-full rounded-xl border border-brand-border bg-brand-background p-3 text-center hover:border-brand-primary">
                      <span className="block text-2xl font-bold text-brand-text">{n(list.counts[s])}</span>
                      <span className="block text-xs leading-tight text-brand-muted">{t.myComplaints.statuses[s]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <h3 className="mt-5 text-sm font-semibold text-brand-muted">{t.dashboard.recent}</h3>
              {list.items.length === 0 ? (
                <p className="mt-2 text-sm text-brand-muted">{t.dashboard.none}</p>
              ) : (
                <ul className="mt-2 divide-y divide-brand-border">
                  {list.items.map((c) => (
                    <li key={c.reference}>
                      <Link to={`/complaints/${c.reference}`} className="flex items-center gap-3 py-3 hover:text-brand-strong">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-brand-text">{c.title}</p>
                          <p className="text-xs text-brand-muted">
                            <span className="font-mono">{c.reference}</span> · {formatDate(c.created_at, lang)}
                          </p>
                        </div>
                        <StatusBadge status={c.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-brand-muted">{t.myComplaints.demoNote}</p>
            </>
          )}
        </section>
      </div>

      {/* Idea Bank activity (Phase 3): own ideas and supported ideas, each with its current status. */}
      <div className="grid gap-6 lg:grid-cols-2">
        <DashIdeas kind="mine" />
        <DashIdeas kind="supported" />
      </div>

      {/* Community – Jan Awaaz activity (Phase 4). */}
      <DashboardJanAwaaz />

      {/* Existing demo service shortcuts and announcements (unchanged content). */}
      <section id="services" className="scroll-mt-24">
        <h2 className="mb-6 text-2xl font-bold text-brand-text">{t.dashboard.servicesTitle}</h2>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map((service) => (
            <ServiceCard key={service.id} id={service.id} title={service.title} icon={service.icon} description={getServiceDescription(service.id)} />
          ))}
        </div>
      </section>

      <section id="announcements" className="mx-auto max-w-3xl scroll-mt-24 rounded-2xl bg-brand-light p-8">
        <h2 className="mb-4 text-xl font-bold text-brand-text">{t.dashboard.announcementsTitle}</h2>
        <div className="space-y-3">
          {ANNOUNCEMENTS.map((ann) => (
            <div key={ann.id} className="rounded-lg border border-brand-border bg-white p-4 transition-colors duration-200 hover:bg-brand-light">
              <span className="font-medium text-brand-text">{ann.title}</span>
              <span className="text-sm text-brand-muted">{ann.date}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
