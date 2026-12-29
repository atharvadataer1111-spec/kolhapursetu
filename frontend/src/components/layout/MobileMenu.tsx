import { useEffect, useRef } from "react";
import { NavLink, Link } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeftRight, ChevronRight, LogIn, LogOut, Phone, UserPlus, UserRound, X } from "lucide-react";
import { TextSizeControls } from "~/components/accessibility/TextSizeControls";
import { KMC_CONTACTS } from "~/data/kmcOfficial";
import { useAuth } from "~/features/auth/AuthProvider";
import { localizeDigits } from "~/i18n/digits";
import { useLanguage } from "~/i18n/LanguageProvider";
import { BrandLogo } from "./BrandLogo";
import { LanguageSwitch } from "./LanguageSwitch";
import { MAIN_NAV } from "./navigation";

type Props = {
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
};

export function MobileMenu({ open, onClose, onLogout }: Props) {
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const closeRef = useRef<HTMLButtonElement>(null);

  // Lock page scroll, focus the close button, close on Escape.
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <div className={clsx("fixed inset-0 z-[60] xl:hidden", open ? "visible" : "invisible")} aria-hidden={!open}>
      <div
        className={clsx("absolute inset-0 bg-brand-ink/50 transition-opacity duration-300", open ? "opacity-100" : "opacity-0")}
        onClick={onClose}
      />
      <div
        id="mobile-menu"
        role="dialog"
        aria-modal="true"
        aria-label={t.nav.menuTitle}
        className={clsx(
          "absolute right-0 top-0 flex h-full w-[min(22rem,88vw)] flex-col bg-white shadow-2xl transition-transform duration-300 ease-out",
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-brand-border px-4 py-3">
          <BrandLogo onNavigate={onClose} />
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t.a11y.closeMenu}
            className="grid h-10 w-10 place-items-center rounded-full text-brand-text hover:bg-brand-light"
          >
            <X className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <nav aria-label={t.a11y.mainNav}>
            <ul className="space-y-1">
              {MAIN_NAV.map((item) => (
                <li key={item.href}>
                  <NavLink
                    to={item.href}
                    end={item.href === "/"}
                    onClick={onClose}
                    className={({ isActive }) =>
                      clsx(
                        "flex items-center justify-between rounded-xl px-4 py-3 text-base font-medium transition-colors",
                        isActive ? "bg-brand-light text-brand-strong" : "text-brand-text hover:bg-brand-light/60",
                      )
                    }
                  >
                    {t.nav[item.key]}
                    <ChevronRight className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-6 space-y-3 rounded-xl border border-brand-border p-4">
            {user ? (
              <>
                <p className="text-sm text-brand-muted">
                  {t.nav.signedInAs} <span className="font-semibold text-brand-text">{user.name}</span>
                </p>
                <Link to="/my-account" onClick={onClose} className="btn-primary flex items-center justify-center gap-2 rounded-lg py-3">
                  <UserRound className="h-4 w-4" aria-hidden="true" />
                  {t.nav.myAccount}
                </Link>
                <Link to="/switch-profile" onClick={onClose} data-testid="menu-switch-profile" className="btn-outline flex items-center justify-center gap-2 rounded-lg py-2.5">
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  {t.nav.switchProfile}
                </Link>
                <button type="button" onClick={onLogout} className="btn-outline flex w-full items-center justify-center gap-2 rounded-lg py-2.5">
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {t.nav.logout}
                </button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={onClose} className="btn-primary flex items-center justify-center gap-2 rounded-lg py-3">
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  {t.utility.login}
                </Link>
                <Link to="/register" onClick={onClose} className="btn-outline flex items-center justify-center gap-2 rounded-lg py-2.5">
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {t.utility.register}
                </Link>
              </>
            )}
          </div>

          <div className="mt-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-brand-muted">{t.a11y.language}</span>
              <LanguageSwitch tone="onWhite" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-brand-muted">{t.a11y.textSize}</span>
              <TextSizeControls tone="onWhite" />
            </div>
          </div>
        </div>

        <a
          href={`tel:${KMC_CONTACTS.main.tel}`}
          className="flex items-center gap-2 border-t border-brand-border bg-brand-light px-4 py-3 text-sm font-medium text-brand-strong"
        >
          <Phone className="h-4 w-4" aria-hidden="true" />
          {t.utility.kmcContact}: {localizeDigits(KMC_CONTACTS.main.display, lang)}
        </a>
      </div>
    </div>
  );
}
