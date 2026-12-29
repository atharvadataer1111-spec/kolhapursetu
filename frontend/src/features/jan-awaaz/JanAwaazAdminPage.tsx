import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Loader2, Lock } from "lucide-react";
import { PageHeader } from "~/components/ui/PageHeader";
import { useLanguage } from "~/i18n/LanguageProvider";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { useAuth } from "~/features/auth/AuthProvider";
import { api } from "~/lib/api";
import { errorMessage, formatDate, formatDateTime } from "~/lib/apiMessages";
import {
  DISPATCH_STATUSES,
  JA_CATEGORIES,
  VERIFICATIONS,
  type AdminIssueList,
  type AdminOverview,
  type AuditEntry,
  type Department,
  type JaCategory,
  type ThresholdConfig,
} from "./api";
import { areaLabel, num, PriorityBadge, StageBadge } from "./shared";
import { useJa } from "./strings";

const TABS = ["queue", "thresholds", "departments", "audit"] as const;
type Tab = (typeof TABS)[number];
const SORTS = ["oldest_pending", "reached", "newest", "supported", "nearest", "priority"] as const;
const COUNT_KEYS: (keyof AdminOverview)[] = [
  "threshold_reached", "awaiting_verification", "verified", "awaiting_dispatch", "submitted", "delivery_confirmed",
  "acknowledged", "action_initiated", "resolved", "other_outcomes", "moderation_open",
];

export function useResult() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const view = msg && (
    <p role={msg.ok ? "status" : "alert"} className="mt-2 text-sm font-semibold text-brand-strong">
      {msg.text}
    </p>
  );
  return { setMsg, view };
}

