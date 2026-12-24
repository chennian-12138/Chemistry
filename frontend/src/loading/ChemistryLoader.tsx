"use client";

import { useLayoutEffect, useRef } from "react";
import { useI18n } from "@/src/i18n/language-provider";
import { animations, createChemistryRenderer, loadingSpeed } from "./chemistry";

export default function ChemistryLoader() {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const selection = useRef<(typeof animations)[number] | null>(null);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    // Pick once per mount, after hydration and before the browser paints.
    selection.current ??= animations[Math.floor(Math.random() * animations.length)];
    const animation = selection.current;
    svg.setAttribute("width", String(animation.size));
    svg.dataset.animation = animation.key;
    const draw = createChemistryRenderer(svg);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let seconds = 0;
    let previous = 0;

    function tick(now: number) {
      const elapsed = Math.max(0, Math.min((now - previous) / 1000, 0.1));
      previous = now;
      seconds = (seconds + elapsed * loadingSpeed) % animation.duration;
      draw(animation, seconds);
      frame = requestAnimationFrame(tick);
    }

    function updatePlayback() {
      cancelAnimationFrame(frame);
      if (document.hidden || reducedMotion.matches) return;
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    }

    draw(animation, 0);
    updatePlayback();
    document.addEventListener("visibilitychange", updatePlayback);
    reducedMotion.addEventListener("change", updatePlayback);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", updatePlayback);
      reducedMotion.removeEventListener("change", updatePlayback);
    };
  }, []);

  return (
    <div role="status" className="flex min-h-[60vh] w-full flex-1 items-center justify-center">
      <span className="sr-only">{t("common.loading")}</span>
      <svg
        ref={svgRef}
        aria-hidden="true"
        className="h-auto max-w-full"
        viewBox="0 0 560 340"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </div>
  );
}
