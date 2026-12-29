import clsx from "clsx";
import { useLanguage } from "~/i18n/LanguageProvider";
import { useTextSize } from "./TextSizeProvider";

type Props = { tone?: "onOrange" | "onWhite"; className?: string };

export function TextSizeControls({ tone = "onOrange", className }: Props) {
  const { t } = useLanguage();
  const { canDecrease, canIncrease, isDefault, decrease, increase, reset } = useTextSize();
  const onOrange = tone === "onOrange";

  const btn = clsx(
    "grid h-7 min-w-7 place-items-center rounded-md px-1 font-semibold leading-none transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40",
    onOrange ? "text-white hover:bg-white/15" : "text-brand-text hover:bg-brand-light border border-brand-border",
  );

  return (
    <div role="group" aria-label={t.a11y.textSize} className={clsx("flex items-center gap-1", className)}>
      <button type="button" className={clsx(btn, "text-xs")} onClick={decrease} disabled={!canDecrease} aria-label={t.a11y.decrease} title={t.a11y.decrease}>
        A−
      </button>
      <button type="button" className={clsx(btn, "text-sm")} onClick={reset} aria-pressed={isDefault} aria-label={t.a11y.reset} title={t.a11y.reset}>
        A
      </button>
      <button type="button" className={clsx(btn, "text-base")} onClick={increase} disabled={!canIncrease} aria-label={t.a11y.increase} title={t.a11y.increase}>
        A+
      </button>
    </div>
  );
}
