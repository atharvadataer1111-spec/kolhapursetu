import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeftRight, ChevronDown, ListChecks, LogIn, LogOut, Menu, Search, UserRound, X } from "lucide-react";
import { useAuth } from "~/features/auth/AuthProvider";
import { useLanguage } from "~/i18n/LanguageProvider";
import { BrandLogo } from "./BrandLogo";
import { MobileMenu } from "./MobileMenu";
import { MAIN_NAV } from "./navigation";

export function Header() {
  const { t } = useLanguage();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [query, setQuery] = useState("");

  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  const handleLogout = useCallback(() => {
    setAccountOpen(false);
    setMenuOpen(false);
    // Leave the (possibly protected) page first, synchronously. Router updates are transitions,
    // so otherwise the session clear renders first and RequireAuth redirects to /login.
    void navigate("/", { flushSync: true });
    void logout();
  }, [logout, navigate]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  // Close the account dropdown on outside click or Escape.
  useEffect(() => {
    if (!accountOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!accountRef.current?.contains(e.target as Node)) setAccountOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAccountOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/citizen-services?q=${encodeURIComponent(q)}` : "/citizen-services");
    setSearchOpen(false);
    setQuery("");
  };

  const iconBtn =
    "grid h-10 w-10 place-items-center rounded-full text-brand-text transition-colors duration-200 hover:bg-brand-light hover:text-brand-strong";

  return (
    <>
    <header className="sticky top-0 z-50 border-b border-brand-border bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <div className="container-page flex h-[72px] items-center justify-between gap-4">
        {/* The brand never gives up space to the desktop nav (it may still truncate on small phones). */}
        <div className="min-w-0 xl:shrink-0">
          <BrandLogo />
        </div>

        {/* Seven links need ≥1280px; below that the three-line menu (drawer) is used. */}
        <nav aria-label={t.a11y.mainNav} className="hidden xl:block">
          <ul className="flex items-center 2xl:gap-2">
            {MAIN_NAV.map((item) => (
              <li key={item.href}>
                <NavLink
                  to={item.href}
                  end={item.href === "/"}
                  className={({ isActive }) =>
                    clsx(
                      "relative block whitespace-nowrap rounded-md px-2 py-2 text-[15px] font-medium transition-colors duration-200 2xl:px-3",
                      "after:absolute after:inset-x-2 after:-bottom-[13px] 2xl:after:inset-x-3 after:h-[3px] after:rounded-full after:transition-colors",
                      isActive
                        ? "text-brand-strong after:bg-brand-primary"
                        : "text-brand-text hover:text-brand-strong after:bg-transparent",
                    )
                  }
                >
                  {t.nav[item.key]}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            className={iconBtn}
            onClick={() => setSearchOpen((o) => !o)}
            aria-expanded={searchOpen}
            aria-controls="site-search"
            aria-label={searchOpen ? t.a11y.closeSearch : t.a11y.openSearch}
          >
            {searchOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Search className="h-5 w-5" aria-hidden="true" />}
          </button>

          {user ? (
            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((o) => !o)}
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                aria-label={t.a11y.accountMenu}
                className="flex items-center gap-1.5 rounded-full border border-brand-border py-1 pl-1 pr-2 transition-colors hover:bg-brand-light"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-strong text-sm font-bold text-white">
                  {user.name.trim().charAt(0).toUpperCase()}
                </span>
                <ChevronDown className="h-4 w-4 text-brand-muted" aria-hidden="true" />
              </button>
              {accountOpen && (
                <div role="menu" className="absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border border-brand-border bg-white shadow-lg">
                  <p className="border-b border-brand-border px-4 py-3 text-sm text-brand-muted">
                    {t.nav.signedInAs}
                    <span className="block truncate font-semibold text-brand-text">{user.name}</span>
                  </p>
                  <Link
                    role="menuitem"
                    to="/my-account"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2 px-4 py-2.5 text-sm text-brand-text hover:bg-brand-light"
                  >
                    <UserRound className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                    {t.nav.myAccount}
                  </Link>
                  <Link
                    role="menuitem"
                    to="/switch-profile"
                    data-testid="header-switch-profile"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2 px-4 py-2.5 text-sm text-brand-text hover:bg-brand-light"
                  >
                    <ArrowLeftRight className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                    {t.nav.switchProfile}
                  </Link>
                  <Link
                    role="menuitem"
                    to="/complaints"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2 px-4 py-2.5 text-sm text-brand-text hover:bg-brand-light"
                  >
                    <ListChecks className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                    {t.myComplaints.title}
                  </Link>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-brand-text hover:bg-brand-light"
                  >
                    <LogOut className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                    {t.nav.logout}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/login"
              className="flex h-10 items-center gap-2 rounded-full border-2 border-brand-primary px-2.5 text-sm font-semibold text-brand-strong transition-colors duration-200 hover:bg-brand-light sm:px-4"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{t.nav.login}</span>
              <span className="sr-only sm:hidden">{t.nav.login}</span>
            </Link>
          )}

          <button
            ref={menuButtonRef}
            type="button"
            className={clsx(iconBtn, "xl:hidden")}
            onClick={() => setMenuOpen(true)}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={t.a11y.openMenu}
          >
            <Menu className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div id="site-search" className="border-t border-brand-border bg-white">
          <form role="search" onSubmit={submitSearch} className="container-page flex items-center gap-2 py-3">
            <label htmlFor="site-search-input" className="sr-only">
              {t.nav.searchLabel}
            </label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-primary" aria-hidden="true" />
              <input
                ref={searchInputRef}
                id="site-search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setSearchOpen(false)}
                placeholder={t.nav.searchPlaceholder}
                className="form-input pl-11"
              />
            </div>
            <button type="submit" className="btn-primary rounded-lg px-5 py-3">
              {t.nav.searchSubmit}
            </button>
          </form>
        </div>
      )}
    </header>
    {/* Rendered outside <header>: its backdrop-filter would otherwise trap the fixed drawer. */}
    <MobileMenu open={menuOpen} onClose={closeMenu} onLogout={handleLogout} />
    </>
  );
}
