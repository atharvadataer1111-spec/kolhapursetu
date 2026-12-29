import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Eye, ImagePlus, Loader2, MapPin, Pencil, X } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { localizeDigits } from "~/i18n/digits";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { api, ApiError, MAX_PHOTO_BYTES, MAX_PHOTOS, PHOTO_TYPES } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { IDEA_CATEGORIES, IDEA_LIMITS, type IdeaCategory, type IdeaDetail } from "./api";
import { IdeaStatusBadge, PrototypeNote } from "./shared";

type Field = "title" | "description" | "benefit" | "category" | "ward" | "location" | "photos";
type Errors = Partial<Record<Field | "form", string>>;
type Photo = { file: File; url: string };
export type IdeaSavedState = { ideaSaved: "created" | "edited" };

/** New idea (/ideas/new) or the author's edit (/ideas/:reference/edit), with a preview step. */
export function IdeaFormPage() {
  const { reference } = useParams();
  return <IdeaForm key={reference ?? "new"} reference={reference ?? null} />;
}

function IdeaForm({ reference }: { reference: string | null }) {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const editing = reference !== null;
  const ids = { title: useId(), description: useId(), benefit: useId(), category: useId(), ward: useId(), location: useId(), photos: useId(), form: useId() };

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [benefit, setBenefit] = useState("");
  const [category, setCategory] = useState<IdeaCategory | "">("");
  const [ward, setWard] = useState<number | null>(null);
  const [location, setLocation] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "locked" | "missing">(editing ? "loading" : "ready");
  const fileRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  const n = (v: number) => localizeDigits(String(v), lang);

  useEffect(() => {
    if (!editing) return;
    api<IdeaDetail>(`/ideas/${reference}`)
      .then((d) => {
        if (!d.can_edit) return setLoadState("locked");
        setTitle(d.title);
        setDescription(d.description);
        setBenefit(d.expected_benefit);
        setCategory(d.category);
        setWard(d.ward);
        setLocation(d.location ?? "");
        setLoadState("ready");
      })
      .catch(() => setLoadState("missing"));
  }, [editing, reference]);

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
  }

  function validate(): Errors {
    const e: Errors = {};
    const len = (s: string) => s.trim().replace(/\s+/g, " ").length;
    if (len(title) < IDEA_LIMITS.title[0]) e.title = t.ideas.form.titleError;
    if (description.trim().length < IDEA_LIMITS.description[0]) e.description = t.ideas.form.descriptionError;
    if (benefit.trim().length < IDEA_LIMITS.benefit[0]) e.benefit = t.ideas.form.benefitError;
    if (!category) e.category = t.ideas.form.categoryError;
    if (location.trim() && len(location) < IDEA_LIMITS.location[0]) e.location = t.ideas.form.locationError;
    return e;
  }

  function focusFirst(e: Errors) {
    const order: (Field | "form")[] = ["title", "description", "benefit", "category", "ward", "location", "photos", "form"];
    const first = order.find((k) => e[k]);
    if (first) document.getElementById(first === "photos" ? `${ids.photos}-add` : ids[first])?.focus();
  }

  function toPreview(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return focusFirst(e);
    setStep("preview");
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      let saved: IdeaDetail;
      if (editing) {
        saved = await api<IdeaDetail>(`/ideas/${reference}`, {
          method: "PATCH",
          json: { title: title.trim(), description: description.trim(), expected_benefit: benefit.trim(), category, ward, location: location.trim() || null },
        });
      } else {
        const body = new FormData();
        body.set("title", title.trim());
        body.set("description", description.trim());
        body.set("expected_benefit", benefit.trim());
        body.set("category", category);
        body.set("ward", ward === null ? "" : String(ward));
        body.set("location", location.trim());
        photos.forEach((p) => body.append("photos", p.file, p.file.name));
        saved = await api<IdeaDetail>("/ideas", { method: "POST", body });
      }
      const state: IdeaSavedState = { ideaSaved: editing ? "edited" : "created" };
      navigate(`/ideas/${saved.reference}`, { state, replace: editing });
    } catch (err) {
      const msg = errorMessage(err, t, lang);
      const code = err instanceof ApiError ? err.code : "";
      const next: Errors = code.startsWith("attachment") || code === "too_many_attachments" ? { photos: msg } : code === "ward_unknown" ? { ward: msg } : { form: msg };
      setErrors(next);
      setBusy(false);
      setStep("edit");
      window.setTimeout(() => focusFirst(next), 0);
    }
  }

  const fieldError = (key: Field | "form") =>
    errors[key] ? (
      <p id={`${ids[key]}-error`} role="alert" className="mt-1.5 text-sm font-medium text-brand-strong">
        {errors[key]}
      </p>
    ) : null;
  const describedBy = (key: Field, hint?: string) => [hint, errors[key] ? `${ids[key]}-error` : undefined].filter(Boolean).join(" ") || undefined;
  const backLink = (
    <Link to={editing ? `/ideas/${reference}` : "/ideas"} className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {editing ? t.ideas.form.cancel : t.ideas.detail.back}
    </Link>
  );

  if (loadState === "loading") {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-brand-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand-primary" aria-hidden="true" />
        {t.common.loading}
      </p>
    );
  }
  if (loadState !== "ready") {
    return (
      <div className="mx-auto max-w-3xl">
        {backLink}
        <p role="alert" className="rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong">
          {loadState === "locked" ? t.apiErrors.idea_locked : t.ideas.detail.notFound}
        </p>
      </div>
    );
  }

  if (step === "preview") {
    return (
      <div className="mx-auto max-w-3xl" data-testid="idea-preview">
        <PageHeader title={t.ideas.form.previewTitle} intro={t.ideas.form.previewIntro} />
        <article className="overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm">
          {photos.length > 0 && (
            <div className="grid grid-cols-3 gap-1 bg-brand-light">
              {photos.map((p) => (
                <img key={p.url} src={p.url} alt="" className="aspect-square w-full object-cover" />
              ))}
            </div>
          )}
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <IdeaStatusBadge status="submitted" />
              <span className="text-sm font-semibold text-brand-text">{category && t.ideas.categories[category]}</span>
            </div>
            <h2 className="text-2xl font-bold text-brand-text" data-testid="preview-title">
              {title.trim().replace(/\s+/g, " ")}
            </h2>
            <p className="flex items-center gap-1.5 text-sm text-brand-muted">
              <MapPin className="h-4 w-4 text-brand-primary" aria-hidden="true" />
              {ward === null ? t.ideas.citywide : wardLabel(t, lang, ward)}
              {location.trim() && <> · {location.trim()}</>}
            </p>
            <section>
              <h3 className="font-semibold text-brand-text">{t.ideas.detail.description}</h3>
              <p className="mt-1 whitespace-pre-line text-brand-text">{description.trim()}</p>
            </section>
            <section>
              <h3 className="font-semibold text-brand-text">{t.ideas.detail.benefit}</h3>
              <p className="mt-1 whitespace-pre-line text-brand-text">{benefit.trim()}</p>
            </section>
          </div>
        </article>
        <div className="mt-4">
          <PrototypeNote />
        </div>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
          <button type="button" onClick={() => setStep("edit")} className="btn-outline inline-flex min-h-12 items-center justify-center gap-2" data-testid="preview-back">
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {t.ideas.form.back}
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            data-testid="submit-idea"
            className="btn-primary inline-flex min-h-12 items-center justify-center gap-2 px-8 disabled:opacity-70"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? (editing ? t.ideas.form.saving : t.ideas.form.submitting) : editing ? t.ideas.form.save : t.ideas.form.submit}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      {backLink}
      <PageHeader title={editing ? t.ideas.form.editTitle : t.ideas.form.newTitle} intro={t.ideas.form.intro} />
      <div className="mb-6">
        <PrototypeNote />
      </div>
      <form noValidate onSubmit={toPreview} data-testid="idea-form" className="space-y-6 rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-8">
        <div>
          <label htmlFor={ids.title} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.ideas.form.titleLabel}
          </label>
          <input
            id={ids.title}
            name="title"
            className="form-input"
            value={title}
            maxLength={IDEA_LIMITS.title[1]}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={!!errors.title}
            aria-describedby={describedBy("title", `${ids.title}-hint`)}
          />
          <p id={`${ids.title}-hint`} className="mt-1.5 text-sm text-brand-muted">
            {t.ideas.form.titleHint}
          </p>
          {fieldError("title")}
        </div>

        <div>
          <label htmlFor={ids.description} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.ideas.form.descriptionLabel}
          </label>
          <textarea
            id={ids.description}
            name="description"
            className="form-input min-h-36"
            value={description}
            maxLength={IDEA_LIMITS.description[1]}
            onChange={(e) => setDescription(e.target.value)}
            aria-invalid={!!errors.description}
            aria-describedby={describedBy("description", `${ids.description}-hint`)}
          />
          <p id={`${ids.description}-hint`} className="mt-1.5 text-sm text-brand-muted">
            {t.ideas.form.descriptionHint}
          </p>
          {fieldError("description")}
        </div>

        <div>
          <label htmlFor={ids.benefit} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.ideas.form.benefitLabel}
          </label>
          <textarea
            id={ids.benefit}
            name="expected_benefit"
            className="form-input min-h-24"
            value={benefit}
            maxLength={IDEA_LIMITS.benefit[1]}
            onChange={(e) => setBenefit(e.target.value)}
            aria-invalid={!!errors.benefit}
            aria-describedby={describedBy("benefit", `${ids.benefit}-hint`)}
          />
          <p id={`${ids.benefit}-hint`} className="mt-1.5 text-sm text-brand-muted">
            {t.ideas.form.benefitHint}
          </p>
          {fieldError("benefit")}
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.category} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.ideas.form.categoryLabel}
            </label>
            <select
              id={ids.category}
              name="category"
              className="form-input"
              value={category}
              onChange={(e) => setCategory(e.target.value as IdeaCategory | "")}
              aria-invalid={!!errors.category}
              aria-describedby={describedBy("category")}
            >
              <option value="">—</option>
              {IDEA_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.ideas.categories[c]}
                </option>
              ))}
            </select>
            {fieldError("category")}
          </div>
          <div>
            <label htmlFor={ids.ward} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.ideas.form.wardLabel}
            </label>
            <select
              id={ids.ward}
              name="ward"
              className="form-input"
              value={ward ?? ""}
              onChange={(e) => setWard(e.target.value ? Number(e.target.value) : null)}
              aria-describedby={describedBy("ward")}
            >
              <option value="">{t.ideas.form.wardCitywide}</option>
              {WARD_NUMBERS.map((w) => (
                <option key={w} value={w}>
                  {wardLabel(t, lang, w)}
                </option>
              ))}
            </select>
            {fieldError("ward")}
          </div>
        </div>

        <div>
          <label htmlFor={ids.location} className="mb-1.5 block text-sm font-semibold text-brand-text">
            {t.ideas.form.locationLabel}
          </label>
          <input
            id={ids.location}
            name="location"
            className="form-input"
            value={location}
            maxLength={IDEA_LIMITS.location[1]}
            onChange={(e) => setLocation(e.target.value)}
            aria-invalid={!!errors.location}
            aria-describedby={describedBy("location")}
          />
          {fieldError("location")}
        </div>

        {editing ? (
          <p className="text-sm text-brand-muted">{t.ideas.form.photosEditNote}</p>
        ) : (
          <div>
            <p id={ids.photos} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.ideas.form.photosLabel}
            </p>
            <p id={`${ids.photos}-hint`} className="mb-3 text-sm text-brand-muted">
              {t.ideas.form.photosHint}
            </p>
            {photos.length > 0 && (
              <ul data-testid="idea-photo-previews" className="mb-3 grid grid-cols-3 gap-3 sm:max-w-md">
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
                  </li>
                ))}
              </ul>
            )}
            <input ref={fileRef} data-testid="idea-photo-input" type="file" accept={PHOTO_TYPES.join(",")} multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={addPhotos} />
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
        )}

        {fieldError("form")}
        <button type="submit" data-testid="preview-idea" className="btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 sm:w-auto sm:px-8">
          <Eye className="h-4 w-4" aria-hidden="true" />
          {t.ideas.form.preview}
        </button>
      </form>
    </div>
  );
}
