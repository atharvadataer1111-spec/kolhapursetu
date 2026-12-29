import { createContext, type Context } from "react";

/**
 * createContext() that survives Vite hot updates in development.
 *
 * Why: a provider module that also exports a hook (e.g. useLanguage) is not a Fast Refresh
 * boundary, so a hot update re-executes it and a plain createContext() would produce a NEW
 * context object. A page that is already open (e.g. in the Android WebView) can then end up
 * with consumers reading the new context while the mounted provider still supplies the old
 * one -> "useLanguage must be used inside <LanguageProvider>".
 *
 * In development the context object is kept in a registry on globalThis, keyed by name, so
 * every re-execution gets the same object. Production builds use plain createContext().
 */
type Registry = Map<string, Context<unknown>>;

export function createStableContext<T>(key: string, defaultValue: T): Context<T> {
  if (!import.meta.env.DEV) return createContext(defaultValue);
  const g = globalThis as typeof globalThis & { __ksContexts?: Registry };
  const registry = (g.__ksContexts ??= new Map());
  let ctx = registry.get(key) as Context<T> | undefined;
  if (!ctx) {
    ctx = createContext(defaultValue);
    registry.set(key, ctx as Context<unknown>);
  }
  return ctx;
}
