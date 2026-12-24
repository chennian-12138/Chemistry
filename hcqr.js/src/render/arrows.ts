// Geometry adapted from Ketcher core's draw.ts, pathBuilder.ts and
// restruct/rekcjglyph.ts (Apache-2.0). Use the actual KCJ endpoints in
// drawing coordinates, including when the arrow has been rotated or reversed.
import type { Point } from "./geometry.js";
import type { ThemeGetter } from "./atom.js";
import { scaleOf } from "./theme.js";

type Reaction = "normal" | "reversible" | "resonance" | "retrosynthesis";

export function reactionPaths(
  mode: Reaction,
  a: Point,
  b: Point,
  scale: number,
): Point[][] {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 1e-6) return [];
  const u = dx / length,
    v = dy / length;
  const point = (x: number, y: number) => ({
    x: a.x + u * x - v * y,
    y: a.y + v * x + u * y,
  });
  // A 40 px reference bond gives a 10 px head and 4 px rail offset.
  // Shrink both on very short drags so neither head crosses the other.
  const head = Math.min(10 * scale, length * 0.4);
  const wing = head / 2,
    gap = head * 0.4,
    base = length - head;
  switch (mode) {
    case "normal":
      return [
        [a, b],
        [point(base, -gap), b, point(base, gap)],
      ];
    case "reversible":
      return [
        [point(0, -gap), point(length, -gap), point(base, -gap - wing)],
        [point(length, gap), point(0, gap), point(head, gap + wing)],
      ];
    case "resonance":
      return [
        [a, b],
        [a, point(head, -wing), point(head, wing), a],
        [b, point(base, wing), point(base, -wing), b],
      ];
    case "retrosynthesis":
      // Ketcher's path extends past the shaft. Here the saved endpoint
      // represents the tip, so inset the shoulders instead of moving it.
      return [-1, 1].map((sign) => [
        point(0, sign * gap),
        point(base, sign * gap),
        point(base - head, sign * (wing + gap)),
        b,
      ]);
  }
}

type Arc = {
  coords: Point[];
  endAngle: number;
  radius: number;
  anticlockwise: boolean;
};

export function electronHead(arc: Arc, side: number, scale: number): Point[] {
  const {
    endAngle,
    radius,
    anticlockwise,
    coords: [center],
  } = arc;
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(endAngle))
    return [];
  const tip = {
    x: center.x + radius * Math.cos(endAngle),
    y: center.y + radius * Math.sin(endAngle),
  };
  // Derive the tangent from the clipped arc. Kekule's default direction
  // uses a fixed 10 backing-pixel chord, which changes with pixel density.
  const angle = endAngle + ((anticlockwise ? -1 : 1) * Math.PI) / 2;
  const size = Math.min(7 * scale, radius * 0.65);
  const wing = (sign: number) => {
    // The half head points out like Ketcher's open-half-angle tool.
    // Give the inner wing clearance from the arc on tight turns.
    const inner = anticlockwise ? sign > 0 : sign < 0;
    const bend = inner ? Math.asin(size / (2 * radius)) : 0;
    const direction = angle + sign * (0.35 + bend);
    return {
      x: tip.x - size * Math.cos(direction),
      y: tip.y - size * Math.sin(direction),
    };
  };
  return side ? [tip, wing(side)] : [wing(-1), tip, wing(1)];
}

// Restrict the restyling to stock heads. A custom glyph edited with the
// advanced tools still owns its arrow dimensions, direction and line count.
function stockHead(params: any, end: "start" | "end", options: any) {
  // The stock Kekule action specifies 1/4 of the reference bond. KCJ
  // stores that value in document units (usually 0.2 on a 0.8 grid).
  const size = options.defScaleRefLength / 4;
  return (
    Math.abs(params[end + "ArrowLength"] - size) < 1e-6 &&
    Math.abs(params[end + "ArrowWidth"] - size) < 1e-6
  );
}

export function styleArrows(K: any, r: any, theme: ThemeGetter) {
  const scale = (options: any) =>
    ((options.unitLength || 1) * (options.zoom || 1)) / scaleOf(theme());

  function draw(ctx: any, paths: Point[][], style: any, filled = false) {
    const commands: (string | number[])[] = [];
    const bounds = [];
    for (const path of paths) {
      for (let i = 0; i < path.length; i++) {
        const p = path[i];
        commands.push(i ? "L" : "M", [p.x, p.y]);
        if (i)
          bounds.push(r.createLineBoundInfo(path[i - 1], p, style.strokeWidth));
      }
    }
    const element = r.drawPath(
      ctx,
      K.Render.DrawPathUtils.makePath(...commands),
      {
        ...style,
        fillColor: filled ? style.strokeColor : "transparent",
      },
    );
    // Include both wings and rails for hit testing and Viewer auto-fit.
    return { element, bounds };
  }

  const line = r._doDrawLineConnectorShape.bind(r);
  r._doDrawLineConnectorShape = (...args: any[]) => {
    const [ctx, ctab, connector, nodes, a, b] = args;
    if (theme() === "kekule") return line(...args);
    const mode = ctab.getParent()?.getReactionType?.();
    if (!mode) return line(...args);
    const [offsets, style, options] = args.slice(-3);
    const defaults = K.Glyph.ReactionArrowType.getDefPathParamOfArrowType(mode);
    const params = connector.getPathParams();
    if (
      !defaults ||
      !stockHead(params, "end", options) ||
      (params.startArrowType && !stockHead(params, "start", options)) ||
      Object.keys(defaults).some(
        (key) => (params[key] ?? null) !== (defaults[key] ?? null),
      )
    )
      return line(...args);

    // Kekule has already inflated the bounds of any attached atom labels.
    const ends = [a, b];
    offsets.forEach((bound: any, index: number) => {
      if (!bound) return;
      const hit = K.Render.MetaShapeUtils.getCrossPointsOfVectorToShapeEdges(
        [a, b],
        bound,
        true,
      )?.[0];
      if (hit) {
        ends[index] = hit;
        r._nodeCoordOverrideMap.set(nodes[index], hit);
      }
    });
    const paths = reactionPaths(mode, ends[0], ends[1], scale(options));
    if (!paths.length)
      return { drawnElems: [], arrowElems: [], boundInfos: [] };
    const { element, bounds } = draw(ctx, paths, style, mode === "resonance");
    return { drawnElems: [], arrowElems: [element], boundInfos: bounds };
  };

  const arc = r._doDrawArcConnectorShape.bind(r);
  r._doDrawArcConnectorShape = (...args: any[]) => {
    const [ctx, , connector] = args;
    const [count, , start, end, offsets, style, options] = args.slice(-7);
    if (
      theme() === "kekule" ||
      count !== 1 ||
      start ||
      end?.arrowType !== K.Glyph.ArrowType.OPEN ||
      !stockHead(connector.getPathParams(), "end", options)
    )
      return arc(...args);
    // Have Kekule draw just the arc, with its original control point,
    // attached atom/bond offsets and native picking geometry.
    const result = arc(
      ...args.slice(0, -4),
      undefined,
      offsets,
      style,
      options,
    );
    const curve = result.boundInfos[0];
    if (!curve) return result;
    const head = electronHead(curve, end.arrowSide, scale(options));
    if (head.length) {
      const { element, bounds } = draw(ctx, [head], style);
      result.arrowElems.push(element);
      result.boundInfos.push(...bounds);
    }
    return result;
  };
}
