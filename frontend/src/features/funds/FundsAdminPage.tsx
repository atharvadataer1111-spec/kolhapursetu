import { useId, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Lock } from "lucide-react";
import { useLanguage } from "~/i18n/LanguageProvider";
import { useAuth } from "~/features/auth/AuthProvider";
import { wardLabel } from "~/features/representatives/recipients";
import { api, ApiError } from "~/lib/api";
import { errorMessage, formatDateTime } from "~/lib/apiMessages";
import { DOCUMENT_KINDS, MEASURES, PROJECT_CATEGORIES, PROJECT_STATUSES, type AuditEntry, type FundSource, type FundYear } from "./api";
import { ErrorBox, LoadingRow, useFunds } from "./components";

type Field = {
  name: string;
  label: string;
  type?: "text" | "textarea" | "date" | "select" | "checkbox" | "file";
  options?: { value: string; label: string }[];
  required?: boolean;
  int?: boolean;
  placeholder?: string;
};

/** Form values to a JSON body: blanks are left out, checkboxes become booleans, IDs become numbers. */
function toJson(fd: FormData, fields: Field[]) {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === "checkbox") {
      out[f.name] = fd.get(f.name) === "on";
      continue;
    }
    const v = String(fd.get(f.name) ?? "").trim();
    if (v === "") continue;
    out[f.name] = f.int ? Number(v) : v;
  }
  return out;
}

