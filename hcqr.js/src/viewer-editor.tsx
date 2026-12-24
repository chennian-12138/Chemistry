import type { RenderTheme } from "./render/theme.js";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { Composer, type ComposerRef } from "./composer.js";

/**
 * Structure dialog opened from the Viewer toolbar or by double-clicking the
 * structure. The Viewer renders the trigger, so this component is mounted only
 * while the dialog is open.
 */
export function ViewerEditor({
  value,
  theme,
  onSave,
  onClose,
}: {
  value: string;
  theme?: RenderTheme;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<ComposerRef>(null);

  useEffect(() => {
    // Kekule places its native text, atom and configuration widgets in
    // document.body. A modal HTML dialog would make those widgets inert.
    const target = dialog.current!;
    const previous = document.activeElement as HTMLElement | null;
    target.show();
    target.focus();
    return () => {
      previous?.focus?.();
    };
  }, []);

  async function save() {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const next = await editor.current?.flush();
      if (dialog.current?.open && next) onSave(next);
      dialog.current?.close();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className="hc-viewer-overlay"
      onClick={(event) => event.stopPropagation()}
    >
      <dialog
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !saving && !event.defaultPrevented) {
            event.stopPropagation();
            dialog.current?.close();
          }
        }}
        ref={dialog}
        className="hc-viewer-dialog"
        aria-label="编辑结构"
        onClose={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        onClick={(event) => event.stopPropagation()}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <header className="hc-viewer-dialog-header">
          <h2 className="hc-viewer-dialog-title">编辑结构</h2>
          <button
            type="button"
            aria-label="关闭"
            className="hc-viewer-tool"
            disabled={saving}
            onClick={() => dialog.current?.close()}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>
        <div className="hc-viewer-dialog-body">
          <Composer theme={theme} ref={editor} value={value} />
        </div>
        <footer className="hc-viewer-dialog-footer">
          {failed && (
            <span role="alert" className="hc-viewer-dialog-error">
              保存失败，请检查画布后重试
            </span>
          )}
          <button
            type="button"
            className="hc-viewer-button"
            disabled={saving}
            onClick={() => dialog.current?.close()}
          >
            取消
          </button>
          <button
            type="button"
            className="hc-viewer-button hc-viewer-button--primary"
            disabled={saving}
            onClick={save}
          >
            保存
          </button>
        </footer>
      </dialog>
    </div>,
    document.body,
  );
}
