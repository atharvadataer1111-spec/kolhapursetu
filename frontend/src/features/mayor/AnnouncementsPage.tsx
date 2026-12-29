import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { Archive, CalendarClock, Eye, FileText, Info, Megaphone, Pencil, Send, Siren } from "lucide-react";
import { WARD_NUMBERS } from "~/data/representatives";
import { api } from "~/lib/api";
import { ANNOUNCEMENT_TYPES, AUDIENCES, useApi, type Announcement, type AnnouncementType, type AnnouncementView, type Audience } from "./api";
import { CARD, Empty, ErrorBox, Field, FILE_ACCEPT, filesBody, Loading, PageTitle, Select, Tag, useAction, useFilters, useM } from "./shared";

/** An announcement as its readers see it. Red only for URGENT. */
export function AnnouncementCard({ a, children, tags }: { a: AnnouncementView; children?: ReactNode; tags?: ReactNode }) {
  const { s, t, f, ward, dateTime } = useM();
  const x = s.announcements;
  const urgent = a.priority === "urgent";
  return (
    <li data-testid={`announcement-${a.id}`} data-priority={a.priority} className={clsx("rounded-xl border border-l-4 p-4", urgent ? "border-alert bg-alert-light" : "border-brand-border border-l-brand-primary bg-white")}>
      <p className="flex flex-wrap items-center gap-1.5">
        <span className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide text-white", urgent ? "bg-alert" : "bg-brand-strong")}>
          {urgent ? <Siren className="h-3.5 w-3.5" aria-hidden="true" /> : <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />}{urgent ? x.urgent : x.important}
        </span>
        <Tag>{x.types[a.type]}</Tag><Tag>{x.audiences[a.audience]}</Tag>{a.is_demo && <Tag>{s.demoTag}</Tag>}{tags}
      </p>
      <h3 className="mt-2 text-lg font-bold leading-snug text-brand-text">{a.title}</h3>
      <p className="mt-1 whitespace-pre-line text-brand-text">{a.message}</p>
      {a.attachment && <a href={a.attachment.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"><FileText className="h-4 w-4" aria-hidden="true" />{a.attachment.name}<span className="sr-only">{t.common.opensInNewTab}</span></a>}
      <p className="mt-2 text-xs text-brand-muted">
        {a.wards ? a.wards.map((w) => ward(w)).join(", ") : s.citywide}
        {a.publish_at && <> · {f(x.published, { date: dateTime(a.publish_at) })}</>}
        {a.expires_at && <> · {f(x.until, { date: dateTime(a.expires_at) })}</>}
      </p>
      {children}
    </li>
  );
}

export function AnnouncementsPage() {
  const { s } = useM();
  const { data, error, loading, reload } = useApi<Announcement[]>("/mayor/announcements");
  const { busy, run, note } = useAction();
  const x = s.announcements;
  const act = (id: number, action: string) => run(async () => { await api(`/mayor/announcements/${id}/${action}`, { method: "POST" }); reload(); }, s.saved);
  const small = "inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold text-brand-strong hover:bg-brand-light disabled:opacity-60";
  return (
    <div data-testid="announcements-page">
      <PageTitle back={{ to: "/mayor", label: s.tabs.home }} title={x.title} intro={x.intro}>
        <div className="flex flex-wrap gap-2">
          <Link to="/mayor/announcements/new?priority=important" className="btn-primary inline-flex min-h-11 items-center gap-2"><Megaphone className="h-4 w-4" aria-hidden="true" />{x.newImportant}</Link>
          <Link to="/mayor/announcements/new?priority=urgent" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-alert px-4 font-medium text-white hover:bg-alert/90"><Siren className="h-4 w-4" aria-hidden="true" />{x.newUrgent}</Link>
        </div>
      </PageTitle>
      <p role="note" className="mb-4 flex items-start gap-2 text-sm text-brand-muted"><Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />{x.channel}</p>
      {note}
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {data?.length === 0 && <Empty>{x.empty}</Empty>}
      <ul className="space-y-3">
        {data?.map((a) => {
          const open = a.state === "draft" || a.state === "scheduled" || a.state === "active";
          return (
            <AnnouncementCard key={a.id} a={a} tags={<><Tag strong><span data-state={a.state}>{x.states[a.state]}</span></Tag><Tag>{a.citizen_display ? x.citizenOn : x.citizenOff}</Tag></>}>
              <div className="mt-2 flex flex-wrap gap-1 border-t border-brand-border pt-2">
                {a.state === "draft" && <button type="button" disabled={busy} data-testid="announcement-publish" onClick={() => void act(a.id, "publish")} className={small}><Send className="h-4 w-4" aria-hidden="true" />{x.publish}</button>}
                {open && <Link to={`/mayor/announcements/${a.id}/edit`} data-testid="announcement-edit" className={small}><Pencil className="h-4 w-4" aria-hidden="true" />{s.edit}</Link>}
                {(a.state === "active" || a.state === "scheduled") && <button type="button" disabled={busy} data-testid="announcement-expire" onClick={() => void act(a.id, "expire")} className={small}><CalendarClock className="h-4 w-4" aria-hidden="true" />{x.expire}</button>}
                {a.state !== "archived" && <button type="button" disabled={busy} data-testid="announcement-archive" onClick={() => void act(a.id, "archive")} className={small}><Archive className="h-4 w-4" aria-hidden="true" />{x.archive}</button>}
              </div>
            </AnnouncementCard>
          );
        })}
      </ul>
    </div>
  );
}

// The form works in Kolhapur's time zone whatever the device is set to; the API receives an exact instant.
const toIso = (local: string) => (local ? `${local}:00+05:30` : null);
const toLocal = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }).slice(0, 16).replace(" ", "T") : "");

