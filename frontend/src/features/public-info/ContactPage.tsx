import { Flame, MapPin, Phone, Siren } from "lucide-react";
import { DemoNotice, OfficialLink, PageHeader } from "~/components/ui/PageHeader";
import { KMC_CONTACTS, KMC_PAGES } from "~/data/kmcOfficial";
import { localizeDigits } from "~/i18n/digits";
import { useLanguage } from "~/i18n/LanguageProvider";

export function ContactPage() {
  const { t, lang } = useLanguage();
  const c = t.pages.contact;

  const phones = [
    { icon: Phone, label: c.phoneLabel, value: KMC_CONTACTS.main },
    { icon: Flame, label: c.fireLabel, value: KMC_CONTACTS.fireControl },
    { icon: Siren, label: `${t.utility.fire} — ${c.emergencyLabel}`, value: KMC_CONTACTS.fireEmergency },
  ];

  return (
    <>
      <PageHeader title={c.title} intro={c.intro} />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-[1.2fr_1fr]">
        <section className="rounded-2xl border border-brand-border bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-xl font-bold text-brand-text">{c.officeHeading}</h2>
          <p className="flex items-start gap-3 text-brand-text">
            <MapPin className="mt-1 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
            <span>{c.address}</span>
          </p>
          <ul className="mt-6 space-y-3">
            {phones.map(({ icon: Icon, label, value }) => (
              <li key={value.tel} className="flex items-center gap-3 rounded-xl bg-brand-light p-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white">
                  <Icon className="h-5 w-5 text-brand-primary" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm text-brand-muted">{label}</span>
                  <a href={`tel:${value.tel}`} className="text-lg font-semibold text-brand-text hover:text-brand-strong">
                    {localizeDigits(value.display, lang)}
                  </a>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs text-brand-muted">{c.sourceNote}</p>
        </section>
        <div className="space-y-6">
          <DemoNotice />
          <OfficialLink href={KMC_PAGES.contact} />
        </div>
      </div>
    </>
  );
}
