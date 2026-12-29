import type { ReactNode } from "react";
import { ExternalLink, Info } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";

export function PageHeader({ title, intro, children }: { title: string; intro?: string; children?: ReactNode }) {
  return (
    <header className="mb-8 border-b border-brand-border pb-6">
      <span className="mb-3 block h-1 w-12 rounded-full bg-brand-primary" aria-hidden="true" />
      <h1 className="text-3xl font-bold text-brand-text md:text-4xl">{title}</h1>
      {intro && <p className="mt-3 max-w-3xl text-lg text-brand-muted">{intro}</p>}
      {children}
    </header>
  );
}

/** States plainly that Kolhapur Setu is a prototype, not an official KMC service. */
export function DemoNotice({ text }: { text?: string }) {
  const { t } = useLanguage();
  return (
    <p className="flex items-start gap-3 rounded-xl border border-brand-border bg-brand-light p-4 text-sm text-brand-text">
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
      {text ?? t.common.demoNotice}
    </p>
  );
}

export function OfficialLink({ href }: { href: string }) {
  const { t } = useLanguage();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="btn-outline inline-flex items-center gap-2 rounded-lg py-2.5"
    >
      {t.common.visitOfficial}
      <ExternalLink className="h-4 w-4" aria-hidden="true" />
      <span className="sr-only">{t.common.opensInNewTab}</span>
    </a>
  );
}
