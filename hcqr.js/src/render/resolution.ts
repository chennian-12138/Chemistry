// The Viewer has two RGBA canvases (drawing and interaction). Limit extra
// sampling to ~32 MiB per layer, and keep whole pixels at fractional DPR.
export function viewerPixelRatio(
  width: number,
  height: number,
  deviceRatio: number,
  requested?: 1 | 2 | 3,
) {
  const target = requested ?? Math.max(2, Math.ceil(deviceRatio || 1));
  const limit = Math.min(
    3,
    8192 / Math.max(width, height),
    Math.sqrt(8_388_608 / (width * height)),
  );
  return Math.max(1, Math.floor(Math.min(target, limit)));
}

// Kekule 1.0.5 computes proportional bond spacing from a length already
// in backing pixels, then multiplies the gap by unitLength a second time.
// Its default dash length, conversely, is a fixed five backing pixels.
export function scaleViewerBonds(renderer: any) {
  const density = (ctx: any) =>
    renderer.getDrawBridge().getContextParam(ctx, "overSamplingRatio") || 1;
  const connector = renderer.doDrawLineBasedConnector.bind(renderer);
  renderer.doDrawLineBasedConnector = (
    ctx: any,
    type: number,
    a: any,
    b: any,
    start: any,
    end: any,
    length: number,
    options: any,
  ) => connector(ctx, type, a, b, start, end, length / density(ctx), options);

  const line = renderer.drawLine.bind(renderer);
  renderer.drawLine = (ctx: any, start: any, end: any, options: any) => {
    if (options?.strokeDash === true) {
      const ratio = density(ctx);
      if (ratio > 1) {
        options = Object.create(options);
        options.strokeDash = 5 * ratio;
      }
    }
    return line(ctx, start, end, options);
  };
}
