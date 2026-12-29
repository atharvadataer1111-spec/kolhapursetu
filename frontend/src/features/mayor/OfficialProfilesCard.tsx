import { useNavigate } from "react-router-dom";
import { ArrowLeftRight, ArrowRight, Landmark } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "~/lib/api";
import { useApi, type Profile, type ProfileState } from "./api";
import { homeOf } from "./ProfileSwitcher";
import { Avatar, Tag, useAction, useM, useProfileText } from "./shared";

const ORDER = ["mayor", "deputy_mayor", "commissioner", "nagarsevak"];

/**
 * On My Account, only when the server lists at least one authorised official profile for this account.
 * Each button asks the server to switch; the server refuses any profile this account is not authorised for,
 * and the workspace checks the authorisation again on every request.
 */
export function OfficialProfilesCard() {
  const { s, f } = useM();
  const text = useProfileText();
  const navigate = useNavigate();
  const { data } = useApi<ProfileState>("/profiles");
  const { busy, run, note } = useAction();
  if (!data || data.profiles.length === 0) return null;
  const open = (p: Profile) =>
    run(async () => {
      const next = data.active?.id === p.id ? data : await api<ProfileState>("/profiles/switch", { method: "POST", json: { profile_id: p.id } });
      navigate(homeOf(next.active));
    });
  const profiles = [...data.profiles].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  return (
    <section data-testid="official-profiles-card" aria-labelledby="official-profiles-title" className="rounded-2xl border-2 border-brand-primary bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start gap-3">
        <Landmark className="h-8 w-8 shrink-0 text-brand-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 id="official-profiles-title" className="text-lg font-bold text-brand-text">{s.profile.cardTitle}</h2>
          <p className="text-sm text-brand-muted">{s.profile.cardChoose}</p>
        </div>
        <Link to="/switch-profile" data-testid="card-switch-profile" className="btn-outline inline-flex min-h-11 items-center gap-2"><ArrowLeftRight className="h-4 w-4" aria-hidden="true" />{s.profile.switch}</Link>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {profiles.map((p) => {
          const active = data.active?.id === p.id;
          return (
            <li key={p.id} data-testid={`card-profile-${p.type}`} data-active={active} className={active ? "rounded-xl border-2 border-brand-strong bg-brand-light p-3" : "rounded-xl border border-brand-border p-3"}>
              <div className="flex items-center gap-3">
                <Avatar code={p.code} className="h-14 w-14" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-strong">{s.profile.types[p.type]}</p>
                  <p className="font-bold leading-snug text-brand-text">{text.name(p)}</p>
                  <p className="text-xs text-brand-muted">{text.designation(p)}</p>
                  {p.is_demo && <span className="mt-1 inline-block"><Tag strong>{s.demoTag}</Tag></span>}
                </div>
              </div>
              <button type="button" disabled={busy} data-testid={`card-open-${p.type}`} onClick={() => void open(p)} className="btn-primary mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 disabled:opacity-60">
                {p.type === "mayor" ? s.profile.openMayor : f(s.profile.openWorkspace, { type: s.profile.types[p.type] })}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {note}
    </section>
  );
}
