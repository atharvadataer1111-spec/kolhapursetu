import { Outlet } from "react-router-dom";
import { FlaskConical } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";

/**
 * Wraps the existing transaction modules (forms, payments) without modifying them:
 * states plainly that nothing is submitted to KMC.
 */
export function DemoTransactionLayout() {
  const { t } = useLanguage();
  return (
    <>
      <div role="note" className="mx-auto mb-6 flex max-w-4xl items-start gap-3 rounded-xl border border-brand-primary/50 bg-brand-light p-4">
        <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
        <p className="text-sm text-brand-text">
          <strong className="text-brand-strong">{t.transactionBanner.title}.</strong> {t.transactionBanner.body}
        </p>
      </div>
      <Outlet />
    </>
  );
}
