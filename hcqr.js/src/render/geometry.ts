export type Point = { x: number; y: number };
export type Rect = { left: number; top: number; width: number; height: number };

// Intersect the ray from the atom centre with its measured rich-text box.
// A horizontal O-H, an RTL H3C and an isotope do not have a symmetric box.
function exitDistance(
  origin: Point,
  dir: Point,
  rect: Rect | undefined,
  pad: number,
) {
  if (!rect) return 0;
  const dx =
    dir.x > 0 ? rect.left + rect.width - origin.x : origin.x - rect.left;
  const dy =
    dir.y > 0 ? rect.top + rect.height - origin.y : origin.y - rect.top;
  return Math.min(
    Math.abs(dir.x) > 1e-8
      ? (Math.max(0, dx) + pad) / Math.abs(dir.x)
      : Infinity,
    Math.abs(dir.y) > 1e-8
      ? (Math.max(0, dy) + pad) / Math.abs(dir.y)
      : Infinity,
  );
}

export function bondEndpoints(
  a: Point,
  b: Point,
  first?: Rect,
  last?: Rect,
  pad = 2,
) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(len > 1e-6) || !Number.isFinite(len)) return null;
  const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const start = exitDistance(a, dir, first, pad);
  const end = exitDistance(b, { x: -dir.x, y: -dir.y }, last, pad);
  if (!Number.isFinite(start + end) || start + end >= len) return null;
  return {
    start: { x: a.x + dir.x * start, y: a.y + dir.y * start },
    end: { x: b.x - dir.x * end, y: b.y - dir.y * end },
    length: len,
  };
}

// Intersect the inset parallel with the bisector at each vertex. Only a
// neighbour on the inset side can shorten that end. Cap acute corners.
export function insetDistance(
  origin: Point,
  toward: Point,
  gap: Point,
  others: Point[],
  available: number,
  centered = false,
) {
  const x = toward.x - origin.x,
    y = toward.y - origin.y;
  const length = Math.hypot(x, y);
  if (!length || !available) return 0;
  let inset = -Infinity;
  for (const other of others) {
    const dx = other.x - origin.x,
      dy = other.y - origin.y;
    const d = Math.hypot(dx, dy);
    if (!d) continue;
    const cos = (x * dx + y * dy) / (length * d);
    if (Math.abs(cos) > 0.9) continue;
    const projection = (gap.x * dx + gap.y * dy) / d;
    if (projection <= 0) continue;
    // Both lines of a centred double bond must meet the adjoining bonds.
    // At a carbonyl this typically extends each stroke slightly backwards.
    const along = centered
      ? (projection * cos) / (1 - cos * cos)
      : projection / (1 - cos);
    inset = Math.max(inset, along);
  }
  return Number.isFinite(inset)
    ? Math.max(-available * 0.2, Math.min(available * 0.32, inset))
    : 0;
}
