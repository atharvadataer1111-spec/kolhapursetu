import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { useAuth } from "./AuthProvider";

export type RedirectState = { from?: string };

/**
 * Guards citizen transactions (apply, pay, complain, personal records).
 * Visitors are sent to /login and returned to the requested page afterwards.
 * The server checks the session on every API call as well; this guard is only for navigation.
 */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();

  if (loading) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-16 text-brand-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
        {t.common.loading}
      </p>
    );
  }
  if (!user) {
    const state: RedirectState = { from: location.pathname + location.search + location.hash };
    return <Navigate to="/login" replace state={state} />;
  }
  return <Outlet />;
}
