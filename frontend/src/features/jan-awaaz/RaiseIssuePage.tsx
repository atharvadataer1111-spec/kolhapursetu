import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, ImagePlus, Loader2, MapPin, Pencil, Users, X } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { useAuth } from "~/features/auth/AuthProvider";
import { api, ApiError, MAX_PHOTO_BYTES, MAX_PHOTOS, PHOTO_TYPES } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { JA_CATEGORIES, JA_LIMITS, type IssueDetail, type JaCategory } from "./api";
import { IndependenceNote, num, StageBadge } from "./shared";
import { useJa } from "./strings";

type Field = "title" | "description" | "category" | "ward" | "location" | "details" | "impact" | "requested" | "supporting" | "photos";
type Errors = Partial<Record<Field | "form", string>>;
type Photo = { file: File; url: string };
export type IssueCreatedState = { issueCreated: true };

const len = (v: string) => v.trim().replace(/\s+/g, " ").length;

/** Raise a community issue (/jan-awaaz/new): form, live threshold preview, preview step, submit. */
export function RaiseIssuePage() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const ids = {
    title: useId(), description: useId(), category: useId(), ward: useId(), location: useId(), details: useId(),
    impact: useId(), requested: useId(), supporting: useId(), photos: useId(), form: useId(), scope: useId(),
  };

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<JaCategory | "">("");
  const [scope, setScope] = useState<"prabhag" | "citywide">("prabhag");
  const [ward, setWard] = useState<number | null>(user?.home_ward ?? null);
  const [location, setLocation] = useState("");
  const [details, setDetails] = useState("");
  const [impact, setImpact] = useState("");
  const [requested, setRequested] = useState("");
  const [supporting, setSupporting] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);
  const [threshold, setThreshold] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  // Live preview of the threshold this issue would get (the server decides on submission).
  useEffect(() => {
    if (!category || (scope === "prabhag" && ward === null)) return setThreshold(null);
    const sp = new URLSearchParams({ category, scope });
    if (scope === "prabhag" && ward !== null) sp.set("ward", String(ward));
    let live = true;
    api<{ required_supporters: number }>(`/jan-awaaz/threshold?${sp}`)
      .then((r) => live && setThreshold(r.required_supporters))
      .catch(() => live && setThreshold(null));
    return () => {
      live = false;
    };
  }, [category, scope, ward]);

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
    if (len(title) < JA_LIMITS.title[0]) e.title = s.form.errors.title;
    if (description.trim().length < JA_LIMITS.description[0]) e.description = s.form.errors.description;
    if (!category) e.category = s.form.errors.category;
    if (scope === "prabhag" && ward === null) e.ward = s.form.errors.ward;
    if (len(location) < JA_LIMITS.location[0]) e.location = s.form.errors.location;
    if (impact.trim().length < JA_LIMITS.impact[0]) e.impact = s.form.errors.impact;
    if (requested.trim().length < JA_LIMITS.requested[0]) e.requested = s.form.errors.requested;
    return e;
  }

  function focusFirst(e: Errors) {
    const order: (Field | "form")[] = ["title", "description", "category", "ward", "location", "details", "impact", "requested", "supporting", "photos", "form"];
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
      const body = new FormData();
      body.set("title", title.trim());
      body.set("description", description.trim());
      body.set("category", category);
      body.set("scope", scope);
      body.set("ward", scope === "prabhag" && ward !== null ? String(ward) : "");
      body.set("location", location.trim());
      body.set("location_details", details.trim());
      body.set("community_impact", impact.trim());
      body.set("requested_action", requested.trim());
      body.set("supporting_info", supporting.trim());
      photos.forEach((p) => body.append("photos", p.file, p.file.name));
      const saved = await api<IssueDetail>("/jan-awaaz/issues", { method: "POST", body });
      const state: IssueCreatedState = { issueCreated: true };
      navigate(`/jan-awaaz/issues/${saved.reference}`, { state });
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
  const area = scope === "citywide" || ward === null ? s.citywide : wardLabel(t, lang, ward);

  const textField = (key: Field, label: string, value: string, setValue: (v: string) => void, opts: { max: number; hint?: string; area?: boolean; name: string; rows?: string }) => (
    <div>
      <label htmlFor={ids[key]} className="mb-1.5 block text-sm font-semibold text-brand-text">{label}</label>
      {opts.area ? (
        <textarea
          id={ids[key]}
          name={opts.name}
          className={`form-input ${opts.rows ?? "min-h-24"}`}
          value={value}
          maxLength={opts.max}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!!errors[key]}
          aria-describedby={describedBy(key, opts.hint ? `${ids[key]}-hint` : undefined)}
        />
      ) : (
        <input
          id={ids[key]}
          name={opts.name}
          className="form-input"
          value={value}
          maxLength={opts.max}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={!!errors[key]}
          aria-describedby={describedBy(key, opts.hint ? `${ids[key]}-hint` : undefined)}
        />
      )}
      {opts.hint && <p id={`${ids[key]}-hint`} className="mt-1.5 text-sm text-brand-muted">{opts.hint}</p>}
      {fieldError(key)}
    </div>
  );

  const previewSection = (heading: string, body: string): ReactNode =>
    body.trim() ? (
      <section>
        <h3 className="font-semibold text-brand-text">{heading}</h3>
        <p className="mt-1 whitespace-pre-line text-brand-text">{body.trim()}</p>
      </section>
    ) : null;

  if (step === "preview") {
    return (
      <div className="mx-auto max-w-3xl" data-testid="ja-preview">
        <PageHeader title={s.form.previewTitle} intro={s.form.previewIntro} />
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
              <StageBadge stage="submitted" />
              <span className="text-sm font-semibold text-brand-text">{category && s.categories[category]}</span>
            </div>
            <h2 className="text-2xl font-bold text-brand-text" data-testid="preview-title">{title.trim().replace(/\s+/g, " ")}</h2>
            <p className="flex items-center gap-1.5 text-sm text-brand-muted">
              <MapPin className="h-4 w-4 text-brand-primary" aria-hidden="true" />
              {area} · {location.trim()}
            </p>
            {threshold !== null && (
              <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-strong" data-testid="preview-threshold">
                <Users className="h-4 w-4" aria-hidden="true" />
                {fill(s.form.thresholdPreview, { n: num(threshold, lang) })}
              </p>
            )}
            {previewSection(s.detail.description, description)}
            {previewSection(s.detail.locationDetails, details)}
            {previewSection(s.detail.impact, impact)}
            {previewSection(s.detail.requested, requested)}
            {previewSection(s.detail.supporting, supporting)}
          </div>
        </article>
        <p className="mt-4 text-sm text-brand-muted">{s.form.privacy}</p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
          <button type="button" onClick={() => setStep("edit")} className="btn-outline inline-flex min-h-12 items-center justify-center gap-2" data-testid="preview-back">
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {s.form.back}
          </button>
          <button type="button" onClick={() => void submit()} disabled={busy} data-testid="submit-issue" className="btn-primary inline-flex min-h-12 items-center justify-center gap-2 px-8 disabled:opacity-70">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy ? s.form.submitting : s.form.submit}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/jan-awaaz" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {s.detail.back}
      </Link>
      <PageHeader title={s.form.title} intro={s.form.intro} />
      <div className="mb-6">
        <IndependenceNote compact />
      </div>
      <form noValidate onSubmit={toPreview} data-testid="ja-form" className="space-y-6 rounded-2xl border border-brand-border bg-white p-5 shadow-sm sm:p-8">
        {textField("title", s.form.titleLabel, title, setTitle, { max: JA_LIMITS.title[1], hint: s.form.titleHint, name: "title" })}
        {textField("description", s.form.descriptionLabel, description, setDescription, { max: JA_LIMITS.description[1], hint: s.form.descriptionHint, area: true, name: "description", rows: "min-h-36" })}

        <div>
          <label htmlFor={ids.category} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.form.categoryLabel}</label>
          <select id={ids.category} name="category" className="form-input" value={category} onChange={(e) => setCategory(e.target.value as JaCategory | "")} aria-invalid={!!errors.category} aria-describedby={describedBy("category")}>
            <option value="">—</option>
            {JA_CATEGORIES.map((c) => (
              <option key={c} value={c}>{s.categories[c]}</option>
            ))}
          </select>
          {fieldError("category")}
        </div>

        <fieldset>
          <legend className="mb-1.5 block text-sm font-semibold text-brand-text">{s.form.scopeLabel}</legend>
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
            {(["prabhag", "citywide"] as const).map((v) => (
              <label key={v} className="inline-flex min-h-11 items-center gap-2 text-brand-text">
                <input type="radio" name="scope" value={v} checked={scope === v} onChange={() => setScope(v)} className="h-5 w-5 accent-brand-strong" data-testid={`scope-${v}`} />
                {v === "prabhag" ? s.form.scopePrabhag : s.form.scopeCitywide}
              </label>
            ))}
          </div>
        </fieldset>

        {scope === "prabhag" && (
          <div>
            <label htmlFor={ids.ward} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.form.wardLabel}</label>
            <select id={ids.ward} name="ward" className="form-input sm:w-64" value={ward ?? ""} onChange={(e) => setWard(e.target.value ? Number(e.target.value) : null)} aria-invalid={!!errors.ward} aria-describedby={describedBy("ward")}>
              <option value="">—</option>
              {WARD_NUMBERS.map((w) => (
                <option key={w} value={w}>{wardLabel(t, lang, w)}</option>
              ))}
            </select>
            {fieldError("ward")}
          </div>
        )}

        <p className="flex items-start gap-2 rounded-xl bg-brand-light p-3 text-sm font-semibold text-brand-strong" data-testid="threshold-preview" aria-live="polite">
          <Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {threshold !== null ? fill(s.form.thresholdPreview, { n: num(threshold, lang) }) : s.form.thresholdUnknown}
        </p>

        {textField("location", s.form.locationLabel, location, setLocation, { max: JA_LIMITS.location[1], hint: s.form.locationHint, name: "location" })}
        {textField("details", s.form.locationDetailsLabel, details, setDetails, { max: JA_LIMITS.locationDetails, name: "location_details" })}
        {textField("impact", s.form.impactLabel, impact, setImpact, { max: JA_LIMITS.impact[1], hint: s.form.impactHint, area: true, name: "community_impact" })}
        {textField("requested", s.form.requestedLabel, requested, setRequested, { max: JA_LIMITS.requested[1], hint: s.form.requestedHint, area: true, name: "requested_action" })}
        {textField("supporting", s.form.supportingLabel, supporting, setSupporting, { max: JA_LIMITS.supporting, area: true, name: "supporting_info" })}

        <div>
          <p id={ids.photos} className="mb-1.5 block text-sm font-semibold text-brand-text">{s.form.photosLabel}</p>
          <p id={`${ids.photos}-hint`} className="mb-3 text-sm text-brand-muted">{s.form.photosHint}</p>
          {photos.length > 0 && (
            <ul data-testid="ja-photo-previews" className="mb-3 grid grid-cols-3 gap-3 sm:max-w-md">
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
          <input ref={fileRef} data-testid="ja-photo-input" type="file" accept={PHOTO_TYPES.join(",")} multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={addPhotos} />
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
            <span className="text-brand-muted">({num(photos.length, lang)}/{num(MAX_PHOTOS, lang)})</span>
          </button>
          {fieldError("photos")}
        </div>

        <p className="text-sm text-brand-muted">{s.form.privacy}</p>
        {fieldError("form")}
        <button type="submit" data-testid="preview-issue" className="btn-primary inline-flex min-h-12 w-full items-center justify-center gap-2 sm:w-auto sm:px-8">
          <Eye className="h-4 w-4" aria-hidden="true" />
          {s.form.preview}
        </button>
      </form>
    </div>
  );
}
