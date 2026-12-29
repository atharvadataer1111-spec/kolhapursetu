import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Bell, CheckCheck, Loader2, Plus } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { fill } from "~/features/representatives/recipients";
import { api } from "~/lib/api";
import { errorMessage, formatDateTime } from "~/lib/apiMessages";
import type { IssueSummary, MyActivity } from "./api";
import { IssueCard, notificationText, num } from "./shared";
import { useJa } from "./strings";

/** The signed-in citizen's issues, supported issues and in-app notifications. */
export function MyActivityPage() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const [data, setData] = useState<MyActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    api<MyActivity>("/jan-awaaz/my-activity")
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e, t, lang)));
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const markAll = async () => {
    setBusy(true);
    try {
      await api("/jan-awaaz/notifications/read", { method: "POST", json: { all: true } });
      await load();
    } catch (e) {
      setError(errorMessage(e, t, lang));
    } finally {
      setBusy(false);
    }
  };

  const list = (items: IssueSummary[], empty: string, testid: string) =>
    items.length === 0 ? (
      <p className="rounded-2xl border border-dashed border-brand-border bg-white p-6 text-sm text-brand-muted" data-testid={`${testid}-empty`}>{empty}</p>
    ) : (
      <ul className="grid gap-4 sm:grid-cols-2" data-testid={testid}>
        {items.map((i) => (
          <li key={i.reference}>
            <IssueCard issue={i} />
          </li>
        ))}
      </ul>
    );

  return (
    <div className="mx-auto max-w-6xl" data-testid="ja-activity">
      <Link to="/jan-awaaz" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {s.detail.back}
      </Link>
      <PageHeader title={s.activity.title}>
        <Link to="/jan-awaaz/new" className="btn-primary mt-4 inline-flex min-h-12 items-center gap-2 px-5">
          <Plus className="h-5 w-5" aria-hidden="true" />
          {s.raise}
        </Link>
      </PageHeader>
      {error && <p role="alert" className="mb-4 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">{error}</p>}
      {!data ? (
        !error && (
          <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
            <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
            {t.common.loading}
          </p>
        )
      ) : (
        <div className="grid gap-8 lg:grid-cols-3">
          <div className="space-y-8 lg:col-span-2">
            <section aria-labelledby="ja-raised">
              <h2 id="ja-raised" className="mb-3 text-xl font-bold text-brand-text">{s.activity.raised}</h2>
              {list(data.raised, s.activity.noneRaised, "ja-raised-list")}
            </section>
            <section aria-labelledby="ja-supported">
              <h2 id="ja-supported" className="mb-3 text-xl font-bold text-brand-text">{s.activity.supported}</h2>
              {list(data.supported, s.activity.noneSupported, "ja-supported-list")}
            </section>
          </div>
          <section aria-labelledby="ja-notes" className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl border border-brand-border bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="ja-notes" className="flex items-center gap-2 text-lg font-bold text-brand-text">
                  <Bell className="h-5 w-5 text-brand-primary" aria-hidden="true" />
                  {s.activity.notifications}
                </h2>
                {data.unread > 0 && (
                  <span className="rounded-full bg-brand-strong px-2.5 py-0.5 text-xs font-bold text-white" data-testid="ja-unread">
                    {fill(s.activity.unread, { n: num(data.unread, lang) })}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-brand-muted">{s.inAppOnly}</p>
              {data.notifications.length === 0 ? (
                <p className="mt-3 text-sm text-brand-muted">{s.activity.noneNotifications}</p>
              ) : (
                <ul className="mt-3 divide-y divide-brand-border" data-testid="ja-notifications">
                  {data.notifications.map((n) => (
                    <li key={n.id} data-kind={n.kind} data-read={n.read} className={clsx("py-2.5 text-sm", !n.read && "font-semibold")}>
                      <Link to={`/jan-awaaz/issues/${n.reference}`} className="block hover:text-brand-strong">
                        <span className="block text-brand-text">{notificationText(n, s, lang)}</span>
                        <span className="mt-0.5 block text-xs font-normal text-brand-muted">
                          {n.title} · {formatDateTime(n.created_at, lang)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {data.unread > 0 && (
                <button type="button" onClick={() => void markAll()} disabled={busy} className="btn-outline mt-3 inline-flex min-h-10 items-center gap-2 disabled:opacity-60" data-testid="ja-mark-read">
                  <CheckCheck className="h-4 w-4" aria-hidden="true" />
                  {s.activity.markAll}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
