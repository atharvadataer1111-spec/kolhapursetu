import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { KeyRound, Loader2, LogIn, MessageSquareText, ShieldAlert, UserPlus } from "lucide-react";
import { BrandMark } from "~/components/layout/BrandLogo";
import { localizeDigits } from "~/i18n/digits";
import { useLanguage } from "~/i18n/LanguageProvider";
import { WARD_NUMBERS } from "~/data/representatives";
import { fill, wardLabel } from "~/features/representatives/recipients";
import { ApiError, type OtpChallenge } from "~/lib/api";
import { errorMessage } from "~/lib/apiMessages";
import { useAuth } from "./AuthProvider";
import type { RedirectState } from "./RequireAuth";

const MOBILE_RE = /^[6-9]\d{9}$/;

/** Only allow in-app paths as a return target. */
function useReturnTarget() {
  const state = useLocation().state as RedirectState | null;
  const from = state?.from;
  const safe = from && from.startsWith("/") && !from.startsWith("//") && !from.startsWith("/login") && !from.startsWith("/register");
  return { target: safe ? from : "/my-account", wasRedirected: Boolean(safe), state };
}

function AuthShell({ icon, title, intro, children }: { icon: ReactNode; title: string; intro: string; children: ReactNode }) {
  const { t } = useLanguage();
  const { offline } = useAuth();
  return (
    <div className="mx-auto w-full max-w-md">
      <div className="overflow-hidden rounded-2xl border border-brand-border bg-white shadow-sm">
        <div className="flex items-center gap-3 bg-brand-light px-6 py-5">
          <BrandMark className="h-11 w-11" />
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-brand-text">
              {icon}
              {title}
            </h1>
            <span className="mt-1 inline-block rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-brand-strong">{t.auth.demoBadge}</span>
          </div>
        </div>
        <div className="space-y-5 p-6">
          <p className="text-brand-muted">{intro}</p>
          {offline && (
            <p role="alert" className="rounded-lg border border-brand-primary/40 bg-brand-light px-4 py-3 text-sm font-medium text-brand-strong">
              {t.auth.serverOffline}
            </p>
          )}
          {children}
        </div>
      </div>
      <p className="mt-4 flex items-start gap-2 text-xs text-brand-muted">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
        {t.auth.demoExplain}
      </p>
    </div>
  );
}

function FieldError({ id, message }: { id: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-sm font-medium text-brand-strong">
      {message}
    </p>
  );
}

function Spinner() {
  return <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />;
}

