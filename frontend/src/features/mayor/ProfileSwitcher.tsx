import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useCommissionerStrings } from "./commissionerStrings";
import clsx from "clsx";
import { ArrowLeftRight, CheckCircle2, Info, Lock, ShieldCheck, Undo2, UserRound, X } from "lucide-react";
import { api } from "~/lib/api";
import { useApi, type Profile, type ProfileState, type ProfileType } from "./api";
import { Avatar, ErrorBox, Loading, PageTitle, Tag, useAction, useM, useProfileText } from "./shared";

const TYPES: ProfileType[] = ["mayor", "deputy_mayor", "commissioner", "nagarsevak", "department"];

const HOMES: Partial<Record<ProfileType, string>> = { mayor: "/mayor", deputy_mayor: "/deputy-mayor", commissioner: "/commissioner" };
/** Where a profile works. Nagarsevak and department desks share the recipients' workspace. */
export const homeOf = (p: Profile | null) => (p === null ? "/my-account" : (HOMES[p.type] ?? "/official"));

/**
 * The authorised profiles of this account. The list and the result come from the server: choosing here
 * only asks for a switch, and the server refuses any profile the account is not authorised for.
 */
export function ProfileChooser({ state, onSwitched }: { state: ProfileState; onSwitched: (s: ProfileState) => void }) {
  const { s, f } = useM();
  const text = useProfileText();
  const { busy, run, note } = useAction();
  const go = (id: number | null) => run(async () => onSwitched(await api<ProfileState>("/profiles/switch", { method: "POST", json: { profile_id: id } })));

  // Only what the server lists as authorised for this account: nothing else is offered.
  const rows = [...state.profiles].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type));

  return (
    <div data-testid="profile-chooser">
      <p className="text-sm text-brand-muted">{s.profile.chooseIntro}</p>
      <p className="mt-2 text-sm font-semibold text-brand-text">{f(s.profile.account, { name: state.account_name })}</p>
      {state.profiles.length === 0 && (
        <p role="note" data-testid="no-profiles" className="mt-3 flex items-start gap-2 rounded-xl bg-brand-light p-3 text-sm font-medium text-brand-strong">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{s.profile.none}
        </p>
      )}
      <ul className="mt-4 space-y-2.5">
        {rows.map((profile) => {
          const active = state.active?.id === profile.id;
          return (
            <li
              key={profile.id}
              data-testid={`profile-${profile.type}`}
              data-authorised="true"
              data-active={active}
              className={clsx("flex flex-wrap items-center gap-3 rounded-2xl border p-3", active ? "border-2 border-brand-strong bg-brand-light" : "border-brand-border bg-white")}
            >
              <Avatar code={profile.code} className="h-14 w-14" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-strong">{s.profile.types[profile.type]}</p>
                <p className="font-bold leading-snug text-brand-text">{text.name(profile)}</p>
                <p className="text-xs text-brand-muted">{text.designation(profile)}</p>
                {profile.is_demo && <span className="mt-1 inline-block"><Tag strong>{s.demoTag}</Tag></span>}
              </div>
              {active ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-strong"><CheckCircle2 className="h-5 w-5" aria-hidden="true" />{s.profile.active}</span>
              ) : (
                <button type="button" disabled={busy} onClick={() => void go(profile.id)} data-testid={`use-${profile.type}`} className="btn-primary min-h-11 disabled:opacity-60">{s.profile.use}</button>
              )}
            </li>
          );
        })}
      </ul>
      {note}
      {(state.previous || state.active) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {state.previous && (
            <button type="button" disabled={busy} data-testid="return-previous" onClick={() => void go(state.previous!.id)} className="btn-outline inline-flex min-h-11 items-center gap-2 disabled:opacity-60">
              <Undo2 className="h-4 w-4" aria-hidden="true" />{f(s.profile.returnTo, { name: text.name(state.previous) })}
            </button>
          )}
          {state.active && (
            <button type="button" disabled={busy} data-testid="leave-profile" onClick={() => void go(null)} className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-semibold text-brand-strong hover:underline disabled:opacity-60">
              <UserRound className="h-4 w-4" aria-hidden="true" />{s.profile.leave}
            </button>
          )}
        </div>
      )}
      <p className="mt-4 flex items-start gap-2 text-xs text-brand-muted"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />{s.profile.rule}</p>
    </div>
  );
}

/** "Switch Profile" button with its dialog, used in the header of the official workspaces. */
export function SwitchProfileButton({ state, onSwitched }: { state: ProfileState; onSwitched: (s: ProfileState) => void }) {
  const { s } = useM();
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" data-testid="switch-profile" onClick={() => ref.current?.showModal()} className="btn-outline inline-flex min-h-11 shrink-0 items-center gap-2 bg-white text-sm">
        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />{s.profile.switch}
      </button>
      <dialog
        ref={ref}
        aria-labelledby="switch-title"
        onClick={(e) => e.target === ref.current && ref.current.close()}
        className="m-auto w-[min(34rem,calc(100vw-1.5rem))] rounded-3xl border border-brand-border bg-white p-0 text-brand-text shadow-2xl backdrop:bg-brand-ink/50"
      >
        <div className="p-5 sm:p-6">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 id="switch-title" className="text-xl font-bold">{s.profile.chooseTitle}</h2>
            <button type="button" aria-label={s.profile.close} onClick={() => ref.current?.close()} className="grid h-11 w-11 place-items-center rounded-full hover:bg-brand-light"><X className="h-5 w-5" aria-hidden="true" /></button>
          </div>
          <ProfileChooser
            state={state}
            onSwitched={(next) => {
              ref.current?.close();
              onSwitched(next);
            }}
          />
        </div>
      </dialog>
    </>
  );
}

export type DeniedState = { denied?: "mayor" | "deputy" | "commissioner" | "official" };

/** /switch-profile: the same choice as a page. People without the needed profile are sent here with a reason. */
export function SwitchProfilePage() {
  const { s } = useM();
  const c = useCommissionerStrings();
  const navigate = useNavigate();
  const denied = (useLocation().state as DeniedState | null)?.denied;
  const { data, error, loading, reload } = useApi<ProfileState>("/profiles");
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => alertRef.current?.focus(), [denied]);
  return (
    <div className="mx-auto max-w-2xl" data-testid="switch-page">
      <PageTitle title={s.profile.chooseTitle} />
      {denied && (
        <p ref={alertRef} tabIndex={-1} role="alert" data-testid="access-denied" className="mb-5 flex items-start gap-2 rounded-xl border border-brand-strong bg-brand-light p-4 text-sm font-semibold text-brand-strong focus:outline-none">
          <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {denied === "mayor" ? s.profile.denied : denied === "deputy" ? s.deputy.denied : denied === "commissioner" ? c.denied : s.profile.deniedOfficial}
        </p>
      )}
      {loading && <Loading />}
      {error !== null && <ErrorBox error={error} onRetry={reload} />}
      {data && <div className="rounded-3xl border border-brand-border bg-white p-5 shadow-sm sm:p-6"><ProfileChooser state={data} onSwitched={(next) => navigate(homeOf(next.active))} /></div>}
    </div>
  );
}
