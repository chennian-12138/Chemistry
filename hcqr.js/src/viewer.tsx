"use client";
import { useRenderTheme } from "./render/provider.js";
import { scaleOf, type RenderTheme } from "./render/theme.js";

import {
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { RenderStyle } from "./render/index.js";
import { viewerPixelRatio } from "./render/resolution.js";
import { readStructure } from "./document.js";
import { ViewerEditor } from "./viewer-editor.js";
import { ViewerToolbar } from "./viewer-toolbar.js";
import { loadKekule } from "./kekule-runtime.js";
import type { KcjRecord } from "./kcj-normalize.js";

export type { KcjRecord };

export interface ViewerProps {
  theme?: RenderTheme;
  /** Preferred pixels per CSS pixel, subject to the canvas size budget. */
  pixelRatio?: 1 | 2 | 3;
  /** Start the native viewer once it approaches the viewport. */
  lazy?: boolean;
  value?: string | KcjRecord;
  onChange?: (value: string) => void;
  className?: string;
  enableEdit?: boolean;
  /** Open the host editor instead of the bundled dialog. Requires enableEdit. */
  onEdit?: () => void;
  /** Extra buttons for actions owned by the host document. */
  toolbarActions?: ReactNode;
  enableToolbar?: boolean;
  autoSize?: boolean;
  ariaLabel?: string;
  onReady?: (viewer: any) => void;
  onError?: (error: unknown) => void;
}

export interface ViewerRef {
  getViewer: () => any;
  getChemObj: () => any;
  getRender: () => any;
  redraw: () => void;
}

const MIN_HEIGHT = 80;
const PADDING = 12;

const Viewer = forwardRef<ViewerRef, ViewerProps>(
  (
    {
      value,
      theme: requestedTheme,
      pixelRatio,
      lazy = false,
      className,
      enableEdit = false,
      onEdit,
      toolbarActions,
      enableToolbar = true,
      autoSize = false,
      ariaLabel = "Chemical structure",
      onChange,
      onError,
      onReady,
    },
    ref,
  ) => {
    const { theme } = useRenderTheme(requestedTheme);
    const scale = scaleOf(theme);
    const latestTheme = useRef(theme);
    const requestedRatio = useRef(pixelRatio);
    const renderStyle = useRef<RenderStyle | null>(null);
    const root = useRef<HTMLDivElement>(null);
    const host = useRef<HTMLDivElement>(null);
    const viewer = useRef<any>(null);
    const callbacks = useRef({ onChange, onError, onReady });
    const [failed, setFailed] = useState(false);
    const [ready, setReady] = useState(false);
    const [zoom, setZoom] = useState(1);
    const [fullscreen, setFullscreen] = useState(false);
    const [editOpen, setEditOpen] = useState(false);
    const fitRef = useRef<((force?: boolean) => void) | null>(null);
    useLayoutEffect(() => {
      requestedRatio.current = pixelRatio;
      fitRef.current?.();
    }, [pixelRatio]);
    useLayoutEffect(() => {
      latestTheme.current = theme;
      const style = renderStyle.current;
      if (style && style.theme !== theme) {
        style.switch(theme);
        fitRef.current?.(true);
      }
    }, [theme]);
    const source =
      typeof value === "string" ? value : value ? JSON.stringify(value) : "";

    const [edit, setEdit] = useState<{ source: string; data: string }>();
    const raw = edit?.source === source ? edit.data : source;
    useEffect(() => {
      setEdit(undefined);
    }, [source]);
    useEffect(() => {
      callbacks.current = { onChange, onError, onReady };
    }, [onChange, onError, onReady]);

    useEffect(() => {
      const element = root.current!;
      const changed = () => {
        setFullscreen(document.fullscreenElement === element);
        fitRef.current?.(true);
      };
      element.addEventListener("fullscreenchange", changed);
      return () => element.removeEventListener("fullscreenchange", changed);
    }, []);

    async function toggleFullscreen() {
      try {
        if (document.fullscreenElement === root.current)
          await document.exitFullscreen();
        else await root.current?.requestFullscreen();
      } catch (error) {
        callbacks.current.onError?.(error);
      }
    }

    useImperativeHandle(
      ref,
      () => ({
        getViewer: () => viewer.current,
        getChemObj: () => viewer.current?.getChemObj() ?? null,
        getRender: () => viewer.current?.getPainter() ?? null,
        redraw: () => viewer.current?.repaint(),
      }),
      [],
    );

    useEffect(() => {
      const container = host.current!;
      let disposed = false;
      let widget: any;
      let object: any;
      let observer: ResizeObserver | undefined;
      let visibility: IntersectionObserver | undefined;
      let resolution: MediaQueryList | undefined;
      let frame = 0;
      let lastWidth = 0;
      let lastHeight = 0;
      let syncZoom: (() => void) | undefined;
      setFailed(false);
      setReady(false);
      setZoom(1);
      fitRef.current = null;
      if (autoSize) container.style.height = MIN_HEIGHT + "px";
      if (!raw.trim()) return;

      function fail(error: unknown) {
        if (disposed) return;
        setFailed(true);
        callbacks.current.onError?.(error);
        console.error("[hcqr.js] Viewer", error);
      }

      // A display change can leave the CSS box unchanged. Re-arm the
      // query for the new DPR so subsequent changes are also observed.
      function watchResolution() {
        if (disposed) return;
        resolution?.removeEventListener("change", watchResolution);
        resolution = window.matchMedia(
          `(resolution: ${window.devicePixelRatio}dppx)`,
        );
        resolution.addEventListener("change", watchResolution);
        fit();
      }

      function setResolution(width: number, height: number) {
        const ratio = viewerPixelRatio(
          width,
          height,
          window.devicePixelRatio,
          requestedRatio.current,
        );
        // Kekule owns both layers and the screen <-> drawing transforms.
        // Each Viewer has its own environment, independent of Composer.
        const env = widget.getDisplayerEnvironmentConfigs();
        if (env.getOverSamplingRatio() === ratio) return false;
        env.setAntialiasBlurRatio(0);
        env.setOverSamplingRatio(ratio);
        env.setAntialias(ratio > 1);
        return true;
      }

      function fit(force = false) {
        const expanded = document.fullscreenElement === container.parentElement;
        const contentHeight = autoSize && !expanded;
        const width = container.clientWidth;
        let height = container.clientHeight;
        if (disposed || !widget || width < 2 || (!contentHeight && height < 2))
          return;
        try {
          const changed = setResolution(width, height);
          if (
            !force &&
            width === lastWidth &&
            (contentHeight || height === lastHeight)
          ) {
            // Reallocate at the new density without resetting pan or zoom.
            if (changed) widget.refitDrawContext();
            return;
          }
          // Atom centres alone exclude subscripts, wide labels and the tips
          // of curved arrows. Measure the native render at 1:1, then centre
          // the recorded ink rather than the original document's page.
          const scale = renderStyle.current!.scale;
          widget.zoomTo(scale, true);
          widget.setDimension(width, height);
          widget.resized();
          widget.setBaseCoordOffset(null);
          const context = widget.getDrawContext();
          const bounds = widget
            .getBoundInfoRecorder()
            ?.getContainerBox(context);
          if (bounds) {
            const bridge = widget.getDrawBridge();
            const from = bridge.transformContextCoordToScreen(context, {
              x: bounds.x1,
              y: bounds.y1,
            });
            const to = bridge.transformContextCoordToScreen(context, {
              x: bounds.x2,
              y: bounds.y2,
            });
            const ratio = Math.min(
              expanded ? 4 : 1,
              Math.max(1, width - 2 * PADDING) / Math.max(1, to.x - from.x),
              contentHeight
                ? 1
                : Math.max(1, height - 2 * PADDING) /
                    Math.max(1, to.y - from.y),
            );
            const offset = {
              x: ((width - from.x - to.x) * ratio) / 2,
              y: ((height - from.y - to.y) * ratio) / 2,
            };
            if (contentHeight) {
              const size = Math.ceil((to.y - from.y) * ratio + 2 * PADDING);
              height = Number.isFinite(size)
                ? Math.max(MIN_HEIGHT, size)
                : MIN_HEIGHT;
              container.style.height = height + "px";
              setResolution(width, height);
              widget.setDimension(width, height);
              widget.resized();
            }
            widget.zoomTo(ratio * scale, true);
            widget.setBaseCoordOffset(offset);
          }
          lastWidth = width;
          lastHeight = height;
          syncZoom?.();
        } catch (error) {
          fail(error);
        }
      }

      async function mount() {
        const K = await loadKekule();
        if (disposed) return;
        const entry = await readStructure(K, raw);
        object = entry.object;
        if (disposed) {
          object?.finalize?.();
          return;
        }
        if (raw.trim() && !object)
          throw new Error("Invalid chemical structure");
        // The widget owns and finalizes this element. React owns its parent.
        const element = container.appendChild(document.createElement("div"));
        widget = new K.ChemWidget.Viewer(element);
        widget
          .setEnableToolbar(false)
          .setEnableEdit(false)
          .setEnableDirectInteraction(true)
          .setEnableTouchInteraction(true)
          .setPadding(PADDING)
          .setAutofit(false)
          .setAutoShrink(false);
        const style = new RenderStyle(K, widget, latestTheme.current);
        renderStyle.current = style;
        widget.setChemObj(object);
        viewer.current = widget;
        fitRef.current = fit;
        syncZoom = () => {
          if (disposed || !widget) return;
          const current = Number(widget.getCurrZoom?.()) / style.scale;
          if (Number.isFinite(current)) {
            setZoom((previous) =>
              Math.abs(previous - current) < 1e-4 ? previous : current,
            );
          }
        };
        widget.on?.("repaint", syncZoom);
        watchResolution();
        setReady(true);
        if (typeof ResizeObserver !== "undefined")
          observer = new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => fit());
          });
        observer?.observe(container);
        callbacks.current.onReady?.(widget);
      }

      if (lazy && typeof IntersectionObserver !== "undefined") {
        visibility = new IntersectionObserver(
          (entries) => {
            if (
              disposed ||
              !visibility ||
              !entries.some((entry) => entry.isIntersecting)
            )
              return;
            visibility.disconnect();
            visibility = undefined;
            void mount().catch(fail);
          },
          { rootMargin: "320px" },
        );
        visibility.observe(container);
      } else void mount().catch(fail);
      return () => {
        disposed = true;
        cancelAnimationFrame(frame);
        observer?.disconnect();
        visibility?.disconnect();
        resolution?.removeEventListener("change", watchResolution);
        renderStyle.current = null;
        fitRef.current = null;
        if (syncZoom) widget?.off?.("repaint", syncZoom);
        viewer.current = null;
        widget?.finalize();
        object?.finalize?.();
        container.replaceChildren();
      };
    }, [raw, autoSize, lazy]);

    // ready only becomes true after the browser widget is mounted.
    const canFullscreen = fullscreen || (ready && document.fullscreenEnabled);
    const showToolbar =
      fullscreen ||
      (enableToolbar &&
        (enableEdit || toolbarActions || (Boolean(raw.trim()) && !failed)));
    const fitView = () => fitRef.current?.(true);
    // External dialogs render outside the fullscreen element. Keep host
    // actions in the document and use fullscreen solely for inspection.
    const editAction =
      enableEdit && !fullscreen
        ? (onEdit ?? (() => setEditOpen(true)))
        : undefined;
    const zoomTo = useCallback(
      (ratio: number) => {
        const active = viewer.current;
        if (!active) return;
        // Kekule stores the displacement from the viewport centre in screen
        // pixels. Scale that offset as well to keep the same point in view.
        const offset = active.getBaseCoordOffset();
        const factor = (ratio * scale) / active.getCurrZoom();
        active.zoomTo(ratio * scale, true);
        active.setBaseCoordOffset(
          offset ? { x: offset.x * factor, y: offset.y * factor } : null,
        );
      },
      [scale],
    );

    return (
      <div
        ref={root}
        data-theme={theme}
        className={className ? `hc-viewer-root ${className}` : "hc-viewer-root"}
        data-auto-size={autoSize || undefined}
        style={{ height: autoSize ? undefined : "100%" }}
      >
        {showToolbar && (
          <ViewerToolbar
            zoom={zoom}
            disabled={!ready || failed}
            onFit={fitView}
            onEdit={editAction}
            actions={fullscreen ? null : toolbarActions}
            onZoom={zoomTo}
            fullscreen={fullscreen}
            onFullscreen={canFullscreen ? toggleFullscreen : undefined}
          />
        )}
        <div
          ref={host}
          className="hc-viewer"
          role="group"
          aria-label={ariaLabel}
          style={{ height: autoSize ? MIN_HEIGHT : undefined }}
          onDoubleClickCapture={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (editAction) editAction();
            else fitView();
          }}
        />
        {enableEdit && editOpen && (
          <ViewerEditor
            theme={requestedTheme}
            value={raw}
            onClose={() => setEditOpen(false)}
            onSave={(data) => {
              setEdit({ source, data });
              callbacks.current.onChange?.(data);
            }}
          />
        )}
        {failed && (
          <div className="hc-viewer-error" role="alert">
            无法显示化学结构
          </div>
        )}
      </div>
    );
  },
);

Viewer.displayName = "Viewer";
export { Viewer };
export default Viewer;
