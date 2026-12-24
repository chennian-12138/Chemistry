import { viewerPixelRatio } from "./resolution.js";

type Layer = {
  width: number;
  height: number;
  x: number;
  y: number;
  ratio: number;
};

// The native page and recorder stay in CSS pixels. Its three canvases cover
// the visible part and a scroll margin, even on an extremely large KCJ page.
// Only the bridges created by this editor are adapted.
export function installPaper(editor: any, preferred?: 1 | 2 | 3) {
  const viewport = editor.getEditClientElem().parentElement as HTMLElement;
  const layers = new Map<CanvasRenderingContext2D, Layer>();
  const bridges = new Set([
    editor.getObjDrawBridge(),
    editor.getUiDrawBridge(),
  ]);
  for (const ctx of [
    editor.getObjContext(),
    editor.getOperContext(),
    editor.getUiContext(),
  ]) {
    if (ctx?.canvas)
      layers.set(ctx, {
        width: ctx.canvas.width,
        height: ctx.canvas.height,
        x: 0,
        y: 0,
        ratio: 1,
      });
  }
  function position(
    ctx: CanvasRenderingContext2D,
    layer: Layer,
    force = false,
  ) {
    const { width, height } = layer;
    const {
      clientWidth: w,
      clientHeight: h,
      scrollLeft: left,
      scrollTop: top,
    } = viewport;
    // Reduce overscan first if it alone would force a lower density.
    const limit = viewerPixelRatio(
      Math.min(width, w),
      Math.min(height, h),
      window.devicePixelRatio,
      preferred,
    );
    const pad =
      viewerPixelRatio(
        Math.min(width, w + 192),
        Math.min(height, h + 192),
        window.devicePixelRatio,
        preferred,
      ) < limit
        ? 0
        : 96;
    const sw = Math.max(1, Math.min(width, w + 2 * pad));
    const sh = Math.max(1, Math.min(height, h + 2 * pad));
    const ratio = viewerPixelRatio(sw, sh, window.devicePixelRatio, preferred);
    const x = Math.max(0, Math.min(width - sw, Math.round(left) - pad));
    const y = Math.max(0, Math.min(height - sh, Math.round(top) - pad));
    const el = ctx.canvas;
    if (
      !force &&
      layer.ratio === ratio &&
      el.width === sw * ratio &&
      el.height === sh * ratio &&
      left >= layer.x &&
      top >= layer.y &&
      Math.min(width, left + w) <= layer.x + sw &&
      Math.min(height, top + h) <= layer.y + sh
    )
      return false;
    Object.assign(layer, { x, y, ratio });
    if (el.width !== sw * ratio) el.width = sw * ratio;
    if (el.height !== sh * ratio) el.height = sh * ratio;
    Object.assign(el.style, {
      position: "absolute",
      left: x + "px",
      top: y + "px",
      width: sw + "px",
      height: sh + "px",
    });
    ctx.setTransform(ratio, 0, 0, ratio, -x * ratio, -y * ratio);
    return true;
  }
  for (const bridge of bridges) {
    const read = bridge._getContextRawDimension.bind(bridge);
    const resize = bridge._setContextRawDimension.bind(bridge);
    const style = bridge.setDrawStyle.bind(bridge);
    const clear = bridge.clearContext.bind(bridge);
    bridge._getContextRawDimension = (ctx: CanvasRenderingContext2D) => {
      const layer = layers.get(ctx);
      return layer ? { width: layer.width, height: layer.height } : read(ctx);
    };
    bridge._setContextRawDimension = (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
    ) => {
      const layer = layers.get(ctx);
      if (!layer) return resize(ctx, w, h);
      if (w) layer.width = Math.floor(w);
      if (h) layer.height = Math.floor(h);
      position(ctx, layer, true);
      bridge.clearContext(ctx);
    };
    bridge.clearContext = (ctx: CanvasRenderingContext2D) => {
      const layer = layers.get(ctx);
      if (!layer || (ctx as any).__$clearColor__) return clear(ctx);
      ctx.resetTransform();
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      const { ratio: r, x, y } = layer;
      ctx.setTransform(r, 0, 0, r, -x * r, -y * r);
    };
    bridge.setDrawStyle = (ctx: CanvasRenderingContext2D, opts: any) => {
      style(ctx, opts);
      const layer = layers.get(ctx);
      if (!layer) return;
      // Kekule resets the transform on every primitive. Preserve its own
      // local rotation/translation when applying the viewport transform.
      const local =
        opts.transform || opts.transforms?.length ? ctx.getTransform() : null;
      const { ratio: r, x, y } = layer;
      ctx.setTransform(r, 0, 0, r, -x * r, -y * r);
      if (local)
        ctx.transform(local.a, local.b, local.c, local.d, local.e, local.f);
    };
  }
  let frame = 0;
  function update() {
    frame = 0;
    let changed = false;
    for (const [ctx, layer] of layers) if (position(ctx, layer)) changed = true;
    if (changed) editor.repaint();
  }
  const request = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  let media: MediaQueryList;
  function track() {
    media?.removeEventListener("change", track);
    media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    media.addEventListener("change", track);
    request();
  }
  track();
  const observer = new ResizeObserver(request);
  observer.observe(viewport);
  viewport.addEventListener("scroll", request);
  return {
    setRatio(ratio?: 1 | 2 | 3) {
      preferred = ratio;
      request();
    },
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", request);
      media.removeEventListener("change", track);
    },
  };
}