/** Seconds left until `until` (ms timestamp), updated every second. */
function useCountdown(until: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/**
 * Second step shared by login and registration: the "Demo SMS" box and the code field.
 * The code shown comes from the server for this one challenge (random, 5-minute expiry).
 */
function OtpStep({
  mobile,
  challenge,
  onResend,
  onBack,
  onVerified,
}: {
  mobile: string;
  challenge: OtpChallenge;
  onResend: () => Promise<void>;
  onBack: () => void;
  onVerified: () => void;
}) {
  const { t, lang } = useLanguage();
  const { verifyCode } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(() => Date.now() + challenge.resend_in * 1000);
  const wait = useCountdown(resendAt);

  useEffect(() => {
    setResendAt(Date.now() + challenge.resend_in * 1000);
    setCode("");
  }, [challenge]);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setError(t.auth.otpError);
    setBusy(true);
    setError(null);
    try {
      await verifyCode(challenge.challenge_id, code);
      onVerified();
    } catch (err) {
      setError(errorMessage(err, t, lang));
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    setBusy(true);
    try {
      await onResend();
    } catch (err) {
      setError(errorMessage(err, t, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={verify} noValidate className="space-y-4">
      {challenge.demo_code ? (
        <div data-testid="demo-sms" role="status" className="rounded-xl border-2 border-dashed border-brand-primary bg-brand-light p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-brand-strong">
            <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t.auth.demoSmsTitle}
          </p>
          <p className="mt-2 text-sm text-brand-text">
            {t.auth.demoSmsBody}{" "}
            <strong data-testid="demo-sms-code" data-code={challenge.demo_code} className="font-mono text-lg tracking-[0.3em]">
              {localizeDigits(challenge.demo_code, lang)}
            </strong>
          </p>
          <p className="mt-1 text-xs text-brand-muted">{t.auth.demoSmsNote}</p>
        </div>
      ) : (
        <p role="status" className="rounded-lg bg-brand-light px-4 py-3 text-sm text-brand-text">
          {t.auth.noDemoCode}
        </p>
      )}
      <div>
        <label htmlFor="otp" className="mb-1.5 block text-sm font-semibold text-brand-text">
          {t.auth.otpLabel}
        </label>
        <p id="otp-hint" className="mb-2 text-sm text-brand-muted">
          {fill(t.auth.otpSentTo, { mobile: localizeDigits(mobile, lang) })}
        </p>
        <input
          id="otp"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "otp-hint otp-error" : "otp-hint"}
          className="form-input tracking-[0.4em]"
          autoFocus
        />
        <FieldError id="otp-error" message={error} />
      </div>
      <button type="submit" disabled={busy} className="btn-primary flex w-full items-center justify-center gap-2 rounded-lg py-3 font-semibold disabled:opacity-70">
        {busy ? <Spinner /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
        {busy ? t.auth.verifying : t.auth.verify}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" onClick={onBack} className="min-h-10 font-medium text-brand-strong hover:underline">
          {t.auth.changeNumber}
        </button>
        {wait > 0 ? (
          <span className="text-brand-muted" aria-live="polite">
            {fill(t.auth.resendIn, { s: localizeDigits(String(wait), lang) })}
          </span>
        ) : (
          <button type="button" onClick={resend} disabled={busy} className="min-h-10 font-medium text-brand-strong hover:underline disabled:opacity-60">
            {t.auth.resend}
          </button>
        )}
      </div>
    </form>
  );
}

function RedirectNote({ show }: { show: boolean }) {
  const { t } = useLanguage();
  if (!show) return null;
  return (
    <p role="status" className="rounded-lg border border-brand-primary/40 bg-brand-light px-4 py-3 text-sm font-medium text-brand-strong">
      {t.auth.redirectNote}
    </p>
  );
}

export function LoginPage() {
  const { t, lang } = useLanguage();
  const { user, requestLoginCode } = useAuth();
  const navigate = useNavigate();
  const { target, wasRedirected, state } = useReturnTarget();

  const [mobile, setMobile] = useState("");
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={target} replace />;

  const send = async () => {
    setChallenge(await requestLoginCode(mobile));
  };

  const sendOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!MOBILE_RE.test(mobile)) return setError(t.auth.mobileError);
    setError(null);
    setNotFound(false);
    setBusy(true);
    try {
      await send();
    } catch (err) {
      setError(errorMessage(err, t, lang));
      setNotFound(err instanceof ApiError && err.code === "account_not_found");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell icon={<LogIn className="h-5 w-5 text-brand-primary" aria-hidden="true" />} title={t.auth.loginTitle} intro={t.auth.loginIntro}>
      <RedirectNote show={wasRedirected} />

      {!challenge ? (
        <form onSubmit={sendOtp} noValidate className="space-y-4">
          <div>
            <label htmlFor="mobile" className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.auth.mobileLabel}
            </label>
            <input
              id="mobile"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
              placeholder={t.auth.mobileHint}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "mobile-error" : undefined}
              className="form-input"
            />
            <FieldError id="mobile-error" message={error} />
            {notFound && (
              <Link to="/register" state={state} className="mt-2 inline-block text-sm font-semibold text-brand-strong underline">
                {t.auth.createAccount}
              </Link>
            )}
          </div>
          <button type="submit" disabled={busy} className="btn-primary flex w-full items-center justify-center gap-2 rounded-lg py-3 font-semibold disabled:opacity-70">
            {busy && <Spinner />}
            {busy ? t.auth.sending : t.auth.sendOtp}
          </button>
        </form>
      ) : (
        <OtpStep
          mobile={mobile}
          challenge={challenge}
          onResend={send}
          onBack={() => {
            setChallenge(null);
            setError(null);
          }}
          onVerified={() => navigate(target, { replace: true })}
        />
      )}

      <p className="border-t border-brand-border pt-4 text-sm text-brand-muted">
        {t.auth.noAccount}{" "}
        <Link to="/register" state={state} className="font-semibold text-brand-strong hover:underline">
          {t.auth.createAccount}
        </Link>
      </p>
    </AuthShell>
  );
}

