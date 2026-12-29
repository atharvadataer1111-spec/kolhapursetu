import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  BadgeCheck,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  FileCheck,
  Globe2,
  Info,
  Landmark,
  ListOrdered,
  Lock,
  Scale,
  UserCheck,
  Wallet,
} from "lucide-react";
import { NotFoundPage } from "~/features/public-info/NotFoundPage";
import { useAuth } from "~/features/auth/AuthProvider";
import { localizeDigits } from "~/i18n/digits";
import { useLanguage } from "~/i18n/LanguageProvider";
import { useServiceContent } from "~/i18n/useServiceContent";
import { iconMap } from "~/utils/icon-map";
import { OFFICIAL_LINKS, SERVICES_CATALOG, getService, type ServiceDefinition } from "./catalog";
import { ACCESS_ICON } from "./ServiceGrid";

function Section({ icon: Icon, title, children }: { icon: typeof Info; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-brand-border bg-white p-6 shadow-sm">
      <h2 className="mb-4 flex items-center gap-2.5 text-xl font-bold text-brand-text">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-light">
          <Icon className="h-5 w-5 text-brand-primary" aria-hidden="true" />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5 text-brand-text">
          <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** The only place a service's action lives. Login is required only for transactions. */
function ActionPanel({ service }: { service: ServiceDefinition }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const text = useServiceContent()[service.slug];
  const d = t.serviceDetail;
  const access = service.access;

  const primary = "inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-center font-semibold transition-colors duration-200";

  return (
    <aside aria-labelledby="action-title" className="rounded-2xl border-2 border-brand-primary/40 bg-white p-6 shadow-md">
      <h2 id="action-title" className="mb-3 text-lg font-bold text-brand-text">
        {d.panelTitle}
      </h2>

      {access.kind === "transaction" && (
        <>
          <p className="mb-4 text-sm text-brand-text">{user ? d.txLoggedIn : d.txLoggedOut}</p>
          {/* Same route either way: RequireAuth sends visitors to login and back here afterwards. */}
          <Link to={access.route} className={`${primary} bg-brand-strong text-white hover:bg-brand-strong-hover`}>
            {!user && <Lock className="h-4 w-4" aria-hidden="true" />}
            {text.actionLabel}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          {!user && (
            <p className="mt-2 text-center text-xs font-medium text-brand-strong">{d.loginRequiredTag}</p>
          )}
          <p className="mt-4 rounded-lg bg-brand-light p-3 text-xs text-brand-text">{d.txDemo}</p>
        </>
      )}

      {access.kind === "account" &&
        (user ? (
          <>
            <p className="mb-4 text-sm text-brand-text">{d.signedInAccount}</p>
            <Link to="/my-account" className={`${primary} bg-brand-strong text-white hover:bg-brand-strong-hover`}>
              {d.goToAccount}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </>
        ) : (
          <>
            <Link to={access.route} className={`${primary} bg-brand-strong text-white hover:bg-brand-strong-hover`}>
              {text.actionLabel}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <p className="mt-4 rounded-lg bg-brand-light p-3 text-xs text-brand-text">{d.accountNote}</p>
          </>
        ))}

      {access.kind === "official" && (
        <>
          <p className="mb-4 text-sm text-brand-text">{d.officialNote}</p>
          <a href={access.url} target="_blank" rel="noopener noreferrer" className={`${primary} bg-brand-strong text-white hover:bg-brand-strong-hover`}>
            {text.actionLabel}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">{t.common.opensInNewTab}</span>
          </a>
        </>
      )}
    </aside>
  );
}

export function ServiceDetailPage() {
  const { slug } = useParams();
  const { t, lang } = useLanguage();
  const content = useServiceContent();
  const service = getService(slug);

  if (!service) return <NotFoundPage />;

  const text = content[service.slug];
  const d = t.serviceDetail;
  const Icon = iconMap[service.icon];
  const AccessIcon = ACCESS_ICON[service.access.kind];
  const related = SERVICES_CATALOG.filter((s) => s.category === service.category && s.slug !== service.slug);

  return (
    <article className="space-y-8">
      <nav aria-label={d.breadcrumb}>
        <ol className="flex flex-wrap items-center gap-1.5 text-sm text-brand-muted">
          <li>
            <Link to="/" className="hover:text-brand-strong hover:underline">
              {t.nav.home}
            </Link>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="h-4 w-4" />
          </li>
          <li>
            <Link to="/citizen-services" className="hover:text-brand-strong hover:underline">
              {t.nav.services}
            </Link>
          </li>
          <li aria-hidden="true">
            <ChevronRight className="h-4 w-4" />
          </li>
          <li aria-current="page" className="font-medium text-brand-text">
            {text.title}
          </li>
        </ol>
      </nav>

      <header className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-brand-light">
          {Icon && <Icon className="h-8 w-8 text-brand-primary" aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap gap-2">
            <span className="rounded-full bg-brand-light px-3 py-1 text-xs font-semibold text-brand-strong">
              {t.serviceDesk.categories[service.category]}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-white px-3 py-1 text-xs font-medium text-brand-text">
              <AccessIcon className="h-3 w-3 text-brand-primary" aria-hidden="true" />
              {t.serviceDesk.access[service.access.kind]}
            </span>
          </div>
          <h1 className="text-3xl font-bold text-brand-text md:text-4xl">{text.title}</h1>
          <p className="mt-3 max-w-3xl text-lg text-brand-muted">{text.summary}</p>
          <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-strong">
            <Globe2 className="h-4 w-4" aria-hidden="true" />
            {d.publicBadge}
          </p>
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        {/* On mobile the action panel comes first so the next step is visible immediately. */}
        <div className="lg:sticky lg:top-24 lg:order-2">
          <ActionPanel service={service} />
        </div>

        <div className="min-w-0 space-y-6 lg:order-1">
          <p className="flex items-start gap-3 rounded-xl border border-brand-border bg-brand-light p-4 text-sm text-brand-text">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
            {d.guidanceNote}
          </p>

          <Section icon={Info} title={d.overview}>
            <div className="space-y-3 text-brand-text">
              {text.overview.map((para) => (
                <p key={para}>{para}</p>
              ))}
            </div>
          </Section>

          <Section icon={UserCheck} title={d.eligibility}>
            <Bullets items={text.eligibility} />
          </Section>

          <Section icon={FileCheck} title={d.documents}>
            <Bullets items={text.documents} />
          </Section>

          <Section icon={ListOrdered} title={d.steps}>
            <ol className="space-y-3">
              {text.steps.map((step, i) => (
                <li key={step} className="flex items-start gap-3 text-brand-text">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-strong text-sm font-bold text-white">
                    {localizeDigits(String(i + 1), lang)}
                  </span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
          </Section>

          <Section icon={Wallet} title={d.fees}>
            <p className="text-brand-text">{text.fees ?? d.feesNotVerified}</p>
          </Section>

          {text.legalBasis && (
            <Section icon={Scale} title={d.legalBasis}>
              <p className="text-brand-text">{text.legalBasis}</p>
            </Section>
          )}

          <Section icon={Landmark} title={d.officialResources}>
            <ul className="space-y-2">
              {service.officialLinks.map((key) => (
                <li key={key}>
                  <a
                    href={OFFICIAL_LINKS[key]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 font-medium text-brand-strong hover:underline"
                  >
                    {d.links[key]}
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">{t.common.opensInNewTab}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Section>

          {related.length > 0 && (
            <Section icon={ClipboardList} title={d.related}>
              <ul className="grid gap-3 sm:grid-cols-2">
                {related.map((r) => {
                  const RIcon = iconMap[r.icon];
                  return (
                    <li key={r.slug}>
                      <Link
                        to={`/services/${r.slug}`}
                        className="flex items-center gap-3 rounded-xl border border-brand-border p-3 transition-colors hover:bg-brand-light"
                      >
                        {RIcon && <RIcon className="h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />}
                        <span className="font-medium text-brand-text">{content[r.slug].title}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </article>
  );
}
