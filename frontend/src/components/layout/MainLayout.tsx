import { Outlet, ScrollRestoration } from "react-router-dom";
import { useLanguage } from "~/i18n/LanguageProvider";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { BottomNav, ModuleBar } from "./ModuleNav";
import { UtilityBar } from "./UtilityBar";

/**
 * Shell shared by every page: utility bar, sticky header, module navigation, footer.
 * Pages control their own width. The module navigation lives only here, so nested layouts
 * never render a second copy.
 */
export function MainLayout() {
  const { t } = useLanguage();
  return (
    // Bottom padding keeps the footer clear of the fixed bottom bar on phones.
    <div className="flex min-h-screen flex-col bg-brand-background pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-semibold focus:text-brand-strong focus:shadow-lg"
      >
        {t.a11y.skipToContent}
      </a>
      <UtilityBar />
      <Header />
      <ModuleBar />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      <Footer />
      <BottomNav />
      <ScrollRestoration />
    </div>
  );
}

/** Standard centred page width, used by all pages except the full-bleed home page. */
export function ContainedLayout() {
  return (
    <div className="container-page py-8 md:py-12">
      <Outlet />
    </div>
  );
}
