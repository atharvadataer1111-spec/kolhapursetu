import { DemoNotice, OfficialLink, PageHeader } from "~/components/ui/PageHeader";
import { PublicAnnouncements } from "~/features/mayor/PublicAnnouncements";
import { KMC_PAGES } from "~/data/kmcOfficial";
import { useLanguage } from "~/i18n/LanguageProvider";

type Topic = "city" | "notices" | "departments";

const OFFICIAL_PAGE: Record<Topic, string> = {
  city: KMC_PAGES.aboutCity,
  notices: KMC_PAGES.notices,
  departments: KMC_PAGES.departments,
};

/**
 * Honest interim page for public sections built in later checkpoints:
 * it explains the section and points to the official source instead of inventing content.
 */
export function PublicInfoPage({ topic }: { topic: Topic }) {
  const { t } = useLanguage();
  const page = t.pages[topic];

  return (
    <>
      <PageHeader title={page.title} intro={page.intro} />
      <div className="max-w-3xl space-y-6">
        {topic === "notices" && <PublicAnnouncements />}
        <DemoNotice text={t.common.comingSoon} />
        <div className="rounded-2xl border border-brand-border bg-white p-6 shadow-sm">
          <p className="mb-4 text-brand-text">{t.common.officialSource}.</p>
          <OfficialLink href={OFFICIAL_PAGE[topic]} />
        </div>
      </div>
    </>
  );
}
