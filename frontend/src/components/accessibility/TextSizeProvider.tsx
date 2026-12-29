import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createStableContext } from "~/utils/stableContext";

/** Root font sizes (percent). Tailwind sizes are rem-based, so the whole UI scales. */
const STEPS = [87.5, 100, 112.5, 125] as const;
const DEFAULT_INDEX = 1;
const STORAGE_KEY = "ks-text-size";

type TextSizeContextValue = {
  canDecrease: boolean;
  canIncrease: boolean;
  isDefault: boolean;
  decrease: () => void;
  increase: () => void;
  reset: () => void;
};

const TextSizeContext = createStableContext<TextSizeContextValue | null>("textSize", null);

function readStoredIndex(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_INDEX; // Number(null) would be 0 (the smallest size)
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n < STEPS.length ? n : DEFAULT_INDEX;
  } catch {
    return DEFAULT_INDEX;
  }
}

export function TextSizeProvider({ children }: { children: ReactNode }) {
  const [index, setIndex] = useState(readStoredIndex);

  useEffect(() => {
    document.documentElement.style.fontSize = `${STEPS[index]}%`;
    try {
      localStorage.setItem(STORAGE_KEY, String(index));
    } catch {
      /* ignore */
    }
  }, [index]);

  const value = useMemo(
    () => ({
      canDecrease: index > 0,
      canIncrease: index < STEPS.length - 1,
      isDefault: index === DEFAULT_INDEX,
      decrease: () => setIndex((i) => Math.max(0, i - 1)),
      increase: () => setIndex((i) => Math.min(STEPS.length - 1, i + 1)),
      reset: () => setIndex(DEFAULT_INDEX),
    }),
    [index],
  );

  return <TextSizeContext.Provider value={value}>{children}</TextSizeContext.Provider>;
}

export function useTextSize() {
  const ctx = useContext(TextSizeContext);
  if (!ctx) throw new Error("useTextSize must be used inside <TextSizeProvider>");
  return ctx;
}
