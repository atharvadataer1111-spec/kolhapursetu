import { useState } from "react";
import clsx from "clsx";
import { ExternalLink, Lock, UserRound, type LucideIcon } from "lucide-react";
import { ServiceCard } from "~/components/ui/ServiceCard";
import { localizeDigits } from "~/i18n/digits";
import { useLanguage } from "~/i18n/LanguageProvider";
import { serviceContentEn } from "~/i18n/serviceContent.en";
import { serviceContentMr } from "~/i18n/serviceContent.mr";
import { useServiceContent } from "~/i18n/useServiceContent";
import { SERVICE_CATEGORIES, SERVICES_CATALOG, type ServiceAccess, type ServiceCategory } from "./catalog";

const WORD_SPLIT = /[\s,.;:()·/'"“”‘’–—-]+/;

/**
 * Every query word must START a word in the service text (English or Marathi, whatever the
 * current UI language). Prefix matching avoids hits inside words ("rti" in "birth") while
 * still matching Marathi compounds ("पाणी" → "पाणीपट्टी").
 */
function matchesQuery(q: string, texts: string[]) {
  const terms = q.split(WORD_SPLIT).filter(Boolean);
  if (terms.length === 0) return true;
  const words = texts.join(" ").toLowerCase().split(WORD_SPLIT).filter(Boolean);
  return terms.every((term) => words.some((w) => w.startsWith(term)));
}

export const ACCESS_ICON: Record<ServiceAccess["kind"], LucideIcon> = {
  transaction: Lock,
  account: UserRound,
  official: ExternalLink,
};

/**
 * Citizen Service Desk grid: every card opens the PUBLIC information page for the service.
 * Category chips filter the list; the optional query searches both languages.
 */
export function ServiceGrid({ query = "" }: { query?: string }) {
  const { t, lang } = useLanguage();
  const content = useServiceContent();
  const [category, setCategory] = useState<ServiceCategory | "all">("all");
  const q = query.trim().toLowerCase();

  const visible = SERVICES_CATALOG.filter((s) => category === "all" || s.category === category).filter((s) =>
    matchesQuery(q, [serviceContentEn[s.slug].title, serviceContentEn[s.slug].summary, serviceContentMr[s.slug].title, serviceContentMr[s.slug].summary]),
  );

  const chip = (value: ServiceCategory | "all", label: string) => {
    const active = category === value;
    return (
      <button
        key={value}
        type="button"
        aria-pressed={active}
        onClick={() => setCategory(value)}
        className={clsx(
          "rounded-full border px-4 py-2 text-sm font-medium transition-colors duration-200",
          active
            ? "border-brand-strong bg-brand-strong text-white"
            : "border-brand-border bg-white text-brand-text hover:border-brand-primary hover:bg-brand-light",
        )}
      >
        {label}
      </button>
    );
  };

  return (
    <div>
      <div role="group" aria-label={t.serviceDesk.filterLabel} className="mb-6 flex flex-wrap gap-2">
        {chip("all", t.serviceDesk.all)}
        {SERVICE_CATEGORIES.map((c) => chip(c, t.serviceDesk.categories[c]))}
      </div>

      <p className="mb-4 text-sm text-brand-muted" aria-live="polite">
        {localizeDigits(String(visible.length), lang)} {t.serviceDesk.count}
      </p>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-brand-border bg-white p-6 text-brand-muted">{t.servicesPage.noResults}</p>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((s) => (
            <ServiceCard
              key={s.slug}
              id={s.slug}
              href={`/services/${s.slug}`}
              icon={s.icon}
              title={content[s.slug].title}
              description={content[s.slug].summary}
              actionLabel={t.services.viewDetails}
              badge={t.serviceDesk.access[s.access.kind]}
              badgeIcon={ACCESS_ICON[s.access.kind]}
            />
          ))}
        </div>
      )}
    </div>
  );
}
