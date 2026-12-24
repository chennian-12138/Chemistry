// Adapted from Ketcher React ToolbarGroupItem and IconButton (EPAM Systems,
// Apache-2.0). Bind only view props, never a Redux store or a chemical graph.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { icons, type IconName } from "./ketcher/icons.js";

export interface ButtonProps {
  label: string;
  icon?: IconName;
  children?: ReactNode;
  run: () => void;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
}
export function Button({
  label,
  icon,
  children,
  run,
  active,
  disabled,
  shortcut,
}: ButtonProps) {
  return (
    <button
      type="button"
      className="hq-btn"
      aria-label={label}
      title={label + (shortcut ? " (" + shortcut + ")" : "")}
      aria-pressed={active}
      disabled={disabled}
      onClick={run}
    >
      {children ?? (icon && icons[icon])}
    </button>
  );
}

// Render menus outside scrolling strips, within the owning editor so they
// also work in a dialog, CSS fullscreen and multi-editor forms.
export function Split({
  label,
  face,
  children,
  vertical = false,
}: {
  label: string;
  face: ButtonProps;
  children: ReactNode;
  vertical?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const open = () => {
    const el = ref.current!;
    const rect = el.getBoundingClientRect();
    const root = el.closest(".hq-root")!.getBoundingClientRect();
    const x = vertical ? rect.left - root.left : rect.right - root.left + 6;
    const y = vertical
      ? el.closest(".hq-top")!.getBoundingClientRect().bottom - root.top + 4
      : rect.top - root.top - 2;
    setPos({
      x: Math.max(4, Math.min(x, root.width - (vertical ? 173 : 82))),
      y,
    });
  };
  useEffect(() => clear, []);
  useEffect(() => {
    if (!pos) return;
    const owner = ref.current!;
    const menu = owner.querySelector<HTMLElement>(".hq-menu")!;
    const root = owner.closest(".hq-root")!;
    const y = Math.max(
      4,
      Math.min(pos.y, root.clientHeight - menu.offsetHeight - 5),
    );
    menu.style.top = y + "px";
    const close = () => setPos(null);
    const outside = (ev: Event) => {
      if (!owner.contains(ev.target as Node)) close();
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        ev.preventDefault();
        close();
        owner.querySelector<HTMLButtonElement>(".hq-more")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    const strip = owner.closest(".hq-scroll");
    strip?.addEventListener("scroll", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
      strip?.removeEventListener("scroll", close);
    };
  }, [pos]);
  return (
    <div
      className="hq-split"
      data-open={!!pos || undefined}
      onPointerDown={(ev) => {
        held.current = false;
        clear();
        if (
          ev.button === 0 &&
          (ev.target as Element).closest(".hq-btn") &&
          !pos
        ) {
          timer.current = setTimeout(() => {
            held.current = true;
            open();
          }, 380);
        }
      }}
      onPointerCancel={clear}
      onPointerUp={clear}
      onPointerLeave={clear}
      onKeyDown={(ev) => {
        if (!ev.key.startsWith("Arrow")) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (!pos) {
          open();
          requestAnimationFrame(() =>
            ref.current
              ?.querySelector<HTMLButtonElement>(".hq-menu button:enabled")
              ?.focus(),
          );
          return;
        }
        const nodes = Array.from(
          ref.current!.querySelectorAll<HTMLButtonElement>(
            ".hq-menu button:enabled",
          ),
        );
        const i = nodes.indexOf(document.activeElement as HTMLButtonElement);
        nodes[
          (i +
            (["ArrowUp", "ArrowLeft"].includes(ev.key) ? -1 : 1) +
            nodes.length) %
            nodes.length
        ]?.focus();
      }}
      ref={ref}
    >
      <Button
        {...face}
        run={() => {
          if (held.current) {
            held.current = false;
            return;
          }
          if (pos) setPos(null);
          else if (face.active && !vertical) open();
          else face.run();
        }}
      />
      <button
        type="button"
        className="hq-more"
        title={label}
        aria-label={label}
        aria-expanded={!!pos}
        onClick={() => (pos ? setPos(null) : open())}
      />
      {pos && (
        <div
          className="hq-menu"
          role="group"
          aria-label={label}
          data-vertical={vertical || undefined}
          style={{
            left: pos.x,
            top: pos.y,
            maxWidth: "calc(100% - " + (pos.x + (vertical ? 5 : 53)) + "px)",
          }}
          onClick={() => setPos(null)}
        >
          {children}
        </div>
      )}
    </div>
  );
}
