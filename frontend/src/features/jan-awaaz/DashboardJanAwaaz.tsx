import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, ChevronRight, Loader2, Megaphone } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { api } from "~/lib/api";
import { errorMessage, formatDate } from "~/lib/apiMessages";
import type { MyActivity } from "./api";
import { notificationText, num, StageBadge } from "./shared";
import { useJa } from "./strings";

/** Dashboard summary of the citizen's Jan Awaaz activity (raised, supported, unread updates). */
export function DashboardJanAwaaz() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const [data, setData] = useState<MyActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    api<MyActivity>("/jan-awaaz/my-activity")
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(errorMessage(e, t, lang)));
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recent = data ? [...data.raised, ...data.supported].slice(0, 4) : [];
  return (
    <section aria-labelledby="dash-ja" data-testid="dash-jan-awaaz" className="rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="dash-ja" className="flex items-center gap-2 text-lg font-bold text-brand-text">
          <Megaphone className="h-5 w-5 text-brand-primary" aria-hidden="true" />
          {s.activity.dashboardTitle}
        </h2>
        <Link to="/jan-awaaz/my-activity" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-strong hover:underline">
          {s.activity.open}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-brand-strong">{t.dashboard.loadError} {error}</p>}
      {!data && !error && (
        <p role="status" className="mt-4 flex items-center gap-2 text-brand-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand-primary" aria-hidden="true" />
          {t.common.loading}
        </p>
      )}
      {data && (
        <>
          <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
            {([
              [s.activity.dashboardRaised, data.raised.length],
              [s.activity.dashboardSupported, data.supported.length],
              [s.activity.dashboardUnread, data.unread],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-xl bg-brand-background p-3">
                <dt className="text-xs font-semibold text-brand-muted">{label}</dt>
                <dd className="text-2xl font-bold text-brand-text">{num(value, lang)}</dd>
              </div>
            ))}
          </dl>
          {data.notifications[0] && !data.notifications[0].read && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-brand-primary/40 bg-brand-light p-3 text-sm text-brand-strong">
              <Bell className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {notificationText(data.notifications[0], s, lang)}
            </p>
          )}
          {recent.length > 0 ? (
            <ul className="mt-2 divide-y divide-brand-border">
              {recent.map((i) => (
                <li key={`${i.reference}-${i.is_mine}`}>
                  <Link to={`/jan-awaaz/issues/${i.reference}`} className="flex items-center gap-3 py-3 hover:text-brand-strong">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-brand-text">{i.title}</p>
                      <p className="text-xs text-brand-muted">
                        {i.is_mine ? s.yours : s.detail.supported} · {formatDate(i.created_at, lang)}
                      </p>
                    </div>
                    <StageBadge stage={i.stage} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-brand-muted">
              {s.activity.noneRaised}{" "}
              <Link to="/jan-awaaz" className="font-semibold text-brand-strong underline">{s.title}</Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}
