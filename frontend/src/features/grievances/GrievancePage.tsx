import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ImagePlus, Info, ListChecks, Loader2, UserRound, X } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { WARD_NUMBERS } from "~/data/representatives";
import {
  GENERAL_RECIPIENT,
  LEADERSHIP,
  WARD_MEMBERS,
  fill,
  recipientDesignation,
  recipientName,
  resolveRecipient,
  wardLabel,
} from "~/features/representatives/recipients";
import type { ComplaintCreatedState } from "~/features/complaints/ComplaintDetailPage";
import { api, ApiError, COMPLAINT_CATEGORIES, MAX_PHOTO_BYTES, MAX_PHOTOS, PHOTO_TYPES, type ComplaintCategory, type ComplaintDetail } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";

/**
 * Complaint form (Phase 1). Submits to the Kolhapur Setu API, which stores the complaint as
 * DEMONSTRATION data: it is never delivered to KMC or to the selected representative.
 * The recipient comes from ?to=<id> (set by the "File a Complaint" buttons) and is resolved
 * against the shared representatives data; the citizen can change it before submitting.
 * Citizen, date/time and status are set by the server, never by this form.
 */

type Field = "recipient" | "category" | "ward" | "subject" | "description" | "location" | "photos";
type Errors = Partial<Record<Field | "form", string>>;

export function GrievancePage() {
  const [params] = useSearchParams();
  const to = params.get("to") ?? "";
  // Remount when ?to= changes (e.g. another profile's button is used), so the new recipient is preselected.
  return <GrievanceForm key={to} initialId={to} />;
}

type Photo = { file: File; url: string };

