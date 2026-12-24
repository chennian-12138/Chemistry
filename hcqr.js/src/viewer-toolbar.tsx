"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { nextZoom, parseZoom } from "./viewer-zoom.js";

interface ViewerToolbarProps {
  zoom: number;
  disabled: boolean;
  onZoom: (zoom: number) => void;
  onFit: () => void;
  onEdit?: () => void;
  actions?: ReactNode;
  fullscreen: boolean;
  onFullscreen?: () => void;
}

function EditIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M11.796 7.26456L10.7355 6.20406L3.75 13.1896V14.2501H4.8105L11.796 7.26456ZM12.8565 6.20406L13.917 5.14356L12.8565 4.08306L11.796 5.14356L12.8565 6.20406ZM5.4315 15.7501H2.25V12.5678L12.3263 2.49156C12.4669 2.35096 12.6576 2.27197 12.8565 2.27197C13.0554 2.27197 13.2461 2.35096 13.3868 2.49156L15.5085 4.61331C15.6491 4.75396 15.7281 4.94469 15.7281 5.14356C15.7281 5.34244 15.6491 5.53317 15.5085 5.67381L5.43225 15.7501H5.4315Z"
        fill="currentColor"
      />
    </svg>
  );
}

// Fullscreen and chevron geometry from the bundled Ketcher icon set
// (EPAM Systems, Apache-2.0). Keep the lightweight viewer independent of the editor bundle.
function FullscreenIcon({ exit }: { exit: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {[0, 90, 180, 270].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 12 12)`}
          d={
            exit
              ? "M5 10H10V5H8.5V7.5L4.75 3.75L3.75 4.875L7.4375 8.5H5Z"
              : "M8.75 3.75H3.75V8.75H5.25V6.3125L9 10.0625L10 8.9375L6.3125 5.25H8.75Z"
          }
        />
      ))}
    </svg>
  );
}

function FitIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      aria-hidden="true"
    >
      <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />
      <path d="M12 7.6l3.8 2.2v4.4L12 16.4l-3.8-2.2V9.8Z" />
    </svg>
  );
}

type ZoomProps = Pick<
  ViewerToolbarProps,
  "zoom" | "onZoom" | "onFit" | "disabled"
>;

export function ZoomSelector({ zoom, onZoom, onFit, disabled }: ZoomProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const display = Math.round(zoom * 100) + "%";
  const out = nextZoom(zoom, -1);
  const into = nextZoom(zoom, 1);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  // A preview frequently lives in an overflow-hidden card or a scrollable
  // dialog. The native popover stays in that focus scope and above the clip.
  useLayoutEffect(() => {
    if (!open) return;
    const menu = panel.current!;
    const anchor = trigger.current!;
    const input = field.current!;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const { offsetWidth: w, offsetHeight: h } = menu;
      const left = Math.max(
        6,
        Math.min(rect.right - w, window.innerWidth - w - 6),
      );
      const below = rect.bottom + 4;
      const top =
        below + h + 6 <= window.innerHeight
          ? below
          : Math.max(6, rect.top - h - 4);
      menu.style.left = left + "px";
      menu.style.top = top + "px";
    };
    const dismiss = (e: Event) => {
      if (menu.contains(e.target as Node) || anchor.contains(e.target as Node))
        return;
      const edited = field.current;
      if (edited && edited.value !== edited.defaultValue) {
        const value = parseZoom(edited.value);
        if (value !== undefined) onZoom(value);
        edited.value = edited.defaultValue;
      }
      setOpen(false);
    };
    menu.showPopover?.();
    position();
    if (!window.matchMedia("(pointer: coarse)").matches) {
      input.focus({ preventScroll: true });
      input.select();
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      menu.hidePopover?.();
    };
  }, [open, onZoom]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  return (
    <div
      className="hc-viewer-selector"
      onKeyDown={(e) => {
        if (!open) return;
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <button
        type="button"
        className="hc-viewer-tool hc-viewer-zoom"
        ref={trigger}
        aria-label={`缩放比例 ${display}`}
        title="缩放比例"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <span>{display}</span>
        <svg viewBox="0 0 48 48" aria-hidden="true" fill="currentColor">
          <path d="M24 33.23 9.78 19.01l2.83-2.83L24 27.57l11.39-11.39 2.83 2.83Z" />
        </svg>
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          className="hc-viewer-zoom-panel"
          popover="manual"
          role="group"
          aria-label="缩放选项"
        >
          <input
            key={display}
            ref={field}
            aria-label="输入缩放百分比"
            inputMode="numeric"
            defaultValue={display}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing)
                return;
              event.preventDefault();
              const value = parseZoom(event.currentTarget.value);
              if (value === undefined) {
                event.currentTarget.value = display;
                event.currentTarget.select();
                return;
              }
              if (event.currentTarget.value !== display) onZoom(value);
              close();
            }}
          />
          <button
            type="button"
            disabled={!out}
            onClick={() => out && onZoom(out)}
          >
            缩小<span aria-hidden="true">−</span>
          </button>
          <button
            type="button"
            disabled={!into}
            onClick={() => into && onZoom(into)}
          >
            放大<span aria-hidden="true">+</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onZoom(1);
              close();
            }}
          >
            实际大小<span>100%</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onFit();
              close();
            }}
          >
            适应窗口
            <FitIcon />
          </button>
        </div>
      )}
    </div>
  );
}

export function ViewerToolbar({
  zoom,
  disabled,
  onZoom,
  onFit,
  onEdit,
  actions,
  fullscreen,
  onFullscreen,
}: ViewerToolbarProps) {
  const label = fullscreen ? "退出全屏" : "全屏";
  return (
    <div
      className="hc-viewer-toolbar"
      role="toolbar"
      aria-label="结构视图控制"
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:enabled",
          ),
        ).filter((button) => button.offsetWidth > 0);
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        event.stopPropagation();
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        buttons[(index + direction + buttons.length) % buttons.length].focus();
      }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {(onEdit || actions) && (
        <div className="hc-viewer-actions">
          {onEdit && (
            <button
              type="button"
              className="hc-viewer-tool"
              title="编辑结构"
              aria-label="编辑结构"
              onClick={onEdit}
            >
              <EditIcon />
            </button>
          )}
          {actions}
        </div>
      )}
      <div className="hc-viewer-controls">
        <button
          type="button"
          className="hc-viewer-tool hc-viewer-fit"
          title="适应窗口"
          aria-label="适应窗口"
          onClick={onFit}
          disabled={disabled}
        >
          <FitIcon />
        </button>
        {onFullscreen && (
          <button
            type="button"
            className="hc-viewer-tool hc-viewer-fullscreen"
            title={label}
            aria-label={label}
            onClick={onFullscreen}
            disabled={disabled && !fullscreen}
          >
            <FullscreenIcon exit={fullscreen} />
          </button>
        )}
        <span className="hc-viewer-toolbar-divider" aria-hidden="true" />
        <ZoomSelector
          zoom={zoom}
          onFit={onFit}
          onZoom={onZoom}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
