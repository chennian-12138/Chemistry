export type KcjRecord = Record<string, any>;
export type Point = { x: number; y: number };

export function point(x: number, y: number) {
  return { x, y, __type__: "object" };
}

export function isKcjDocument(value: unknown): value is KcjRecord {
  const doc = value as KcjRecord | null;
  return Boolean(
    doc?.__type__?.startsWith("Kekule.") ||
    Array.isArray(doc?.root?.children?.items) ||
    Array.isArray(doc?.root?.items) ||
    Array.isArray(doc?.items),
  );
}

export function documentItems(node: KcjRecord): KcjRecord[] {
  if (node.root) return documentItems(node.root);
  const items = node.children?.items ?? node.items;
  if (Array.isArray(items)) return items.flatMap(documentItems);
  if (node.child) return documentItems(node.child);
  return [node];
}

// The original Kekule editor also stores defAutoScaleRefLength. It is a
// length, never an indication that the y-axis points down. Only the earliest
// HC writer used y-down geometry (before the coordinate system marker).
export function canonicalDocument(doc: KcjRecord): KcjRecord {
  if (doc._ketcherCoordinateSystem === "kekule-y-up") return doc;
  const oldHC =
    doc._ketcherCoordinateSystem === "ketcher-y-down" ||
    (doc.defAutoScaleRefLength &&
      documentItems(doc).some(
        (item) =>
          item._ketcherArrowMode ||
          item._ketcherRuns ||
          item.ctab?.nodes?.some(
            (node: KcjRecord) => node._ketcherQuery || node.id === "a0",
          ),
      ));
  if (!oldHC) return doc;
  const converted = JSON.parse(JSON.stringify(doc), (key, value) => {
    if (
      (key === "coord2D" || key === "coord3D") &&
      typeof value?.y === "number"
    )
      value.y *= -1;
    if (key === "lonePairs" && Array.isArray(value))
      return value.map((angle) => -angle);
    if (["chargeAngle", "radicalAngle", "distanceToChord"].includes(key))
      return -value;
    return value;
  });
  converted._ketcherCoordinateSystem = "kekule-y-up";
  return converted;
}