type RegForm = { name: string; mobile: string; ward: string };

export function RegisterPage() {
  const { t, lang } = useLanguage();
  const { user, requestRegisterCode } = useAuth();
  const navigate = useNavigate();
  const { target, wasRedirected, state } = useReturnTarget();

  const [form, setForm] = useState<RegForm>({ name: "", mobile: "", ward: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof RegForm | "form", string>>>({});
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={target} replace />;

  const send = async () => {
    setChallenge(await requestRegisterCode({ name: form.name.trim(), mobile: form.mobile, home_ward: Number(form.ward) }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (form.name.trim().length < 2) next.name = t.auth.nameError;
    if (!MOBILE_RE.test(form.mobile)) next.mobile = t.auth.mobileError;
    if (!form.ward) next.ward = t.auth.wardError;
    setErrors(next);
    if (Object.keys(next).length > 0) {
      document.getElementById(`reg-${Object.keys(next)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      await send();
    } catch (err) {
      const msg = errorMessage(err, t, lang);
      setErrors(err instanceof ApiError && err.code === "account_exists" ? { mobile: msg } : { form: msg });
    } finally {
      setBusy(false);
    }
  };

  const describedBy = (key: keyof RegForm) => (errors[key] ? `reg-${key}-error` : undefined);

  return (
    <AuthShell icon={<UserPlus className="h-5 w-5 text-brand-primary" aria-hidden="true" />} title={t.auth.registerTitle} intro={t.auth.registerIntro}>
      <RedirectNote show={wasRedirected} />
      {!challenge ? (
        <form onSubmit={submit} noValidate className="space-y-4">
          <div>
            <label htmlFor="reg-name" className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.auth.nameLabel}
            </label>
            <input
              id="reg-name"
              autoComplete="name"
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={describedBy("name")}
              className="form-input"
            />
            <FieldError id="reg-name-error" message={errors.name} />
          </div>
          <div>
            <label htmlFor="reg-mobile" className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.auth.mobileLabel}
            </label>
            <input
              id="reg-mobile"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              autoComplete="tel-national"
              placeholder={t.auth.mobileHint}
              value={form.mobile}
              onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value.replace(/\D/g, "") }))}
              aria-invalid={Boolean(errors.mobile)}
              aria-describedby={describedBy("mobile")}
              className="form-input"
            />
            <FieldError id="reg-mobile-error" message={errors.mobile} />
          </div>
          <div>
            <label htmlFor="reg-ward" className="mb-1.5 block text-sm font-semibold text-brand-text">
              {t.auth.wardLabel}
            </label>
            <select
              id="reg-ward"
              value={form.ward}
              onChange={(e) => setForm((f) => ({ ...f, ward: e.target.value }))}
              aria-invalid={Boolean(errors.ward)}
              aria-describedby={describedBy("ward")}
              className="form-input"
            >
              <option value="">{t.auth.wardPlaceholder}</option>
              {WARD_NUMBERS.map((w) => (
                <option key={w} value={w}>
                  {wardLabel(t, lang, w)}
                </option>
              ))}
            </select>
            <FieldError id="reg-ward-error" message={errors.ward} />
          </div>
          <FieldError id="reg-form-error" message={errors.form} />
          <button type="submit" disabled={busy} className="btn-primary flex w-full items-center justify-center gap-2 rounded-lg py-3 font-semibold disabled:opacity-70">
            {busy && <Spinner />}
            {busy ? t.auth.sending : t.auth.registerSubmit}
          </button>
        </form>
      ) : (
        <OtpStep
          mobile={form.mobile}
          challenge={challenge}
          onResend={send}
          onBack={() => setChallenge(null)}
          onVerified={() => navigate(target, { replace: true })}
        />
      )}
      <p className="border-t border-brand-border pt-4 text-sm text-brand-muted">
        {t.auth.haveAccount}{" "}
        <Link to="/login" state={state} className="font-semibold text-brand-strong hover:underline">
          {t.auth.goLogin}
        </Link>
      </p>
    </AuthShell>
  );
}
