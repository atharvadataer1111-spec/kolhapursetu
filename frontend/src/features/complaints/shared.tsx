import clsx from "clsx";
import { CheckCircle2, CircleDot, Clock, Search, XCircle, type LucideIcon } from "lucide-react";
import type { Language } from "~/i18n/LanguageProvider";
import type { Translations } from "~/i18n/en";
import { useLanguage } from "~/i18n/LanguageProvider";
import type { ComplaintRecipient, ComplaintStatus } from "~/lib/api";
import { GENERAL_RECIPIENT, recipientDesignation, recipientName, resolveRecipient, type Recipient } from "~/features/representatives/recipients";

// Orange/white palette only: statuses differ by icon and shade, not by extra colours.
const STATUS_STYLE: Record<ComplaintStatus, { icon: LucideIcon; className: string }> = {
  submitted: { icon: CircleDot, className: "border-brand-border bg-white text-brand-text" },
  under_review: { icon: Search, className: "border-brand-primary/40 bg-brand-light text-brand-strong" },
  in_progress: { icon: Clock, className: "border-brand-primary bg-brand-light text-brand-strong" },
  resolved: { icon: CheckCircle2, className: "border-brand-strong bg-brand-strong text-white" },
  rejected: { icon: XCircle, className: "border-brand-text/30 bg-brand-text/5 text-brand-text" },
};

export function StatusBadge({ status, className }: { status: ComplaintStatus; className?: string }) {
  const { t } = useLanguage();
  const { icon: Icon, className: tone } = STATUS_STYLE[status];
  return (
    <span
      data-status={status}
      className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold", tone, className)}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {t.myComplaints.statuses[status]}
    </span>
  );
}

export function DemoPill() {
  const { t } = useLanguage();
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-semibold text-brand-strong">
      {t.complaint.statusDemo}
    </span>
  );
}

/** Local representative record for an API recipient (photo and names from the shared data). */
export function localRecipient(r: ComplaintRecipient): Recipient {
  if (r.kind === "general") return GENERAL_RECIPIENT;
  return resolveRecipient(r.office_code ?? r.code) ?? GENERAL_RECIPIENT;
}

export function apiRecipientName(r: ComplaintRecipient, t: Translations, lang: Language): string {
  const local = localRecipient(r);
  if (local.kind !== "general" || r.kind === "general") return recipientName(local, t, lang);
  return (lang === "mr" ? r.name_mr : r.name_en) ?? r.code;
}

export function apiRecipientDesignation(r: ComplaintRecipient, t: Translations, lang: Language): string {
  return recipientDesignation(localRecipient(r), t, lang);
}
