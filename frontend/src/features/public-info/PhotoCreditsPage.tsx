import { ExternalLink } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { PHOTO_CREDITS } from "~/data/photoCredits";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { LEADERSHIP, REPRESENTATIVES_SOURCE, WARD_MEMBERS } from "~/data/representatives";
import { fill } from "~/features/representatives/recipients";

export function PhotoCreditsPage() {
  const { t, lang } = useLanguage();

  return (
    <>
      <PageHeader title={t.credits.title} intro={t.credits.intro} />
      <ul className="grid max-w-5xl gap-6 md:grid-cols-2">
        {PHOTO_CREDITS.map((p) => (
          <li key={p.id} className="overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm">
            <img
              src={p.files[p.files.length - 1]}
              alt={p.title[lang]}
              loading="lazy"
              className="aspect-[16/9] w-full object-cover"
            />
            <div className="space-y-3 p-5">
              <h2 className="text-lg font-bold text-brand-text">{p.title[lang]}</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-brand-muted">{t.credits.photographer}</dt>
                <dd className="font-medium text-brand-text">{p.author}</dd>
                <dt className="text-brand-muted">{t.credits.licence}</dt>
                <dd>
                  <a href={p.licenceUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-strong hover:underline">
                    {p.licence}
                  </a>
                </dd>
                <dt className="text-brand-muted">{t.credits.usedOn}</dt>
                <dd className="text-brand-text">{p.usedOn[lang]}</dd>
              </dl>
              <a
                href={p.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"
              >
                {t.credits.viewOriginal}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">{t.common.opensInNewTab}</span>
              </a>
            </div>
          </li>
        ))}
      </ul>

      <section aria-labelledby="official-photos" data-testid="official-photo-credits" className="mt-12 max-w-5xl rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-6">
        <h2 id="official-photos" className="text-lg font-bold text-brand-text">
          {t.credits.officialTitle}
        </h2>
        <p className="mt-2 text-brand-text">{t.credits.officialBody}</p>
        <p className="mt-2 text-sm font-medium text-brand-muted">
          {fill(t.credits.officialCount, {
            count: localizeDigits(String(OFFICIAL_PHOTO_COUNT), lang),
            date: localizeDigits(REPRESENTATIVES_SOURCE.lastVerified, lang),
          })}
        </p>
        <h3 className="mt-4 text-sm font-semibold text-brand-text">{t.credits.officialSource}</h3>
        <ul className="mt-1 space-y-1 text-sm">
          {Object.values(REPRESENTATIVES_SOURCE.pages).map((url) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 break-all font-medium text-brand-strong hover:underline">
                {url}
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">{t.common.opensInNewTab}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** Unique local photo files: every ward member, plus leadership photos not reused from a ward entry. */
const OFFICIAL_PHOTO_COUNT = new Set([...WARD_MEMBERS.map((m) => m.photo), ...LEADERSHIP.map((l) => l.photo)]).size;
