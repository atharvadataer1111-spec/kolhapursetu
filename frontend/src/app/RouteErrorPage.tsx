import { useEffect } from "react";
import { useRouteError } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { en } from "~/i18n/en";
import { mr } from "~/i18n/mr";

/**
 * Last-resort screen for errors thrown while rendering a route (replaces React Router's
 * developer error page). Deliberately uses NO app context (language, auth, text size):
 * it must still render if a provider is the thing that failed. Language comes straight
 * from localStorage. A Reload button matters in the Android WebView, which has no browser UI.
 */
export function RouteErrorPage() {
  const error = useRouteError();
  let lang: "en" | "mr" = "en";
  try {
    lang = localStorage.getItem("ks-language") === "mr" ? "mr" : "en";
  } catch {
    /* storage unavailable */
  }
  const t = (lang === "mr" ? mr : en).appError;

  useEffect(() => {
    console.error("Route error:", error);
  }, [error]);

  return (
    <div lang={lang} className="flex min-h-screen items-center justify-center bg-brand-background p-6">
      <div role="alert" className="w-full max-w-md rounded-2xl border border-brand-border bg-white p-6 text-center shadow-sm">
        <span className="mx-auto mb-4 block h-1 w-12 rounded-full bg-brand-primary" aria-hidden="true" />
        <h1 className="text-2xl font-bold text-brand-text">{t.title}</h1>
        <p className="mt-2 text-brand-muted">{t.body}</p>
        <div className="mt-6 flex flex-col gap-3">
          <button type="button" onClick={() => window.location.reload()} className="btn-primary inline-flex items-center justify-center gap-2 rounded-lg py-3">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {t.reload}
          </button>
          {/* Plain link (full page load), not router navigation: the router state may be the problem. */}
          <a href="/" className="btn-outline rounded-lg py-2.5">
            {t.home}
          </a>
        </div>
      </div>
    </div>
  );
}