export function AnnouncementFormPage() {
  const { id } = useParams();
  const { s } = useM();
  const { get } = useFilters();
  const { data, error, loading, reload } = useApi<Announcement[]>(id ? "/mayor/announcements" : null);
  if (loading) return <Loading />;
  if (error !== null) return <ErrorBox error={error} onRetry={reload} />;
  const existing = id ? data?.find((a) => String(a.id) === id) : undefined;
  if (id && !existing) return <><PageTitle back={{ to: "/mayor/announcements", label: s.announcements.title }} title={s.announcements.title} /><Empty>{s.announcements.empty}</Empty></>;
  return <AnnouncementForm key={id ?? "new"} existing={existing} initial={get("priority") === "urgent" ? "urgent" : "important"} />;
}

function AnnouncementForm({ existing: a, initial }: { existing?: Announcement; initial: "important" | "urgent" }) {
  const { s, n, dateTime } = useM();
  const x = s.announcements;
  const navigate = useNavigate();
  const [v, setV] = useState({
    title: a?.title ?? "", message: a?.message ?? "", type: a?.type ?? ("general" as AnnouncementType), priority: a?.priority ?? initial, audience: a?.audience ?? ("everyone" as Audience),
    selected: Boolean(a?.wards), wards: a?.wards ?? ([] as number[]), publish: toLocal(a?.publish_at ?? null), expires: toLocal(a?.expires_at ?? null), citizens: a?.citizen_display ?? false,
  });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(a?.id ?? null);
  const [attached, setAttached] = useState(Boolean(a?.attachment));
  const { busy, run, note, setMsg } = useAction();
  const set = (c: Partial<typeof v>) => setV((prev) => ({ ...prev, ...c }));
  const live = a?.state === "active";
  const canCitizens = v.audience === "everyone" || v.audience === "citizens";
  const isDraft = !a || a.state === "draft";

  const save = (publish: boolean) => {
    if (v.selected && v.wards.length === 0) return setMsg({ ok: false, text: x.chooseWards });
    void run(async () => {
      const json = {
        title: v.title, message: v.message, type: v.type, priority: v.priority, audience: v.audience, wards: v.selected ? v.wards : null, citizen_display: canCitizens && v.citizens,
        expires_at: toIso(v.expires), ...(live ? {} : { publish_at: toIso(v.publish) }),
      };
      const saved = savedId === null ? await api<Announcement>("/mayor/announcements", { method: "POST", json }) : await api<Announcement>(`/mayor/announcements/${savedId}`, { method: "PATCH", json });
      setSavedId(saved.id); // a later failure must not create a second announcement
      if (file && !attached) {
        await api(`/mayor/announcements/${saved.id}/attachment`, { method: "POST", body: filesBody([file]) });
        setAttached(true);
      }
      if (publish) await api(`/mayor/announcements/${saved.id}/publish`, { method: "POST" });
      navigate("/mayor/announcements");
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isDraft) setPreview(true);
    else save(false);
  };
  const shown: AnnouncementView = { id: 0, title: v.title, message: v.message, type: v.type, priority: v.priority, audience: v.audience, wards: v.selected ? v.wards : null, publish_at: toIso(v.publish), expires_at: toIso(v.expires), is_demo: a?.is_demo ?? false, attachment: null };

  return (
    <form onSubmit={submit} data-testid="announcement-form" className="mx-auto max-w-3xl">
      <PageTitle back={{ to: "/mayor/announcements", label: x.title }} title={a ? `${s.edit}: ${a.title}` : v.priority === "urgent" ? x.newUrgent : x.newImportant} intro={x.channel} />
      {preview ? (
        <div className={CARD} data-testid="announcement-preview">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><Eye className="h-5 w-5 text-brand-primary" aria-hidden="true" />{x.preview}</h2>
          <ul><AnnouncementCard a={shown} /></ul>
          <p className="mt-3 text-sm font-semibold text-brand-text">{canCitizens && v.citizens ? x.citizenOn : x.citizenOff}</p>
          {file && <p className="mt-1 text-sm text-brand-muted">{x.fields.attachment}: {file.name}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy} data-testid="publish-now" onClick={() => save(true)} className={clsx("inline-flex min-h-12 items-center gap-2 rounded-md px-5 font-semibold text-white disabled:opacity-60", v.priority === "urgent" ? "bg-alert hover:bg-alert/90" : "bg-brand-strong hover:bg-brand-strong-hover")}><Send className="h-4 w-4" aria-hidden="true" />{x.publish}</button>
            <button type="button" disabled={busy} data-testid="save-draft" onClick={() => save(false)} className="btn-outline min-h-12 disabled:opacity-60">{x.saveDraft}</button>
            <button type="button" onClick={() => setPreview(false)} className="min-h-12 px-3 font-semibold text-brand-strong hover:underline">{s.edit}</button>
          </div>
          {note}
        </div>
      ) : (
        <div className={clsx(CARD, "space-y-4")}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select testid="ann-priority" label={x.fields.priority} value={v.priority} onChange={(p) => set({ priority: p as "important" | "urgent" })} options={[["important", x.important], ["urgent", x.urgent]]} />
            <Select testid="ann-type" label={x.fields.type} value={v.type} onChange={(p) => set({ type: p as AnnouncementType })} options={ANNOUNCEMENT_TYPES.map((k) => [k, x.types[k]])} />
            <Select testid="ann-audience" label={x.fields.audience} value={v.audience} onChange={(p) => set({ audience: p as Audience })} options={AUDIENCES.map((k) => [k, x.audiences[k]])} />
          </div>
          <Field label={x.fields.title}>{(i) => <input id={i} data-testid="ann-title" required minLength={5} maxLength={150} value={v.title} onChange={(e) => set({ title: e.target.value })} className="form-input" />}</Field>
          <Field label={x.fields.message}>{(i) => <textarea id={i} data-testid="ann-message" required minLength={10} maxLength={5000} rows={6} value={v.message} onChange={(e) => set({ message: e.target.value })} className="form-input" />}</Field>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">{x.fields.scope}</legend>
            <div className="flex flex-wrap gap-4">
              {([[false, s.citywide], [true, x.selected]] as const).map(([value, label]) => <label key={label} className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="radio" name="scope" checked={v.selected === value} onChange={() => set({ selected: value })} className="h-5 w-5 accent-brand-strong" />{label}</label>)}
            </div>
            {v.selected && (
              <div role="group" aria-label={x.fields.wards} className="mt-1 flex flex-wrap gap-2" data-testid="ann-wards">
                {WARD_NUMBERS.map((w) => {
                  const on = v.wards.includes(w);
                  return <button key={w} type="button" aria-pressed={on} aria-label={`${s.complaints.ward} ${n(w)}`} onClick={() => set({ wards: on ? v.wards.filter((y) => y !== w) : [...v.wards, w].sort((p, q) => p - q) })} className={clsx("h-11 w-11 rounded-full border font-semibold", on ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white hover:border-brand-primary")}>{n(w)}</button>;
                })}
              </div>
            )}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            {live ? <div><p className="text-sm font-semibold">{x.fields.publishAt}</p><p className="py-2.5 text-sm">{a.publish_at && dateTime(a.publish_at)}</p></div> : <Field label={x.fields.publishAt} hint={x.fields.publishHint}>{(i) => <input id={i} type="datetime-local" data-testid="ann-publish" value={v.publish} onChange={(e) => set({ publish: e.target.value })} className="form-input py-2.5!" />}</Field>}
            <Field label={x.fields.expiresAt} hint={x.fields.expiresHint}>{(i) => <input id={i} type="datetime-local" data-testid="ann-expires" value={v.expires} onChange={(e) => set({ expires: e.target.value })} className="form-input py-2.5!" />}</Field>
          </div>
          {!attached && <Field label={x.fields.attachment}>{(i) => <input id={i} type="file" accept={FILE_ACCEPT} data-testid="ann-file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-brand-light file:px-4 file:font-semibold file:text-brand-strong" />}</Field>}
          {canCitizens && <label className="flex min-h-11 items-start gap-2 rounded-lg bg-brand-light p-3 text-sm font-semibold"><input type="checkbox" data-testid="ann-citizens" checked={v.citizens} onChange={(e) => set({ citizens: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-strong" />{x.citizenDisplay}</label>}
          <button type="submit" disabled={busy} data-testid="ann-submit" className="btn-primary inline-flex min-h-12 items-center gap-2 disabled:opacity-60">{isDraft ? <><Eye className="h-4 w-4" aria-hidden="true" />{x.preview}</> : s.save}</button>
          {note}
        </div>
      )}
    </form>
  );
}
