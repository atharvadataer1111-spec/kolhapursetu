import clsx from "clsx";
import { Languages } from "lucide-react";
import { useLanguage, type Language } from "~/i18n/LanguageProvider";

const OPTIONS: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "mr", label: "मराठी" },
];

type Props = { tone?: "onOrange" | "onWhite"; className?: string };

/** A real language switch: changes every translated string and persists the choice. */
export function LanguageSwitch({ tone = "onOrange", className }: Props) {
  const { lang, setLang, t } = useLanguage();
  const onOrange = tone === "onOrange";

  return (
    <div role="group" aria-label={t.a11y.language} className={clsx("flex items-center gap-1.5", className)}>
      <Languages className={clsx("h-4 w-4 shrink-0", onOrange ? "text-white" : "text-brand-primary")} aria-hidden="true" />
      <div className={clsx("flex rounded-full p-0.5", onOrange ? "bg-black/15" : "bg-brand-light")}>
        {OPTIONS.map((opt) => {
          const active = lang === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              lang={opt.value}
              aria-pressed={active}
              onClick={() => setLang(opt.value)}
              className={clsx(
                "rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors duration-200 sm:text-sm",
                active
                  ? onOrange
                    ? "bg-white text-brand-strong shadow-sm"
                    : "bg-brand-strong text-white shadow-sm"
                  : onOrange
                    ? "text-white hover:bg-white/15"
                    : "text-brand-text hover:bg-white",
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
