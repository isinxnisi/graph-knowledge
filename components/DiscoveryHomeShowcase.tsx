"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useUiLocale } from "../lib/client/ui-locale";
import type { KnowledgeThemeSummary } from "../lib/domain/knowledge-theme-reader";
import { discoveryHomeLabels } from "../lib/i18n/discovery-home";
import Icon from "./Icon";
import { ThemeLink, type OpenTheme } from "./ThemeDiscovery";
import styles from "./DiscoveryHome.module.css";

export default function DiscoveryHomeShowcase({ example, pluto, popular, onTheme }: {
  example?: ReactNode;
  pluto?: KnowledgeThemeSummary;
  popular?: KnowledgeThemeSummary[];
  onTheme?: OpenTheme;
}) {
  const { locale } = useUiLocale();
  const labels = discoveryHomeLabels(locale);
  const themes = [pluto, ...(popular ?? []).filter(theme => theme.id !== pluto?.id).slice(0, 2)];
  const slides = example ? [{ id: "graph-example", content: example }] : [];
  if (onTheme) for (const theme of themes) {
    if (theme) slides.push({ id: theme.id, content: <ThemeLink theme={theme} onOpen={onTheme} appearance="showcase" /> });
  }
  const [selected, setSelected] = useState<string>();
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    if (!window.matchMedia) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(preference.matches);
    sync();
    preference.addEventListener("change", sync);
    return () => preference.removeEventListener("change", sync);
  }, []);

  const current = Math.max(0, slides.findIndex(slide => slide.id === selected));
  const next = slides[(current + 1) % slides.length]?.id;
  const rotating = slides.length > 1 && !paused && !hovered && !focused && !reducedMotion;
  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setSelected(next);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [rotating, next]);

  if (slides.length < 2) return slides[0]?.content ?? null;
  function move(step: number) {
    setPaused(true);
    setSelected(slides[(current + step + slides.length) % slides.length].id);
  }
  return <div className={styles.showcase} role="region" aria-label={labels.showcase} data-testid="home-showcase"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    }}>
    <div className={styles.showcaseSlides} aria-live={rotating ? "off" : "polite"}>
      {slides.map((slide, index) => <div key={slide.id} className={styles.showcaseSlide}
        inert={index !== current} aria-hidden={index !== current || undefined}>
        {slide.content}
      </div>)}
    </div>
    <div className={styles.showcaseControls}>
      {!reducedMotion && <button type="button" onClick={() => setPaused(value => !value)}>
        {paused ? labels.resumeShowcase : labels.pauseShowcase}
      </button>}
      <button type="button" aria-label={labels.previousSlide} onClick={() => move(-1)}><Icon name="chevron" /></button>
      <span aria-label={labels.slidePosition(current + 1, slides.length)}>{current + 1} / {slides.length}</span>
      <button type="button" aria-label={labels.nextSlide} onClick={() => move(1)}><Icon name="chevron" /></button>
    </div>
  </div>;
}