export function AdminGate({ children }: { children: ReactNode }) {
  const s = useJa();
  const { user } = useAuth();
  if (user?.role !== "admin") {
    return (
      <div className="mx-auto max-w-3xl">
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-brand-primary/40 bg-brand-light p-4 text-sm font-medium text-brand-strong" data-testid="ja-admin-forbidden">
          <Lock className="h-5 w-5" aria-hidden="true" />
          {s.admin.forbidden}
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

function Queue() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const [params, setParams] = useSearchParams();
  const ids = { v: useId(), d: useId(), r: useId(), w: useId(), c: useId(), s: useId() };
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [data, setData] = useState<AdminIssueList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const get = (k: string) => params.get(k) ?? "";
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const filterKey = ["verification", "dispatch", "reached", "ward", "category", "sort"].map(get).join("|");

  useEffect(() => {
    api<AdminOverview>("/admin/jan-awaaz/overview").then(setOverview).catch((e) => setError(errorMessage(e, t, lang)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const sp = new URLSearchParams({ limit: "100" });
    for (const k of ["verification", "dispatch", "reached", "ward", "category", "sort"]) if (get(k)) sp.set(k, get(k));
    setData(null);
    api<AdminIssueList>(`/admin/jan-awaaz/issues?${sp}`).then(setData).catch((e) => setError(errorMessage(e, t, lang)));
  }, [filterKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string, label: string, key: string, options: [string, string][], anyLabel: string | null = s.admin.filters.any) => (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-semibold text-brand-text">{label}</label>
      <select id={id} value={get(key)} onChange={(e) => set(key, e.target.value)} className="form-input min-h-11 py-1.5 text-sm" data-testid={`admin-filter-${key}`}>
        {anyLabel !== null && <option value="">{anyLabel}</option>}
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </div>
  );

  return (
    <div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6" data-testid="admin-counts">
        {COUNT_KEYS.map((k) => (
          <div key={k} className="rounded-xl border border-brand-border bg-white p-3">
            <dt className="text-xs font-semibold text-brand-muted">{s.admin.counts[k]}</dt>
            <dd className="mt-1 text-xl font-bold text-brand-text" data-count={k}>{overview ? num(overview[k], lang) : "–"}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 grid gap-3 rounded-2xl border border-brand-border bg-white p-4 sm:grid-cols-3 lg:grid-cols-6">
        {select(ids.v, s.admin.filters.verification, "verification", VERIFICATIONS.map((v) => [v, s.verification[v]]))}
        {select(ids.d, s.admin.filters.dispatch, "dispatch", DISPATCH_STATUSES.map((d) => [d, s.dispatch[d]]))}
        {select(ids.r, s.admin.filters.reached, "reached", [["true", s.admin.filters.reachedYes], ["false", s.admin.filters.reachedNo]])}
        {select(ids.w, s.home.ward, "ward", [["citywide", s.citywide], ...WARD_NUMBERS.map((w) => [String(w), wardLabel(t, lang, w)] as [string, string])])}
        {select(ids.c, s.home.category, "category", JA_CATEGORIES.map((c) => [c, s.categories[c]]))}
        {select(ids.s, s.home.sort, "sort", SORTS.map((x) => [x, s.admin.sorts[x]]), null)}
      </div>
      {error && <p role="alert" className="mt-4 text-sm font-semibold text-brand-strong">{error}</p>}
      {!data ? (
        <p role="status" className="flex items-center gap-2 py-6 text-brand-muted"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />{t.common.loading}</p>
      ) : data.items.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-brand-border bg-white p-6 text-sm text-brand-muted">{s.admin.none}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-brand-border bg-white">
          <table className="w-full min-w-[48rem] text-left text-sm" data-testid="admin-queue">
            <thead className="bg-brand-light text-xs text-brand-text">
              <tr>
                {(["issue", "area", "support", "verification", "dispatch", "reached"] as const).map((c) => (
                  <th key={c} scope="col" className="p-3 font-semibold">{s.admin.columns[c]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.reference} className="border-t border-brand-border align-top" data-reference={i.reference}>
                  <td className="p-3">
                    <Link to={`/jan-awaaz/admin/issues/${i.reference}`} className="font-semibold text-brand-strong underline">{i.title}</Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs text-brand-muted">{i.reference}</span>
                      {i.priority === "high" && <PriorityBadge />}
                      {!i.is_published && <span className="rounded-full border border-brand-text/30 px-2 text-xs">{s.hidden}</span>}
                    </div>
                  </td>
                  <td className="p-3 text-brand-text">{areaLabel(i, s, t, lang)}<span className="block text-xs text-brand-muted">{s.categories[i.category]}</span></td>
                  <td className="p-3 text-brand-text">
                    {fill(s.progress, { n: num(i.support_count, lang), thr: num(i.threshold_required, lang) })}
                    {i.below_threshold_now && <span className="mt-1 block text-xs font-semibold text-brand-strong" data-testid="below-now">{s.admin.belowNow}</span>}
                  </td>
                  <td className="p-3"><span className="text-brand-text">{s.verification[i.verification_status]}</span></td>
                  <td className="p-3">{i.dispatch_status ? <StageBadge stage={i.stage} /> : "—"}</td>
                  <td className="p-3 text-brand-muted">{i.threshold_reached_at ? formatDate(i.threshold_reached_at, lang) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Thresholds() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const [rows, setRows] = useState<ThresholdConfig[] | null>(null);
  const { setMsg, view } = useResult();
  const id = useId();
  const load = () => api<ThresholdConfig[]>("/admin/jan-awaaz/thresholds").then(setRows).catch((e) => setMsg({ ok: false, text: errorMessage(e, t, lang) }));
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const body: Record<string, unknown> = { scope: fd.get("scope"), required_supporters: Number(fd.get("required")), reason: String(fd.get("reason") ?? "").trim() };
    if (fd.get("category")) body.category = fd.get("category");
    if (fd.get("ward") && fd.get("scope") === "prabhag") body.ward = Number(fd.get("ward"));
    if (fd.get("effective")) body.effective_from = fd.get("effective");
    try {
      await api("/admin/jan-awaaz/thresholds", { method: "POST", json: body });
      setMsg({ ok: true, text: s.admin.done });
      form.reset();
      void load();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err, t, lang) });
    }
  };
  const patch = async (row: ThresholdConfig, change: Record<string, unknown>) => {
    const reason = window.prompt(s.admin.reason);
    if (!reason) return;
    try {
      await api(`/admin/jan-awaaz/thresholds/${row.id}`, { method: "PATCH", json: { ...change, reason } });
      setMsg({ ok: true, text: s.admin.done });
      void load();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err, t, lang) });
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-brand-muted">{s.admin.thresholds.note}</p>
      {view}
      <div className="overflow-x-auto rounded-2xl border border-brand-border bg-white">
        <table className="w-full min-w-[44rem] text-left text-sm" data-testid="admin-thresholds">
          <thead className="bg-brand-light text-xs">
            <tr>
              {[s.admin.thresholds.category, s.admin.thresholds.scope, s.admin.thresholds.ward, s.admin.thresholds.required, s.admin.thresholds.effective, ""].map((h, i) => (
                <th key={i} scope="col" className="p-3 font-semibold text-brand-text">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id} className={clsx("border-t border-brand-border align-top", !r.is_active && "text-brand-muted")}>
                <td className="p-3">{r.category ? s.categories[r.category] : s.admin.thresholds.allCategories}</td>
                <td className="p-3">{r.scope === "citywide" ? s.citywide : s.prabhag}</td>
                <td className="p-3">{r.ward ? wardLabel(t, lang, r.ward) : r.scope === "prabhag" ? s.admin.thresholds.allWards : "—"}</td>
                <td className="p-3 font-semibold">{num(r.required_supporters, lang)}</td>
                <td className="p-3">
                  {formatDate(r.effective_from, lang)}
                  <span className="block text-xs">{r.is_active ? s.admin.thresholds.active : s.admin.thresholds.inactive}</span>
                  <span className="block text-xs text-brand-muted">{r.reason}</span>
                </td>
                <td className="space-x-2 whitespace-nowrap p-3">
                  <button
                    type="button"
                    className="btn-outline min-h-9 px-3 text-xs"
                    onClick={() => {
                      const v = window.prompt(s.admin.thresholds.required, String(r.required_supporters));
                      if (v && /^\d+$/.test(v)) void patch(r, { required_supporters: Number(v) });
                    }}
                  >
                    {s.admin.thresholds.update}
                  </button>
                  <button type="button" className="btn-outline min-h-9 px-3 text-xs" onClick={() => void patch(r, { is_active: !r.is_active })}>
                    {r.is_active ? s.admin.thresholds.deactivate : s.admin.thresholds.activate}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form onSubmit={create} className="grid gap-3 rounded-2xl border border-brand-border bg-white p-4 sm:grid-cols-3" data-testid="threshold-form">
        <h3 className="text-base font-bold text-brand-text sm:col-span-3">{s.admin.thresholds.add}</h3>
        <label className="text-sm font-semibold text-brand-text">
          {s.admin.thresholds.category}
          <select name="category" className="form-input mt-1">
            <option value="">{s.admin.thresholds.allCategories}</option>
            {JA_CATEGORIES.map((c: JaCategory) => (
              <option key={c} value={c}>{s.categories[c]}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold text-brand-text">
          {s.admin.thresholds.scope}
          <select name="scope" className="form-input mt-1" defaultValue="prabhag">
            <option value="prabhag">{s.prabhag}</option>
            <option value="citywide">{s.citywide}</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-brand-text">
          {s.admin.thresholds.ward}
          <select name="ward" className="form-input mt-1">
            <option value="">{s.admin.thresholds.allWards}</option>
            {WARD_NUMBERS.map((w) => (
              <option key={w} value={w}>{wardLabel(t, lang, w)}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold text-brand-text">
          {s.admin.thresholds.required}
          <input name="required" type="number" min={1} max={1000000} required className="form-input mt-1" />
        </label>
        <label className="text-sm font-semibold text-brand-text">
          {s.admin.thresholds.effective}
          <input name="effective" type="date" className="form-input mt-1" />
        </label>
        <label htmlFor={id} className="text-sm font-semibold text-brand-text">
          {s.admin.reason}
          <input id={id} name="reason" minLength={10} maxLength={2000} required className="form-input mt-1" />
        </label>
        <div className="sm:col-span-3">
          <button type="submit" className="btn-primary min-h-11">{s.admin.thresholds.add}</button>
        </div>
      </form>
    </div>
  );
}

function Departments() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const [rows, setRows] = useState<Department[] | null>(null);
  const { setMsg, view } = useResult();
  const load = () => api<Department[]>("/admin/jan-awaaz/departments").then(setRows).catch((e) => setMsg({ ok: false, text: errorMessage(e, t, lang) }));
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (path: string, method: "POST" | "PATCH", json: Record<string, unknown>, form?: HTMLFormElement) => {
    try {
      await api(path, { method, json });
      setMsg({ ok: true, text: s.admin.done });
      form?.reset();
      void load();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err, t, lang) });
    }
  };
  const fromForm = (fd: FormData) => {
    const out: Record<string, unknown> = { reason: String(fd.get("reason") ?? "").trim(), categories: fd.getAll("categories"), is_verified: fd.get("is_verified") === "on" };
    for (const k of ["name_en", "name_mr", "source_url", "notes", "code"]) {
      const v = String(fd.get(k) ?? "").trim();
      if (v) out[k] = v;
    }
    return out;
  };

  const editor = (d: Department | null) => (
    <form
      key={d?.id ?? "new"}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const body = fromForm(new FormData(form));
        if (d) {
          delete body.code;
          void send(`/admin/jan-awaaz/departments/${d.id}`, "PATCH", body);
        } else void send("/admin/jan-awaaz/departments", "POST", body, form);
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      {!d && (
        <label className="text-sm font-semibold text-brand-text">
          {s.admin.departments.code}
          <input name="code" pattern="[a-z0-9][a-z0-9_]{2,39}" required className="form-input mt-1" />
        </label>
      )}
      <label className="text-sm font-semibold text-brand-text">
        {s.admin.departments.nameEn}
        <input name="name_en" defaultValue={d?.name_en} required minLength={3} maxLength={200} className="form-input mt-1" />
      </label>
      <label className="text-sm font-semibold text-brand-text">
        {s.admin.departments.nameMr}
        <input name="name_mr" defaultValue={d?.name_mr} required minLength={2} maxLength={200} className="form-input mt-1" lang="mr" />
      </label>
      <label className="text-sm font-semibold text-brand-text">
        {s.admin.departments.source}
        <input name="source_url" type="url" pattern="https://.*" defaultValue={d?.source_url ?? ""} className="form-input mt-1" />
      </label>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-semibold text-brand-text">{s.admin.departments.categories}</legend>
        <div className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-3">
          {JA_CATEGORIES.map((c) => (
            <label key={c} className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" name="categories" value={c} defaultChecked={d?.categories.includes(c)} className="h-4 w-4 accent-brand-strong" />
              {s.categories[c]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="inline-flex items-center gap-2 text-sm font-semibold text-brand-text">
        <input type="checkbox" name="is_verified" defaultChecked={d?.is_verified} className="h-4 w-4 accent-brand-strong" />
        {s.admin.departments.verified}
      </label>
      <label className="text-sm font-semibold text-brand-text sm:col-span-2">
        {s.admin.departments.notes}
        <textarea name="notes" defaultValue={d?.notes ?? ""} maxLength={2000} rows={2} className="form-input mt-1" />
      </label>
      <label className="text-sm font-semibold text-brand-text sm:col-span-2">
        {s.admin.reason}
        <input name="reason" required minLength={10} maxLength={2000} className="form-input mt-1" />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className="btn-primary min-h-11">{d ? s.admin.departments.save : s.admin.departments.add}</button>
        {d && (
          <button
            type="button"
            className="btn-outline min-h-11"
            onClick={(e) => {
              const reason = String(new FormData(e.currentTarget.form!).get("reason") ?? "").trim();
              void send(`/admin/jan-awaaz/departments/${d.id}`, "PATCH", { is_active: !d.is_active, reason });
            }}
          >
            {d.is_active ? s.admin.departments.deactivate : s.admin.departments.activate}
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-brand-muted">{s.admin.departments.note}</p>
      {view}
      <ul className="space-y-3" data-testid="admin-departments">
        {rows?.map((d) => (
          <li key={d.id} className={clsx("rounded-2xl border bg-white", d.is_active ? "border-brand-border" : "border-dashed border-brand-text/30")}>
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-4 text-sm">
                <span className="font-semibold text-brand-text">{lang === "mr" ? d.name_mr : d.name_en}</span>
                <span className="rounded-full border border-brand-border px-2 text-xs">{d.is_verified ? s.admin.departments.verified : s.admin.departments.proposed}</span>
                {!d.is_active && <span className="rounded-full border border-brand-text/30 px-2 text-xs">{s.admin.thresholds.inactive}</span>}
                <span className="text-xs text-brand-muted">{d.categories.map((c) => s.categories[c]).join(", ")}</span>
              </summary>
              <div className="border-t border-brand-border p-4">{editor(d)}</div>
            </details>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl border border-brand-border bg-white p-4">
        <h3 className="mb-3 text-base font-bold text-brand-text">{s.admin.departments.add}</h3>
        {editor(null)}
      </div>
    </div>
  );
}

function Audit() {
  const s = useJa();
  const { t, lang } = useLanguage();
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<AuditEntry[]>("/admin/jan-awaaz/audit?limit=100").then(setRows).catch((e) => setError(errorMessage(e, t, lang)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <p role="alert" className="text-sm font-semibold text-brand-strong">{error}</p>;
  if (!rows) return null;
  if (rows.length === 0) return <p className="text-sm text-brand-muted">{s.admin.audit.none}</p>;
  return (
    <ul className="space-y-3" data-testid="admin-audit">
      {rows.map((r) => (
        <li key={r.id} className="rounded-2xl border border-brand-border bg-white p-4 text-sm">
          <p className="font-semibold text-brand-text">
            {r.entity} #{r.entity_id} · {r.action} · {formatDateTime(r.created_at, lang)} · {r.actor ?? "—"}
          </p>
          <p className="mt-1 text-brand-text">{r.reason}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(["before", "after"] as const).map((k) => (
              <pre key={k} className="overflow-x-auto rounded-lg bg-brand-background p-2 text-xs text-brand-text">
                {s.admin.audit[k]}: {r[k] ? JSON.stringify(r[k], null, 1) : "—"}
              </pre>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Jan Awaaz administration. The server enforces the admin role on every request; this gate only avoids a confusing page. */
export function JanAwaazAdminPage() {
  const s = useJa();
  const [params, setParams] = useSearchParams();
  const tab: Tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "queue";
  return (
    <AdminGate>
      <div className="mx-auto max-w-6xl" data-testid="ja-admin">
        <Link to="/jan-awaaz" className="mb-4 inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-brand-strong">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {s.detail.back}
        </Link>
        <PageHeader title={s.admin.title} intro={s.admin.note} />
        <div role="tablist" aria-label={s.admin.title} className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1">
          {TABS.map((k) => (
            <button
              key={k}
              role="tab"
              type="button"
              aria-selected={tab === k}
              data-testid={`admin-tab-${k}`}
              onClick={() => setParams(k === "queue" ? {} : { tab: k }, { replace: true })}
              className={clsx("min-h-10 shrink-0 rounded-full border px-4 text-sm font-semibold", tab === k ? "border-brand-strong bg-brand-strong text-white" : "border-brand-border bg-white text-brand-text")}
            >
              {s.admin.tabs[k]}
            </button>
          ))}
        </div>
        <div role="tabpanel">
          {tab === "queue" && <Queue />}
          {tab === "thresholds" && <Thresholds />}
          {tab === "departments" && <Departments />}
          {tab === "audit" && <Audit />}
        </div>
      </div>
    </AdminGate>
  );
}
