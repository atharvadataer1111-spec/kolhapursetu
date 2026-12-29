import { Link } from "react-router-dom";
import { ArrowRight, Lock, type LucideIcon } from "lucide-react";
import { iconMap } from "~/utils/icon-map";

interface ServiceCardProps {
  id: string;
  title: string;
  icon: string;
  description: string;
  /** Link target; defaults to `/${id}` (kept for existing callers such as the dashboard). */
  href?: string;
  /** Button text; defaults to "View Details". */
  actionLabel?: string;
  /** Optional access note shown on the card, e.g. "Apply online · login required". */
  badge?: string;
  badgeIcon?: LucideIcon;
}

export function ServiceCard({ id, title, icon, description, href, actionLabel = "View Details", badge, badgeIcon: BadgeIcon = Lock }: ServiceCardProps) {
  const IconComponent = iconMap[icon];

  // The whole card is one link; the "button" is a styled span (no link nested inside a link).
  return (
    <Link
      to={href ?? `/${id}`}
      className="card group flex h-full flex-col items-center p-6 text-center bg-white border border-brand-border shadow-sm hover:-translate-y-0.5 hover:bg-brand-light hover:shadow-md transition-all duration-200"
    >
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-light transition-colors duration-200 group-hover:bg-white">
        {IconComponent && <IconComponent size={28} className="text-brand-primary" aria-hidden="true" />}
      </div>
      <h3 className="mb-2 font-semibold text-brand-text">{title}</h3>
      <p className="mb-4 text-sm text-brand-muted line-clamp-2">{description}</p>
      {badge && (
        <span className="mb-4 inline-flex items-center gap-1 rounded-full bg-brand-light px-2.5 py-0.5 text-xs font-medium text-brand-strong group-hover:bg-white">
          <BadgeIcon className="h-3 w-3" aria-hidden="true" />
          {badge}
        </span>
      )}
      <span className="btn-outline mt-auto inline-flex items-center gap-1.5 rounded-md py-2 text-sm group-hover:bg-white">
        {actionLabel}
        <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
