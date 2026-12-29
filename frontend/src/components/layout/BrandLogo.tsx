import { Link } from "react-router-dom";
import clsx from "clsx";
import { useLanguage } from "~/i18n/LanguageProvider";

/**
 * Kolhapur Municipal Corporation logo — the project's existing asset, served unmodified.
 * Shown as a municipal reference only; Kolhapur Setu is not an official KMC website
 * (see the footer disclaimer). Never recolour, crop or redraw it.
 */
export const KMC_LOGO = {
  /** Untouched original (411×415). Kept as the master; not served by default. */
  original: "/assets/images/brand/kmc-logo.png",
  /** Proportionally resized web copies of the original (logo is displayed at ≤64 CSS px). */
  web128: "/assets/images/brand/kmc-logo-128.png",
  web192: "/assets/images/brand/kmc-logo-192.png",
  width: 411,
  height: 415,
} as const;

export function KmcLogo({ className }: { className?: string }) {
  const { t } = useLanguage();
  return (
    <img
      src={KMC_LOGO.web128}
      srcSet={`${KMC_LOGO.web128} 2x, ${KMC_LOGO.web192} 3x`}
      width={KMC_LOGO.width}
      height={KMC_LOGO.height}
      alt={t.brand.kmcLogoAlt}
      decoding="async"
      // Height drives the size; width follows the original aspect ratio (no distortion).
      className={clsx("w-auto shrink-0 object-contain", className)}
    />
  );
}

/** Kolhapur Setu's own mark (a bridge arch — "setu"), used where KMC identity is not appropriate. */
export function BrandMark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
      <rect width="40" height="40" rx="10" fill="#F58220" />
      <path d="M6 27c4.5-9 9-13.5 14-13.5S29.5 18 34 27" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M6 30.5h28" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M13 30.5v-7.5M20 30.5V20M27 30.5v-7.5" stroke="#FFF1E5" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Header / drawer brand: KMC logo alongside the Kolhapur Setu name. */
export function BrandLogo({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useLanguage();
  return (
    <Link to="/" onClick={onNavigate} aria-label={t.brand.homeLabel} className="flex min-w-0 items-center gap-2.5 rounded-lg sm:gap-3">
      <KmcLogo className="h-11 sm:h-12 lg:h-14" />
      <span className="hidden h-10 w-px bg-brand-border sm:block" aria-hidden="true" />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-lg font-bold text-brand-text sm:text-xl">{t.brand.name}</span>
        <span className="truncate text-xs font-medium text-brand-strong">{t.brand.descriptor}</span>
      </span>
    </Link>
  );
}
