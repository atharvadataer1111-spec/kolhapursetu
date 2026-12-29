import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { ServiceGrid } from "./ServiceGrid";

export function CitizenServicesPage() {
  const { t } = useLanguage();
  const [params] = useSearchParams();
  const query = params.get("q") ?? "";

  return (
    <>
      <PageHeader title={t.servicesPage.title} intro={t.servicesPage.intro}>
        {query && (
          <p className="mt-4 flex flex-wrap items-center gap-3 text-brand-text">
            <span>
              {t.servicesPage.resultsFor} <strong>“{query}”</strong>
            </span>
            <Link to="/citizen-services" className="font-semibold text-brand-strong hover:underline">
              {t.servicesPage.clearSearch}
            </Link>
          </p>
        )}
      </PageHeader>
      <ServiceGrid query={query} />
    </>
  );
}
