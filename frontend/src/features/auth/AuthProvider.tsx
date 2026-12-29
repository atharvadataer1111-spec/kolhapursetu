import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type ApiUser, type OtpChallenge } from "~/lib/api";
import { createStableContext } from "~/utils/stableContext";

/**
 * Citizen sign-in against the Kolhapur Setu API (mobile number + one-time code).
 *
 * The session is an httpOnly cookie set by the server; the browser stores nothing readable here.
 * The user's role always comes from the server (/auth/me) and is never chosen or stored by the app.
 * There is no SMS gateway in this prototype: in development the API returns the code, and the
 * login screen shows it in a box labelled "Demo SMS — no real message was sent".
 * This is not KMC or government authentication.
 */
export type CitizenUser = ApiUser;

type RegisterInput = { name: string; mobile: string; home_ward: number };

type AuthContextValue = {
  user: CitizenUser | null;
  /** True until the first /auth/me answer (so protected pages don't redirect too early). */
  loading: boolean;
  /** Set when the API could not be reached while checking the session. */
  offline: boolean;
  requestLoginCode: (mobile: string) => Promise<OtpChallenge>;
  requestRegisterCode: (input: RegisterInput) => Promise<OtpChallenge>;
  verifyCode: (challengeId: string, code: string) => Promise<CitizenUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createStableContext<AuthContextValue | null>("auth", null);

// Earlier versions kept a fake session in localStorage; it is no longer used.
const LEGACY_KEYS = ["ks-demo-session", "ks-demo-profile"];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CitizenUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setUser(await api<CitizenUser>("/auth/me"));
      setOffline(false);
    } catch (e) {
      setUser(null);
      setOffline(e instanceof ApiError && (e.code === "network" || e.code === "server_unavailable" || e.status >= 500));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
    void refresh();
  }, [refresh]);

  const requestLoginCode = useCallback(
    async (mobile: string) => {
      const c = await api<OtpChallenge>("/auth/otp", { method: "POST", json: { mobile, purpose: "login" } });
      setOffline(false); // the server answered: drop the "not reachable" notice
      return c;
    },
    [],
  );

  const requestRegisterCode = useCallback(
    async (input: RegisterInput) => {
      const c = await api<OtpChallenge>("/auth/otp", { method: "POST", json: { ...input, purpose: "register" } });
      setOffline(false);
      return c;
    },
    [],
  );

  const verifyCode = useCallback(async (challengeId: string, code: string) => {
    const u = await api<CitizenUser>("/auth/verify", { method: "POST", json: { challenge_id: challengeId, code } });
    setUser(u);
    setOffline(false);
    return u;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api<void>("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, offline, requestLoginCode, requestRegisterCode, verifyCode, logout, refresh }),
    [user, loading, offline, requestLoginCode, requestRegisterCode, verifyCode, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
