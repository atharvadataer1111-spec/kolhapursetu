import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { ServiceGrid } from "~/features/citizen-services/ServiceGrid";
import { useLanguage } from "~/i18n/LanguageProvider";
import { Hero } from "./components/Hero";

/**
 * Public Citizen Desk — the home page for every visitor.
 * Checkpoint B: hero + the existing services. Full Service Desk arrives in Checkpoint C.
 */
export function HomePage() {
  const { t } = useLanguage();

  return (
    <>
      <Hero />

      <section id="services" aria-labelledby="services-title" className="scroll-mt-24 container-page py-14 md:py-20">
        <div className="mb-8 flex flex-col gap-3 md:mb-10 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 id="services-title" className="text-2xl font-bold text-brand-text md:text-3xl">
              {t.services.heading}
            </h2>
            <p className="mt-2 max-w-2xl text-brand-muted">{t.services.subheading}</p>
          </div>
          <Link to="/citizen-services" className="inline-flex items-center gap-1.5 font-semibold text-brand-strong hover:underline">
            {t.servicesPage.clearSearch}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <ServiceGrid />
      </section>
    </>
  );
}
