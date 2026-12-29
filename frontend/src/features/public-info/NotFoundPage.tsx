import { Link } from "react-router-dom";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";

export function NotFoundPage() {
  const { t } = useLanguage();
  return (
    <>
      <PageHeader title={t.notFound.title} intro={t.notFound.body} />
      <Link to="/" className="btn-primary inline-block rounded-lg px-5 py-2.5">
        {t.common.backHome}
      </Link>
    </>
  );
}
