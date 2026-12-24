"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { themes, type RenderTheme } from "./theme.js";

type State = { theme: RenderTheme; setTheme: (theme: RenderTheme) => void };
const ThemeContext = createContext<State | null>(null);

// Only descendants of this provider share a preference. A theme prop on
// an individual widget always wins and never updates the other widgets.
export function RenderThemeProvider({
  children,
  defaultTheme = "ketcher",
  storageKey,
}: {
  children: ReactNode;
  defaultTheme?: RenderTheme;
  storageKey?: string;
}) {
  const [theme, update] = useState(defaultTheme);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && Object.hasOwn(themes, saved)) update(saved as RenderTheme);
    } catch {
      /* Private browsing can disable storage. */
    }
  }, [storageKey]);
  function setTheme(next: RenderTheme) {
    update(next);
    if (storageKey)
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        /* In-memory only. */
      }
  }
  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useRenderTheme(theme?: RenderTheme) {
  const shared = useContext(ThemeContext);
  const [local, setTheme] = useState<RenderTheme>("ketcher");
  return theme
    ? { theme, setTheme: undefined }
    : (shared ?? { theme: local, setTheme });
}
