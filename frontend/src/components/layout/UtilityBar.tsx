import { Link } from "react-router-dom";
import { Flame, LogIn, Phone, UserPlus, UserRound } from "lucide-react";
import { TextSizeControls } from "~/components/accessibility/TextSizeControls";
import { KMC_CONTACTS } from "~/data/kmcOfficial";
import { useAuth } from "~/features/auth/AuthProvider";
import { localizeDigits } from "~/i18n/digits";
import { useLanguage } from "~/i18n/LanguageProvider";
import { LanguageSwitch } from "./LanguageSwitch";

const divider = <span className="hidden h-4 w-px bg-white/30 sm:block" aria-hidden="true" />;

export function UtilityBar() {
  const { t, lang } = useLanguage();
  const { user } = useAuth();

  return (
    <div className="bg-brand-strong text-white">
      <div className="container-page flex h-10 items-center justify-between gap-3 text-xs sm:text-sm">
        {/* Verified KMC contact numbers */}
        <div className="flex min-w-0 items-center gap-4">
          <a href={`tel:${KMC_CONTACTS.main.tel}`} className="flex items-center gap-1.5 whitespace-nowrap font-medium hover:underline">
            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{t.utility.kmcContact}:</span>
            <span>{localizeDigits(KMC_CONTACTS.main.display, lang)}</span>
          </a>
          <a href={`tel:${KMC_CONTACTS.fireEmergency.tel}`} className="hidden items-center gap-1.5 whitespace-nowrap font-medium hover:underline md:flex">
            <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.utility.fire}:</span>
            <span>{localizeDigits(KMC_CONTACTS.fireEmergency.display, lang)}</span>
          </a>
        </div>

        <div className="flex items-center gap-3">
          <TextSizeControls className="hidden sm:flex" />
          {divider}
          <LanguageSwitch />
          {divider}
          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <Link to="/my-account" className="flex items-center gap-1.5 font-medium hover:underline">
                <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                {t.nav.myAccount}
              </Link>
            ) : (
              <>
                <Link to="/login" className="flex items-center gap-1.5 font-medium hover:underline">
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.utility.login}
                </Link>
                <Link to="/register" className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1 font-semibold text-brand-strong transition-colors hover:bg-brand-light">
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.utility.register}
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
