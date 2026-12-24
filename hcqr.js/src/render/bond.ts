import {
  bondEndpoints,
  insetDistance,
  type Point,
  type Rect,
} from "./geometry.js";
import { profiles, scaleOf } from "./theme.js";
import type { ThemeGetter } from "./atom.js";

export function styleBonds(K: any, r: any, theme: ThemeGetter) {
  const draw = r.doDrawCore.bind(r);
  const node = r.doDrawNode.bind(r);
  const text = r.drawRichText.bind(r);
  const shape = r.doDrawConnectorShape.bind(r);
  // Keep hit-testing, transforms, wedge direction, aromatic rings, etc.
  // in the native renderer. Draw nodes first so exact label bounds are
  // available in this context, including for newly drawn and moved atoms.
  let boxes: Map<any, Rect> | undefined;
  let current: any;
  // Keep Kekule's stroke styles, bounds and hit testing. Only move the
  // two ends of an offset parallel, never the skeleton or an atom.
  const parallel = Symbol("parallel");
  const line = r.drawArrowLine.bind(r);
  r.drawArrowLine = (
    ctx: any,
    start: Point,
    end: Point,
    arrow: any,
    style: any,
  ) => {
    const info = style[parallel];
    if (info) {
      const { a, b, first, last } = info;
      const dx = end.x - start.x,
        dy = end.y - start.y;
      const len = Math.hypot(dx, dy);
      const gap = { x: start.x - first.x, y: start.y - first.y };
      // An asymmetric double starts with the skeleton itself. Centred
      // doubles start with the first of two equally offset parallels.
      const offset = Math.hypot(gap.x, gap.y) > 1e-5;
      info.centered ??= offset;
      if (len > 0 && offset) {
        const neighbors = (node: any, exclude: any) =>
          node
            .getLinkedObjs()
            .filter((n: any) => n !== exclude)
            .map((n: any) => r.getTransformedCoord2D(ctx, n))
            .filter(Boolean);
        const s = boxes?.has(a)
          ? 0
          : insetDistance(
              first,
              last,
              gap,
              neighbors(a, b),
              len,
              info.centered,
            );
        const t = boxes?.has(b)
          ? 0
          : insetDistance(
              last,
              first,
              gap,
              neighbors(b, a),
              len,
              info.centered,
            );
        start = { x: start.x + (dx * s) / len, y: start.y + (dy * s) / len };
        end = { x: end.x - (dx * t) / len, y: end.y - (dy * t) / len };
      }
    }
    return line(ctx, start, end, arrow, style);
  };
  // Substituents outside a ring can cancel the native neighbour vote.
  const align = r._decideEvenBondAlign.bind(r);
  r._decideEvenBondAlign = (ctx: any, a: any, b: any) => {
    const original = align(ctx, a, b);
    if (
      theme() === "kekule" ||
      !boxes ||
      (original &&
        a.getLinkedObjs().length <= 2 &&
        b.getLinkedObjs().length <= 2)
    )
      return original;
    const bond = a.getConnectorTo?.(b);
    const rings = bond?.getBelongedSssrRings?.();
    if (!rings?.length) return original;
    const ring = rings.reduce((s: any, t: any) =>
      s.nodes.length <= t.nodes.length ? s : t,
    );
    const p = r.getTransformedCoord2D(ctx, a),
      q = r.getTransformedCoord2D(ctx, b);
    let side = 0;
    for (const node of ring.nodes) {
      const v = r.getTransformedCoord2D(ctx, node);
      if (v) side += (q.x - p.x) * (v.y - p.y) - (q.y - p.y) * (v.x - p.x);
    }
    return Math.abs(side) > 1e-6 ? Math.sign(side) : original;
  };
  r.doDrawCore = (ctx: any, obj: any, opts: any, transform: any) => {
    if (theme() === "kekule") return draw(ctx, obj, opts, transform);
    const old = boxes;
    boxes = new Map();
    try {
      r.clearRenderedObj(ctx);
      const group = r.createDrawGroup(ctx);
      r.doDrawNodes(ctx, group, obj, opts, transform);
      r.doDrawConnectors(ctx, group, obj, opts, transform);
      r.setObjDrawElem(ctx, obj, group);
      return group;
    } finally {
      boxes = old;
    }
  };
  r.doDrawNode = (ctx: any, group: any, atom: any, ...rest: any[]) => {
    const previous = current;
    current = atom;
    try {
      return node(ctx, group, atom, ...rest);
    } finally {
      current = previous;
    }
  };
  r.drawRichText = (ctx: any, coord: any, label: any, opts: any) => {
    const result = text(ctx, coord, label, opts);
    if (
      boxes &&
      current &&
      result.boundRect &&
      r.getObjNeedDrawLabel(ctx, current)
    )
      boxes.set(current, result.boundRect);
    return result;
  };
  r.doDrawConnectorShape = (
    ctx: any,
    bond: any,
    nodes: any[],
    opts: any,
    transform: any,
  ) => {
    const name = theme();
    const fallback = () => shape(ctx, bond, nodes, opts, transform);
    if (
      !boxes ||
      name === "kekule" ||
      !(bond instanceof K.Bond) ||
      nodes.length !== 2 ||
      opts.bondLengthScaleRatio != null
    )
      return fallback();
    const [a, b] = nodes;
    const coord = (node: any) =>
      r.getTransformedCoord2D(ctx, node, transform.allowCoordBorrow);
    const zoom = (opts.zoom || 1) / scaleOf(name);
    const unit = opts.unitLength || 1;
    const width = (opts.bondLineWidth ?? profiles[name].line) * zoom;
    const clip = bondEndpoints(
      coord(a),
      coord(b),
      boxes.get(a),
      boxes.get(b),
      unit * (1.4 * zoom + width / 2),
    );
    if (!clip) return fallback();
    const allowed =
      K.Render.ConnectorDrawUtils.getPossibleConnectorRenderTypes(bond);
    const type = allowed.includes(opts.renderType)
      ? opts.renderType
      : allowed[0];
    const drawShape = r.isLineBasedConnector(type)
      ? r.doDrawLineBasedConnector
      : r.isTriangleBasedConnector(type)
        ? r.doDrawTriangleBasedConnector
        : r.isTriangleHashBasedConnector(type)
          ? r.doDrawTriangleHashBasedConnector
          : r.isRectangleBasedConnector(type)
            ? r.doDrawRectangleBasedConnector
            : r.isWavyBasedConnector(type)
              ? r.doDrawWavyBasedConnector
              : null;
    if (!drawShape) return fallback();
    const style = Object.create(opts);
    const types = K.Render.BondRenderType;
    if (
      [
        types.DOUBLE,
        types.DASHED_DOUBLE,
        types.SOLID_DASH,
        types.BOLD_DOUBLE,
      ].includes(type)
    )
      style[parallel] = { a, b, first: clip.start, last: clip.end };
    style.strokeWidth = width * unit;
    style.bondWedgeWidth = (zoom * profiles[name].bond) / 7;
    style.hashSpacing = 2.7 * zoom;
    style.bondWavyRadius = 2 * zoom;
    return drawShape.call(
      r,
      ctx,
      type,
      a,
      b,
      clip.start,
      clip.end,
      clip.length,
      style,
    );
  };
}