function AdminForm({
  id,
  title,
  fields,
  submit,
  onDone,
}: {
  id: string;
  title: string;
  fields: Field[];
  submit: (fd: FormData) => Promise<unknown>;
  onDone?: () => void;
}) {
  const { t, lang } = useLanguage();
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setResult(null);
    try {
      const res = await submit(new FormData(form));
      const summary = res && typeof res === "object" ? JSON.stringify(res).slice(0, 160) : "";
      setResult({ ok: true, text: `${t.funds.admin.saved} ${summary}` });
      form.reset();
      onDone?.();
    } catch (err) {
      const extra = err instanceof ApiError && err.detail.message ? ` (${err.detail.message})` : "";
      setResult({ ok: false, text: errorMessage(err, t, lang) + extra });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid={`admin-${id}`}>
      <summary className="cursor-pointer text-lg font-semibold text-brand-text">{title}</summary>
      <form onSubmit={onSubmit} className="mt-4 grid gap-4 sm:grid-cols-2" noValidate={false}>
        {fields.map((f) => {
          const fid = `${uid}-${f.name}`;
          const label = (
            <label htmlFor={fid} className="mb-1.5 block text-sm font-semibold text-brand-text">
              {f.label}
              {f.required && <span aria-hidden="true"> *</span>}
            </label>
          );
          if (f.type === "checkbox") {
            return (
              <label key={f.name} className="flex min-h-12 items-center gap-2 text-sm font-semibold text-brand-text">
                <input id={fid} name={f.name} type="checkbox" className="h-5 w-5 accent-brand-strong" />
                {f.label}
              </label>
            );
          }
          return (
            <div key={f.name} className={f.type === "textarea" ? "sm:col-span-2" : undefined}>
              {label}
              {f.type === "select" ? (
                <select id={fid} name={f.name} required={f.required} className="form-input min-h-12 py-2" defaultValue="">
                  {!f.required && <option value="">—</option>}
                  {f.required && (
                    <option value="" disabled>
                      —
                    </option>
                  )}
                  {f.options?.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === "textarea" ? (
                <textarea id={fid} name={f.name} required={f.required} rows={3} className="form-input" />
              ) : f.type === "file" ? (
                <input id={fid} name={f.name} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="form-input py-2" />
              ) : (
                <input
                  id={fid}
                  name={f.name}
                  type={f.type === "date" ? "date" : "text"}
                  required={f.required}
                  placeholder={f.placeholder}
                  inputMode={f.name === "amount" ? "decimal" : undefined}
                  className="form-input"
                />
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={busy} className="btn-primary min-h-11 disabled:opacity-60">
            {t.funds.admin.submit}
          </button>
          {result && (
            <p role={result.ok ? "status" : "alert"} className={result.ok ? "flex items-center gap-1.5 text-sm font-semibold text-brand-strong" : "text-sm font-semibold text-brand-strong"}>
              {result.ok && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
              <span className="break-all">{result.text}</span>
            </p>
          )}
        </div>
      </form>
    </details>
  );
}

const post = (path: string, json: unknown) => api(`/funds/admin${path}`, { method: "POST", json });

export function FundsAdminPage() {
  const { t, lang } = useLanguage();
  const { user, loading } = useAuth();
  const isAdmin = user?.role === "admin";
  const audit = useFunds<AuditEntry[]>(isAdmin ? "/funds/admin/audit?limit=50" : null);
  const sources = useFunds<FundSource[]>(isAdmin ? "/funds/sources" : null);
  const years = useFunds<FundYear[]>(isAdmin ? "/funds/years" : null);
  const F = t.funds.admin.fields;

  if (loading) return <LoadingRow />;
  if (!user || !isAdmin) {
    return (
      <div data-testid="admin-denied" className="flex items-start gap-3 rounded-2xl border border-brand-border bg-white p-5">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary" aria-hidden="true" />
        <div>
          <p className="font-semibold text-brand-text">{user ? t.funds.admin.notAdmin : t.funds.admin.loginNeeded}</p>
          {!user && (
            <Link to="/login" state={{ from: "/funds/admin" }} className="btn-primary mt-3 inline-flex">
              {t.auth.goLogin}
            </Link>
          )}
        </div>
      </div>
    );
  }
  if (audit.error?.status === 404) return <ErrorBox message={t.funds.admin.disabled} />;

  const refresh = () => {
    void audit.reload();
    void sources.reload();
    void years.reload();
  };
  const sourceOptions = (sources.data ?? []).map((s) => ({ value: String(s.id), label: `${s.code}${s.is_demo ? " (DEMO)" : ""}` }));
  const yearOptions = (years.data ?? []).map((y) => ({ value: y.code, label: y.code }));
  const wardOptions = Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: wardLabel(t, lang, i + 1) }));
  const categoryOptions = PROJECT_CATEGORIES.map((c) => ({ value: c, label: t.funds.categories[c] }));
  const measureOptions = MEASURES.map((m) => ({ value: m, label: t.funds.measures[m] }));
  const source: Field = { name: "source_id", label: F.source, type: "select", options: sourceOptions, required: true, int: true };
  const project: Field = { name: "code", label: F.project, required: true, placeholder: "KMC-…" };

  const yearFields: Field[] = [{ name: "code", label: F.fy, required: true, placeholder: "2027-28" }];
  const sourceFields: Field[] = [
    { name: "code", label: F.code, required: true, placeholder: "kmc-work-order-…" },
    { name: "title_en", label: F.titleEn, required: true },
    { name: "title_mr", label: F.titleMr },
    { name: "publisher", label: F.publisher, required: true },
    { name: "url", label: F.url, placeholder: "https://" },
    { name: "file_name", label: F.fileName },
    { name: "published_on", label: F.publishedOn, type: "date" },
    { name: "retrieved_on", label: F.retrievedOn, type: "date" },
    { name: "is_demo", label: F.isDemo, type: "checkbox" },
    { name: "notes", label: F.notes, type: "textarea" },
  ];
  const allocationFields: Field[] = [
    source,
    { name: "financial_year", label: F.fy, type: "select", options: yearOptions, required: true },
    { name: "ward", label: F.ward, type: "select", options: wardOptions, int: true },
    { name: "category", label: F.category, type: "select", options: categoryOptions, required: true },
    { name: "measure", label: F.measure, type: "select", options: measureOptions, required: true },
    { name: "amount", label: F.amount, required: true, placeholder: "1250000.00" },
    { name: "record_date", label: F.recordDate, type: "date" },
    { name: "notes", label: F.notes, type: "textarea" },
  ];
  const projectFields: Field[] = [
    source,
    { name: "code", label: F.code, required: true, placeholder: "KMC-2025-001" },
    { name: "name_en", label: F.nameEn, required: true },
    { name: "name_mr", label: F.nameMr, required: true },
    { name: "category", label: F.category, type: "select", options: categoryOptions, required: true },
    { name: "ward", label: F.ward, type: "select", options: wardOptions, int: true },
    { name: "location", label: F.location, required: true },
    { name: "financial_year", label: F.fy, type: "select", options: yearOptions, required: true },
    { name: "start_date", label: t.funds.project.started, type: "date" },
    { name: "record_date", label: F.recordDate, type: "date" },
    { name: "description_en", label: F.descEn, type: "textarea", required: true },
    { name: "description_mr", label: F.descMr, type: "textarea", required: true },
  ];
  const txFields: Field[] = [
    project,
    source,
    { name: "kind", label: F.measure, type: "select", options: measureOptions, required: true },
    { name: "amount", label: F.amount, required: true },
    { name: "transaction_date", label: F.date, type: "date", required: true },
    { name: "reference_no", label: F.reference },
    { name: "record_date", label: F.recordDate, type: "date" },
    { name: "description", label: F.notes, type: "textarea" },
  ];
  const docFields: Field[] = [
    project,
    source,
    { name: "kind", label: F.kind, type: "select", options: DOCUMENT_KINDS.map((k) => ({ value: k, label: t.funds.project.kinds[k] })), required: true },
    { name: "title_en", label: F.titleEn, required: true },
    { name: "title_mr", label: F.titleMr },
    { name: "url", label: F.url, placeholder: "https://" },
    { name: "credit", label: F.credit },
    { name: "record_date", label: F.recordDate, type: "date" },
    { name: "file", label: F.file, type: "file" },
  ];
  const statusFields: Field[] = [
    project,
    { name: "to_status", label: F.toStatus, type: "select", options: PROJECT_STATUSES.map((s) => ({ value: s, label: t.funds.statuses[s] })), required: true },
    { name: "reported_on", label: F.reportedOn, type: "date" },
    { name: "evidence_document_id", label: F.evidence },
    { name: "completion_date", label: F.completionDate, type: "date" },
    { name: "remarks", label: F.remarks, type: "textarea" },
  ];
  const verifyFields: Field[] = [
    { name: "entity", label: F.entity, type: "select", required: true, options: (["allocation", "project", "transaction", "document"] as const).map((e) => ({ value: e, label: t.funds.admin.entities[e] })) },
    { name: "id", label: F.recordId, required: true },
    { name: "status", label: F.verification, type: "select", required: true, options: [{ value: "verified", label: t.funds.verified }, { value: "unverified", label: t.funds.unverified }] },
    { name: "verified_on", label: F.verifiedOn, type: "date" },
  ];
  const withoutCode = (fd: FormData, fields: Field[]) => {
    const body = toJson(fd, fields);
    const code = String(body.code ?? "").toUpperCase();
    delete body.code;
    return { code, body };
  };

  return (
    <div data-testid="funds-admin" className="space-y-4">
      <h2 className="text-2xl font-bold text-brand-text">{t.funds.admin.heading}</h2>
      <p className="max-w-3xl text-brand-muted">{t.funds.admin.intro}</p>
      <AdminForm id="year" title={t.funds.admin.year} fields={yearFields} submit={(fd) => post("/years", toJson(fd, yearFields))} onDone={refresh} />
      <AdminForm id="source" title={t.funds.admin.source} fields={sourceFields} submit={(fd) => post("/sources", toJson(fd, sourceFields))} onDone={refresh} />
      <AdminForm id="allocation" title={t.funds.admin.allocation} fields={allocationFields} submit={(fd) => post("/allocations", toJson(fd, allocationFields))} onDone={refresh} />
      <AdminForm
        id="project"
        title={t.funds.admin.project}
        fields={projectFields}
        submit={(fd) => {
          const body = toJson(fd, projectFields);
          body.code = String(body.code ?? "").toUpperCase();
          return post("/projects", body).then((p) => ({ code: (p as { code: string }).code }));
        }}
        onDone={refresh}
      />
      <AdminForm
        id="transaction"
        title={t.funds.admin.transaction}
        fields={txFields}
        submit={(fd) => {
          const { code, body } = withoutCode(fd, txFields);
          return post(`/projects/${encodeURIComponent(code)}/transactions`, body).then(() => ({ code }));
        }}
        onDone={refresh}
      />
      <AdminForm
        id="document"
        title={t.funds.admin.document}
        fields={docFields}
        submit={(fd) => {
          const code = String(fd.get("code") ?? "").trim().toUpperCase();
          fd.delete("code");
          for (const [k, v] of [...fd.entries()]) if (v === "" || (v instanceof File && v.size === 0 && !v.name)) fd.delete(k);
          return api<{ id: string }>(`/funds/admin/projects/${encodeURIComponent(code)}/documents`, { method: "POST", body: fd }).then((d) => ({ id: d.id }));
        }}
        onDone={refresh}
      />
      <AdminForm
        id="status"
        title={t.funds.admin.status}
        fields={statusFields}
        submit={(fd) => {
          const { code, body } = withoutCode(fd, statusFields);
          return post(`/projects/${encodeURIComponent(code)}/status`, body).then((p) => ({ status: (p as { status: string }).status }));
        }}
        onDone={refresh}
      />
      <AdminForm id="verify" title={t.funds.admin.verify} fields={verifyFields} submit={(fd) => post("/verify", toJson(fd, verifyFields))} onDone={refresh} />

      <section aria-labelledby="audit" className="rounded-2xl border border-brand-border bg-white p-4 sm:p-5" data-testid="admin-audit">
        <h3 id="audit" className="mb-3 text-lg font-semibold text-brand-text">{t.funds.admin.audit}</h3>
        {audit.error && <ErrorBox message={audit.error.message} onRetry={audit.reload} />}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead>
              <tr className="border-b border-brand-border text-brand-muted">
                <th scope="col" className="py-2 pr-3 font-semibold">{t.funds.admin.when}</th>
                <th scope="col" className="py-2 pr-3 font-semibold">{t.funds.admin.action}</th>
                <th scope="col" className="py-2 font-semibold">{t.funds.admin.record}</th>
              </tr>
            </thead>
            <tbody>
              {audit.data?.map((a) => (
                <tr key={a.id} className="border-b border-brand-border/60 align-top last:border-0">
                  <td className="whitespace-nowrap py-2 pr-3">{formatDateTime(a.changed_at, lang)}</td>
                  <td className="py-2 pr-3 font-semibold">{a.action}</td>
                  <td className="py-2 font-mono text-xs">
                    {a.entity} {a.entity_id}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
