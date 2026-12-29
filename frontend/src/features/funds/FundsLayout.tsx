import { NavLink, Outlet, useSearchParams } from "react-router-dom";
import { carry } from "./params";
import clsx from "clsx";
import { Info } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { useAuth } from "~/features/auth/AuthProvider";

/** Municipal Fund Transparency: header, section tabs and the independence note. Reading is public. */
export function FundsLayout() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [params] = useSearchParams();
  // Keep the chosen year and dataset when moving between sections (the project list filters by
  // year only when asked, so it receives the dataset alone).
  const keep = carry(params);
  const tabs = [
    { to: `/funds${carry(params, ["fy"])}`, end: true, label: t.funds.tabs.overview, key: "overview" },
    { to: `/funds/prabhags${keep}`, end: false, label: t.funds.tabs.prabhags, key: "prabhags" },
    { to: `/funds/projects${carry(params, ["dataset"])}`, end: false, label: t.funds.tabs.projects, key: "projects" },
    { to: "/funds/sources", end: false, label: t.funds.tabs.sources, key: "sources" },
    // Convenience only: the server checks the role on every admin request.
    ...(user?.role === "admin" ? [{ to: "/funds/admin", end: false, label: t.funds.tabs.admin, key: "admin" }] : []),
  ];

  return (
    <div className="mx-auto max-w-5xl" data-testid="funds-module">
      <PageHeader title={t.funds.title} intro={t.funds.subtitle}>
        <p role="note" className="mt-4 flex max-w-3xl items-start gap-2 text-sm text-brand-muted">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
          {t.funds.independent}
        </p>
      </PageHeader>

      <nav aria-label={t.funds.tabsLabel} className="-mx-4 mb-6 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1 border-b border-brand-border">
          {tabs.map((tab) => (
            <li key={tab.key}>
              <NavLink
                to={tab.to}
                end={tab.end}
                data-testid={`funds-tab-${tab.key}`}
                className={({ isActive }) =>
                  clsx(
                    "-mb-px inline-flex min-h-11 items-center border-b-[3px] px-3 text-sm font-semibold transition-colors sm:px-4",
                    isActive ? "border-brand-primary text-brand-strong" : "border-transparent text-brand-muted hover:text-brand-text",
                  )
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Outlet />
    </div>
  );
}
