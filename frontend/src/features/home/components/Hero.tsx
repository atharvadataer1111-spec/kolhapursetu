import { Link } from "react-router-dom";
import { ArrowRight, LayoutGrid, Lock, Megaphone, MessageSquareWarning, ShieldCheck } from "lucide-react";
import { useAuth } from "~/features/auth/AuthProvider";
import { useLanguage } from "~/i18n/LanguageProvider";

const HERO_IMAGE = {
  desktop: "/assets/images/hero/rankala-mandap-1920.webp",
  mobile: "/assets/images/hero/rankala-mandap-1024.webp",
};

export function Hero() {
  const { t } = useLanguage();
  const { user } = useAuth();

  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-brand-ink text-white">
      {/* Local, licensed photograph (see /photo-credits). */}
      <picture>
        <source media="(min-width: 768px)" srcSet={HERO_IMAGE.desktop} />
        <img
          src={HERO_IMAGE.mobile}
          alt={t.hero.imageAlt}
          width={1024}
          height={768}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[68%_center]"
        />
      </picture>

      {/*
        Overlays, bottom to top: the orange glow is painted FIRST so the dark readability wash
        always sits between the photo and the text (measured: all hero text ≥ 4.5:1 against the
        brightest pixel behind it). Mobile text spans the full width, so its base wash is stronger.
      */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-brand-deep/55 via-brand-deep/5 to-transparent" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-brand-ink/50 md:bg-transparent" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-brand-ink/90 via-brand-ink/70 to-brand-ink/10" />

      <div className="container-page flex min-h-[540px] items-center py-16 sm:py-20 md:min-h-[600px] lg:min-h-[640px] lg:py-24">
        <div className="max-w-3xl animate-fade-up">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-brand-ink/50 px-3.5 py-1.5 text-xs font-medium backdrop-blur-sm sm:text-sm">
            <span className="h-2 w-2 rounded-full bg-brand-primary" aria-hidden="true" />
            {t.hero.eyebrow}
          </p>

          <h1 id="hero-title" className="mt-5 max-w-2xl text-4xl font-extrabold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            {t.hero.title}
          </h1>

          <p className="mt-5 border-l-4 border-brand-primary pl-4 text-xl font-semibold text-brand-light sm:text-2xl">
            {t.hero.tagline}
          </p>

          <p className="mt-5 max-w-xl text-base text-white sm:text-lg">{t.hero.description}</p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {/* Router link (not a bare #anchor): ScrollRestoration then scrolls to the hash target
                instead of treating the hash change as a back/forward and resetting scroll. */}
            <Link
              to="#services"
              className="group inline-flex items-center justify-center gap-2 rounded-xl bg-brand-strong px-6 py-3.5 font-semibold text-white shadow-lg shadow-black/20 transition-colors duration-200 hover:bg-brand-strong-hover"
            >
              <LayoutGrid className="h-5 w-5" aria-hidden="true" />
              {t.hero.ctaServices}
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
            </Link>
            <Link
              to="/grievances"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-3.5 font-semibold text-brand-strong shadow-lg shadow-black/10 transition-colors duration-200 hover:bg-brand-light"
            >
              <MessageSquareWarning className="h-5 w-5" aria-hidden="true" />
              {t.hero.ctaComplaint}
              {!user && <Lock className="h-3.5 w-3.5 opacity-70" aria-label={t.services.loginRequired} />}
            </Link>
            <Link
              to="/notices"
              className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-white/80 px-6 py-3 font-semibold text-white transition-colors duration-200 hover:bg-white/10"
            >
              <Megaphone className="h-5 w-5" aria-hidden="true" />
              {t.hero.ctaNotices}
            </Link>
          </div>

          <p className="mt-6 flex items-start gap-2 text-sm text-white">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
            {t.hero.accessNote}
          </p>
        </div>
      </div>

      {/* Dark backing chip keeps the small credit readable over any part of the photo. */}
      <p className="absolute bottom-3 right-3 max-w-[calc(100%-1.5rem)] rounded-md bg-brand-ink/90 px-2 py-1 text-right text-[11px] leading-snug text-white">
        {t.hero.photoCaption} ·{" "}
        <Link to="/photo-credits" className="underline decoration-white/60 underline-offset-2 hover:decoration-white">
          {t.hero.photoCredit}
        </Link>
      </p>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 bg-brand-primary" />
    </section>
  );
}