function GrievanceForm({ initialId }: { initialId: string }) {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const initial = resolveRecipient(initialId) ?? GENERAL_RECIPIENT;

  const [recipientId, setRecipientId] = useState<string>(initial.id);
  const [ward, setWard] = useState<number | null>(initial.kind === "general" ? null : (initial.ward ?? null));
  const [category, setCategory] = useState<ComplaintCategory | "">("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const recipient = useMemo(() => resolveRecipient(recipientId) ?? GENERAL_RECIPIENT, [recipientId]);
  const ids = {
    recipient: useId(),
    category: useId(),
    ward: useId(),
    subject: useId(),
    description: useId(),
    location: useId(),
    photos: useId(),
    form: useId(),
  };
  const n = (v: number) => localizeDigits(String(v), lang);

  // Free preview URLs when photos are removed or the page is left.
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  /** A corporator represents one prabhag; offices (Mayor etc.) are city-wide. */
  const corporatorWard = recipient.kind === "ward" ? recipient.ward : null;

  function changeRecipient(id: string) {
    setRecipientId(id);
    const next = resolveRecipient(id);
    if (next?.kind === "ward") setWard(next.ward);
    setErrors((e) => ({ ...e, recipient: undefined }));
  }

  function addPhotos(e: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(e.target.files ?? []);
    e.target.value = "";
    let error: string | undefined;
    const ok: Photo[] = [];
    for (const f of chosen) {
      if (!PHOTO_TYPES.includes(f.type)) error = fill(t.complaint.photoTypeError, { name: f.name });
      else if (f.size > MAX_PHOTO_BYTES) error = fill(t.complaint.photoSizeError, { name: f.name });
      else ok.push({ file: f, url: URL.createObjectURL(f) });
    }
    const room = MAX_PHOTOS - photos.length;
    if (ok.length > room) {
      ok.slice(room).forEach((p) => URL.revokeObjectURL(p.url));
      error = t.complaint.photoCountError;
    }
    setPhotos((prev) => [...prev, ...ok.slice(0, Math.max(0, room))]);
    setErrors((prev) => ({ ...prev, photos: error }));
  }

  function removePhoto(i: number) {
    setPhotos((prev) => {
      URL.revokeObjectURL(prev[i].url);
      return prev.filter((_, j) => j !== i);
    });
    setErrors((prev) => ({ ...prev, photos: undefined }));
  }

  function validate(): Errors {
    const e: Errors = {};
    if (!category) e.category = t.complaint.categoryError;
    if (ward === null) e.ward = t.complaint.wardError;
    else if (corporatorWard !== null && corporatorWard !== ward) e.recipient = fill(t.apiErrors.recipient_ward_mismatch, { n: n(corporatorWard) });
    if (subject.trim().length < 5) e.subject = t.complaint.subjectError;
    if (description.trim().length < 20) e.description = t.complaint.descriptionError;
    if (location.trim().length < 3) e.location = t.complaint.locationError;
    return e;
  }

  function focusFirst(e: Errors) {
    const order: (Field | "form")[] = ["recipient", "category", "ward", "subject", "description", "location", "photos", "form"];
    const first = order.find((k) => e[k]);
    if (first) document.getElementById(first === "photos" ? `${ids.photos}-add` : ids[first])?.focus();
  }

  async function onSubmit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return focusFirst(e);

    const body = new FormData();
    body.set("title", subject.trim());
    body.set("description", description.trim());
    body.set("category", category);
    body.set("ward", String(ward));
    body.set("location", location.trim());
    body.set("recipient", recipientId);
    photos.forEach((p) => body.append("photos", p.file, p.file.name));

    setBusy(true);
    try {
      const created = await api<ComplaintDetail>("/complaints", { method: "POST", body });
      const state: ComplaintCreatedState = { created: true };
      navigate(`/complaints/${created.reference}`, { state });
    } catch (err) {
      const msg = errorMessage(err, t, lang);
      const code = err instanceof ApiError ? err.code : "";
      const next: Errors = code.startsWith("attachment") || code === "too_many_attachments" ? { photos: msg } : code.startsWith("recipient") ? { recipient: msg } : code === "ward_unknown" ? { ward: msg } : { form: msg };
      setErrors(next);
      setBusy(false);
      focusFirst(next);
    }
  }

  const fieldError = (key: Field | "form") =>
    errors[key] ? (
      <p id={`${ids[key]}-error`} role="alert" className="mt-1.5 text-sm font-medium text-brand-strong">
        {errors[key]}
      </p>
    ) : null;
  const describedBy = (key: Field, hint?: string) => [hint, errors[key] ? `${ids[key]}-error` : undefined].filter(Boolean).join(" ") || undefined;

  const designation = recipientDesignation(recipient, t, lang);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t.complaint.title} intro={t.complaint.intro} />

      {/* Plain statement that nothing is delivered (in addition to the demo banner above). */}
      <div role="note" data-testid="not-delivered" className="mb-6 flex items-start gap-3 rounded-xl border border-brand-border bg-white p-4">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-strong" aria-hidden="true" />
        <p className="text-sm font-medium text-brand-text">{t.complaint.notDelivered}</p>
      </div>

      <div className="mb-4 flex justify-end">
        <Link to="/complaints" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline">
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          {t.complaint.viewMine}
        </Link>
      </div>

      <form noValidate onSubmit={onSubmit} aria-busy={busy} className="space-y-6 rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-8">
        {/* Recipient summary + selector */}
        <fieldset className="space-y-3">
          <legend className="mb-2 text-sm font-semibold text-brand-text">{t.complaint.selectedRecipient}</legend>
          <div data-testid="recipient-summary" className="flex items-center gap-4 rounded-xl border border-brand-border bg-brand-background p-4">
            {recipient.kind === "general" ? (
              <div className="flex h-16 w-14 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand-primary">
                <UserRound className="h-7 w-7" aria-hidden="true" />
              </div>
            ) : (
              <img src={recipient.photo} alt="" className="h-16 w-14 shrink-0 rounded-lg object-cover object-top" />
            )}
            <div className="min-w-0">
              <p data-testid="recipient-name" className="font-bold text-brand-text">
                {recipientName(recipient, t, lang)}
              </p>
              {designation && (
                <p data-testid="recipient-designation" className="text-sm text-brand-strong">
                  {designation}
                </p>
              )}
              {recipient.kind === "leader" && recipient.ward !== undefined && (
                <p className="text-sm text-brand-muted">{fill(t.representatives.representsWard, { n: n(recipient.ward) })}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor={ids.recipient} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.complaint.recipientLabel}
            </label>
            <select
              id={ids.recipient}
              data-testid="recipient-select"
              className="form-input"
              value={recipientId}
              onChange={(e) => changeRecipient(e.target.value)}
              aria-invalid={!!errors.recipient}
              aria-describedby={describedBy("recipient", `${ids.recipient}-hint`)}
            >
              <option value="general">{t.complaint.recipientGeneral}</option>
              <optgroup label={t.complaint.groupLeadership}>
                {LEADERSHIP.map((l) => (
                  <option key={l.id} value={l.id}>
                    {(lang === "mr" ? l.nameMr : l.nameEn) + " — " + t.representatives.roleShort[l.role]}
                  </option>
                ))}
              </optgroup>
              {WARD_NUMBERS.map((w) => (
                <optgroup key={w} label={wardLabel(t, lang, w)}>
                  {WARD_MEMBERS.filter((m) => m.ward === w).map((m) => (
                    <option key={m.id} value={m.id}>
                      {(lang === "mr" ? m.nameMr : m.nameEn) + " — " + fill(t.representatives.seat, { seat: lang === "mr" ? m.seatMr : m.seat })}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p id={`${ids.recipient}-hint`} className="mt-1.5 text-sm text-brand-muted">
              {t.complaint.recipientHint}
            </p>
            {fieldError("recipient")}
          </div>
        </fieldset>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.category} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.complaint.categoryLabel}
            </label>
            <select
              id={ids.category}
              data-testid="category"
              className="form-input"
              value={category}
              onChange={(e) => setCategory(e.target.value as ComplaintCategory | "")}
              aria-invalid={!!errors.category}
              aria-describedby={describedBy("category")}
            >
              <option value="">—</option>
              {COMPLAINT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.complaint.categories[c]}
                </option>
              ))}
            </select>
            {fieldError("category")}
          </div>
          <div>
            <label htmlFor={ids.ward} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.complaint.wardLabel}
            </label>
            <select
              id={ids.ward}
              data-testid="complaint-ward"
              className="form-input"
              value={ward ?? ""}
              onChange={(e) => {
                setWard(e.target.value ? Number(e.target.value) : null);
                setErrors((x) => ({ ...x, ward: undefined, recipient: undefined }));
              }}
              aria-invalid={!!errors.ward}
              aria-describedby={describedBy("ward", corporatorWard !== null ? `${ids.ward}-hint` : undefined)}
            >
              <option value="">{t.complaint.wardPlaceholder}</option>
              {WARD_NUMBERS.map((w) => (
                <option key={w} value={w}>
                  {wardLabel(t, lang, w)}
                </option>
              ))}
            </select>
            {corporatorWard !== null && corporatorWard === ward && (
              <p id={`${ids.ward}-hint`} className="mt-1.5 text-sm text-brand-muted">
                {t.complaint.wardFromRecipient}
              </p>
            )}
            {fieldError("ward")}
          </div>
        </div>

        <div>
          <label htmlFor={ids.subject} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.complaint.subjectLabel}
          </label>
          <input
            id={ids.subject}
            data-testid="subject"
            className="form-input"
            value={subject}
            maxLength={150}
            onChange={(e) => setSubject(e.target.value)}
            aria-invalid={!!errors.subject}
            aria-describedby={describedBy("subject")}
          />
          {fieldError("subject")}
        </div>

        <div>
          <label htmlFor={ids.description} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.complaint.descriptionLabel}
          </label>
          <textarea
            id={ids.description}
            data-testid="description"
            className="form-input min-h-32"
            value={description}
            maxLength={4000}
            onChange={(e) => setDescription(e.target.value)}
            aria-invalid={!!errors.description}
            aria-describedby={describedBy("description", `${ids.description}-hint`)}
          />
          <p id={`${ids.description}-hint`} className="mt-1.5 text-sm text-brand-muted">
            {t.complaint.descriptionHint}
          </p>
          {fieldError("description")}
        </div>

        <div>
          <label htmlFor={ids.location} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.complaint.locationLabel}
          </label>
          <input
            id={ids.location}
            data-testid="location"
            className="form-input"
            value={location}
            maxLength={200}
            onChange={(e) => setLocation(e.target.value)}
            aria-invalid={!!errors.location}
            aria-describedby={describedBy("location")}
          />
          {fieldError("location")}
        </div>

        {/* Photos (optional) */}
        <div>
          <p id={ids.photos} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.complaint.photosLabel}
          </p>
          <p id={`${ids.photos}-hint`} className="mb-3 text-sm text-brand-muted">
            {t.complaint.photosHint}
          </p>
          {photos.length > 0 && (
            <ul data-testid="photo-previews" className="mb-3 grid grid-cols-3 gap-3 sm:max-w-md">
              {photos.map((p, i) => (
                <li key={p.url} className="relative">
                  <img src={p.url} alt="" className="aspect-square w-full rounded-lg border border-brand-border object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(i)}
                    className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full border border-brand-border bg-white text-brand-text shadow hover:text-brand-strong"
                    aria-label={fill(t.complaint.removePhoto, { name: p.file.name })}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <p className="mt-1 truncate text-xs text-brand-muted">{p.file.name}</p>
                </li>
              ))}
            </ul>
          )}
          <input
            ref={fileRef}
            id={`${ids.photos}-input`}
            data-testid="photo-input"
            type="file"
            accept={PHOTO_TYPES.join(",")}
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={addPhotos}
          />
          <button
            type="button"
            id={`${ids.photos}-add`}
            onClick={() => fileRef.current?.click()}
            disabled={photos.length >= MAX_PHOTOS}
            aria-describedby={describedBy("photos", `${ids.photos}-hint`)}
            className="btn-outline inline-flex items-center gap-2 disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {t.complaint.addPhotos}
            <span className="text-brand-muted">
              ({n(photos.length)}/{n(MAX_PHOTOS)})
            </span>
          </button>
          {fieldError("photos")}
        </div>

        <div className="space-y-1 text-sm">
          <p className="font-medium text-brand-text">{t.complaint.notDelivered}</p>
          <p className="text-brand-muted">{t.complaint.dateNote}</p>
        </div>
        {fieldError("form")}
        <button
          type="submit"
          data-testid="submit-complaint"
          disabled={busy}
          className="btn-primary inline-flex w-full items-center justify-center gap-2 py-3 disabled:opacity-70 sm:w-auto sm:px-8"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {busy ? t.complaint.submitting : t.complaint.submit}
        </button>
      </form>
    </div>
  );
}
