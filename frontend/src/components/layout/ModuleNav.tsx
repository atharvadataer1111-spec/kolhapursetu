import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useLanguage } from "~/i18n/LanguageProvider";
import { activeModule, MODULE_NAV } from "./navigation";

/**
 * Persistent bottom navigation for phones and tablets (below 1024px), Android-style:
 * five equal tabs, icon + short label, an orange indicator on the active tab, and padding
 * for the system gesture/navigation area (safe-area inset).
 */
export function BottomNav() {
  const { t } = useLanguage();
  const active = activeModule(useLocation().pathname);
  return (
    <nav
      aria-label={t.modules.navLabel}
      data-testid="bottom-nav"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-brand-border bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_rgba(41,41,41,0.06)] backdrop-blur supports-[backdrop-filter]:bg-white/90 lg:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-xl grid-cols-5">
        {MODULE_NAV.map(({ key, href, icon: Icon }) => {
          const isActive = active === key;
          return (
            <li key={key} className="min-w-0">
              <Link
                to={href}
                data-testid={`bottom-nav-${key}`}
                aria-current={isActive ? "page" : undefined}
                aria-label={t.modules[key]}
                className={clsx(
                  "relative flex h-full flex-col items-center justify-center gap-1 px-0.5 text-center transition-colors",
                  isActive ? "text-brand-strong" : "text-brand-muted hover:text-brand-strong",
                )}
              >
                <span
                  aria-hidden="true"
                  className={clsx("absolute top-0 h-[3px] w-10 rounded-b-full transition-colors", isActive ? "bg-brand-primary" : "bg-transparent")}
                />
                <span className={clsx("grid h-7 w-12 place-items-center rounded-full transition-colors", isActive && "bg-brand-light")}>
                  <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={isActive ? 2.4 : 2} />
                </span>
                <span className={clsx("block w-full truncate text-[11px] leading-tight", isActive ? "font-bold" : "font-medium")}>
                  {t.modules.short[key]}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The same five modules on large screens, as a slim strip under the header. */
export function ModuleBar() {
  const { t } = useLanguage();
  const active = activeModule(useLocation().pathname);
  return (
    <nav aria-label={t.modules.navLabel} data-testid="module-bar" className="hidden border-b border-brand-border bg-brand-background lg:block">
      <ul className="container-page flex h-12 items-center gap-1">
        {MODULE_NAV.map(({ key, href, icon: Icon }) => {
          const isActive = active === key;
          return (
            <li key={key}>
              <Link
                to={href}
                data-testid={`module-bar-${key}`}
                aria-current={isActive ? "page" : undefined}
                className={clsx(
                  "flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-sm transition-colors",
                  isActive ? "bg-brand-strong font-semibold text-white" : "font-medium text-brand-text hover:bg-brand-light hover:text-brand-strong",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {t.modules[key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
