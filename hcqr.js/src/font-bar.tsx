import { useEffect, useRef, useState } from "react";
import {
  families,
  parseFontSize,
  sizes,
  type Typography,
} from "./typography.js";

export function FontBar({
  fonts,
  textTool,
  report,
}: {
  fonts: Typography;
  textTool: boolean;
  report: (err: unknown) => void;
}) {
  const [open, toggle] = useState(false);
  const [draft, edit] = useState<string | null>(null);
  const [invalid, warn] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const target = fonts.target(textTool);
  const { family, size } = fonts.read(target);
  const disabled = !target.newText && !target.objects.length;
  const known = families.some(([, value]) => value === family);
  useEffect(() => {
    if (!open) return;
    const close = (ev: PointerEvent) => {
      if (!ref.current?.contains(ev.target as Node)) toggle(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [open]);
  function apply(value: Parameters<Typography["change"]>[1]) {
    warn(false);
    try {
      fonts.change(target, value);
    } catch (err) {
      report(err);
    }
  }
  function commit() {
    if (draft === null) return;
    const n = parseFontSize(draft);
    if (n === undefined && draft.trim()) {
      warn(true);
      return;
    }
    if (n === undefined || String(n) !== size) apply({ fontSize: n });
    edit(null);
  }
  // Kekule normally dismisses its floating text editor on an outside
  // pointer event. A font choice belongs to the current edit.
  return (
    <div
      className="hq-fonts"
      ref={ref}
      onPointerDown={(ev) => ev.stopPropagation()}
      onMouseDown={(ev) => ev.stopPropagation()}
      onTouchStart={(ev) => ev.stopPropagation()}
      onKeyDown={(ev) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          edit(null);
          warn(false);
          toggle(false);
          ref.current
            ?.querySelector<HTMLButtonElement>(".hq-font-open")
            ?.focus();
        }
      }}
    >
      <button
        type="button"
        className="hq-btn hq-font-open"
        title="字体与字号"
        aria-label="字体与字号"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        Aa
      </button>
      <div
        className="hq-font-options"
        data-open={open || undefined}
        role="group"
        aria-label="文字格式"
      >
        <span className="hq-font-scope">{target.label}</span>
        <select
          disabled={disabled}
          aria-label="字体"
          title="字体"
          value={family ?? "-"}
          onChange={(ev) =>
            apply({ fontFamily: ev.currentTarget.value || undefined })
          }
        >
          <option value="">默认字体</option>
          {!family && (
            <option value="-" disabled>
              混合字体
            </option>
          )}
          {family && !known && <option value={family}>{family}</option>}
          {families.map(([label, value]) => (
            <option value={value} key={value} style={{ fontFamily: value }}>
              {label}
            </option>
          ))}
        </select>
        <div className="hq-font-size">
          <input
            disabled={disabled}
            aria-label="字号"
            title="字号（100% 时的像素数）"
            inputMode="decimal"
            value={draft ?? size}
            autoComplete="off"
            aria-invalid={invalid}
            onChange={(ev) => {
              warn(false);
              edit(ev.currentTarget.value);
            }}
            onFocus={(ev) => ev.currentTarget.select()}
            onBlur={() => {
              if (
                draft !== null &&
                draft.trim() &&
                parseFontSize(draft) === undefined
              ) {
                edit(null);
                warn(false);
              } else commit();
            }}
            onKeyDown={(ev) => {
              if (ev.nativeEvent.isComposing) return;
              if (ev.key === "Enter") {
                ev.preventDefault();
                ev.stopPropagation();
                commit();
                ev.currentTarget.select();
              } else if (ev.key === "Escape") {
                ev.preventDefault();
                ev.stopPropagation();
                edit(null);
                warn(false);
                ev.currentTarget.select();
              }
            }}
          />
          <select
            disabled={disabled}
            aria-label="预设字号"
            title="选择字号"
            value=""
            onChange={(ev) => {
              const raw = ev.target.value;
              edit(null);
              apply({ fontSize: raw === "auto" ? undefined : Number(raw) });
            }}
          >
            <option value="" hidden disabled>
              字号
            </option>
            <option value="auto">默认字号</option>
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          {invalid && <span role="alert">请输入 4 到 144 之间的字号</span>}
        </div>
        <button
          type="button"
          className="hq-btn hq-font-reset"
          aria-label="恢复默认字体和字号"
          title="恢复默认字体和字号"
          disabled={disabled}
          onClick={() => {
            edit(null);
            apply({ fontFamily: undefined, fontSize: undefined });
          }}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 5v5h5M5 9a8 8 0 1 1 0 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
