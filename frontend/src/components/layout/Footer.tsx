import { Link } from "react-router-dom";
import { Info } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { KmcLogo } from "./BrandLogo";

const year = new Date().getFullYear();

/** Interim footer. The comprehensive footer is built in Checkpoint E. */
export function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="bg-brand-strong text-white">
      <div className="container-page py-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            {/* White disc behind the logo only for contrast on orange; the logo itself is untouched. */}
            <span className="grid shrink-0 place-items-center rounded-full bg-white p-1 shadow-sm">
              <KmcLogo className="h-14 sm:h-16" />
            </span>
            <div>
              <p className="text-lg font-bold">{t.brand.name}</p>
              <p className="text-sm text-white/90">{t.footer.tagline}</p>
            </div>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium">
            <Link to="/contact" className="hover:underline">
              {t.footer.contact}
            </Link>
            <Link to="/photo-credits" className="hover:underline">
              {t.footer.photoCredits}
            </Link>
          </nav>
        </div>

        <div className="mt-6 space-y-2 border-t border-white/25 pt-4">
          <p className="flex items-start gap-2 text-sm font-semibold">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {t.footer.independentDisclaimer}
          </p>
          <p className="text-xs leading-relaxed text-white/90">{t.footer.logoNote}</p>
          <p className="text-xs leading-relaxed text-white/90">
            {t.common.demoNotice} © {year} {t.footer.rights}
          </p>
        </div>
      </div>
    </footer>
  );
}
