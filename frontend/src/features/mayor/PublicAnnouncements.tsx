import { useApi, type AnnouncementView } from "./api";
import { AnnouncementCard } from "./AnnouncementsPage";
import { useM } from "./shared";

/** Announcements whose public display was explicitly authorised. Nothing is shown when there are none. */
export function PublicAnnouncements() {
  const { s } = useM();
  const { data } = useApi<AnnouncementView[]>("/announcements");
  if (!data || data.length === 0) return null;
  return (
    <section aria-labelledby="public-announcements" data-testid="public-announcements">
      <h2 id="public-announcements" className="text-xl font-bold text-brand-text">{s.announcements.publicTitle}</h2>
      {data.some((a) => a.is_demo) && <p role="note" className="mb-3 mt-1 text-sm font-medium text-brand-strong">{s.announcements.publicNote}</p>}
      <ul className="mt-3 space-y-3">{data.map((a) => <AnnouncementCard key={a.id} a={a} />)}</ul>
    </section>
  );
}
