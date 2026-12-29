import { useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import type { Dataset, FundYear, Measure } from "./api";
import { MEASURES } from "./api";

/** Financial year, dataset and measure kept in the URL (shareable, survive reload and back). */
export function useFundsParams(years: FundYear[] | null) {
  const [params, setParams] = useSearchParams();
  const codes = years?.map((y) => y.code) ?? [];
  const fyParam = params.get("fy");
  // Years come newest first; one year is always shown on its own.
  const fy = fyParam && codes.includes(fyParam) ? fyParam : (codes[0] ?? null);
  const dataset: Dataset = params.get("dataset") === "demo" ? "demo" : "official";
  const m = params.get("measure");
  const measure: Measure = (MEASURES as readonly string[]).includes(m ?? "") ? (m as Measure) : "budgeted";

  // Several changes in one tick (e.g. "clear filters") must compose, so build on the latest
  // params written here rather than on the last rendered ones.
  const latest = useRef(params);
  latest.current = params;
  const set = useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(latest.current);
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
      latest.current = next;
      setParams(next, { replace: true });
    },
    [setParams],
  );

  return { params, fy, dataset, measure, codes, set };
}

/** Query string carrying the shared selections to another funds page. */
export function carry(params: URLSearchParams, keys: string[] = ["fy", "dataset"]): string {
  const out = new URLSearchParams();
  for (const k of keys) {
    const v = params.get(k);
    if (v) out.set(k, v);
  }
  const s = out.toString();
  return s ? `?${s}` : "";
}
