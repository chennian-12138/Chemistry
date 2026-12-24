import { legacyText } from "./render/labels.js";
import { restoreRGroups } from "./rgroups.js";
import {
  canonicalDocument,
  documentItems,
  point,
  type KcjRecord,
} from "./kcj-normalize.js";

import { layoutSmiles } from "./layout.js";

// Normalize only legacy HC data. Never project native arrows, atoms or
// subgroups into another editor's geometry.
export function prepareDocument(raw: string): KcjRecord {
  const doc = canonicalDocument(JSON.parse(raw));
  for (const item of documentItems(doc)) {
    for (const atom of item.ctab?.nodes ?? []) {
      if (atom.__type__ !== "Kekule.Atom" || atom.attachedMarkers?.length)
        continue;
      const markers: KcjRecord[] = [];
      function add(kind: string, angle: number, radius: number) {
        if (!Number.isFinite(angle)) return;
        markers.push({
          __type__: "Kekule.ChemMarker." + kind,
          isAttachedToParent: true,
          coord2D: point(radius * Math.cos(angle), radius * Math.sin(angle)),
          ...(kind === "UnbondedElectronSet" ? { electronCount: 2 } : {}),
        });
      }
      if (Array.isArray(atom.lonePairs)) {
        for (const angle of atom.lonePairs)
          add("UnbondedElectronSet", angle, 0.28);
      }
      if (atom.charge) add("Charge", atom.chargeAngle, 0.3);
      if (atom.radical) add("Radical", atom.radicalAngle, 0.3);
      if (markers.length) atom.attachedMarkers = markers;
    }
  }
  return doc;
}

// Old HC files can set a different font on each run. An explicit change
// to the whole block replaces only that attribute. Keep superscripts,
// emphasis and the remaining run styles, including on undo.
function fontChanges(before?: KcjRecord, after?: KcjRecord) {
  return {
    family: before?.fontFamily !== after?.fontFamily,
    size: before?.fontSize !== after?.fontSize,
  };
}

export async function readStructure(K: any, raw: string) {
  const text = raw.trim();
  const doc = text.startsWith("{") ? prepareDocument(raw) : null;
  const data = doc
    ? JSON.stringify(doc)
    : /M\s+END/.test(raw)
      ? raw
      : await layoutSmiles(text);
  const object = K.IO.loadFormatData(
    data,
    doc ? "Kekule-JSON" : text.startsWith("$RXN") ? "rxn" : "mol",
  );
  if (!object) throw new Error("无法读取化学结构");
  if (!doc && (data.includes("M  RGP") || data.includes("RGROUPS=")))
    restoreRGroups(K, object, data);
  if (doc)
    walk(object, doc, (live, entry) => {
      if (live instanceof K.TextBlock && entry._ketcherRuns)
        legacyText.set(live, {
          lines: entry._ketcherRuns,
          base: live.getRenderOptions(),
        });
    });
  return { doc, object };
}

// Only carry private HC fields which Kekule does not serialize. Match by
// live object identity so deleting and redrawing an atom cannot transfer
// query flags by accident, even if the new object reuses an id.
function walk(
  live: any,
  record: KcjRecord,
  visit: (obj: any, entry: KcjRecord) => void,
) {
  if (!live || !record) return;
  visit(live, record);
  const items =
    record.root?.children?.items ?? record.children?.items ?? record.items;
  if (Array.isArray(items))
    items.forEach((item, i) =>
      walk(live.getChildAt?.(i) ?? live.getItemAt?.(i), item, visit),
    );
  record.ctab?.nodes?.forEach((node: KcjRecord, i: number) =>
    walk(live.getNodeAt?.(i), node, visit),
  );
  record.ctab?.connectors?.forEach((node: KcjRecord, i: number) =>
    walk(live.getConnectorAt?.(i), node, visit),
  );
}

export class LegacyFields {
  private fields = new WeakMap<object, KcjRecord>();
  private active = false;
  constructor(object?: any, doc?: KcjRecord | null) {
    if (!doc) return;
    walk(object, doc, (live, entry) => {
      const extras = Object.fromEntries(
        Object.entries(entry).filter(
          ([key]) =>
            /^_(ketcher|hc)/.test(key) ||
            key === "formulaText" ||
            key === "aam",
        ),
      );
      if (!Object.keys(extras).length) return;
      this.fields.set(live, {
        extras,
        text: entry.text,
        textStyle: entry._ketcherRuns ? entry.renderOptions : undefined,
        mode: entry.reactionType,
        isotope: entry.isotopeId,
        formula: JSON.stringify(entry.formula),
        label: JSON.stringify(entry.renderOptions?.customRtLabel),
      });
      this.active = true;
    });
  }
  get(obj: any) {
    return this.fields.get(obj)?.extras;
  }
  save(K: any, object: any): string {
    const json = K.IO.saveFormatData(object, "Kekule-JSON");
    if (!json) throw new Error("无法保存 KCJ");
    if (!this.active) return json;
    const data = JSON.parse(json);
    walk(object, data, (live, entry) => {
      const saved = this.fields.get(live);
      if (!saved) return;
      const extras = { ...saved.extras };
      // An edited legacy file now has a native page. Avoid expanding it again.
      if (entry === data && extras._ketcherCoordinateSystem)
        extras._hcNativeScale = true;
      if (entry.text !== saved.text || entry.info?.hcqrText)
        delete extras._ketcherRuns;
      if (Array.isArray(extras._ketcherRuns)) {
        const changed = fontChanges(saved.textStyle, entry.renderOptions);
        if (changed.family || changed.size)
          extras._ketcherRuns = extras._ketcherRuns.map((row: unknown) =>
            !Array.isArray(row)
              ? row
              : row.map((run) => {
                  if (!run || typeof run !== "object") return run;
                  const copy = { ...run };
                  if (changed.family) delete copy.family;
                  if (changed.size) delete copy.size;
                  return copy;
                }),
          );
      }
      if (entry.reactionType !== saved.mode) delete extras._ketcherArrowMode;
      if (entry.isotopeId !== saved.isotope) {
        delete extras._ketcherQuery;
        delete extras.aam;
      }
      if (
        JSON.stringify(entry.formula) !== saved.formula ||
        JSON.stringify(entry.renderOptions?.customRtLabel) !== saved.label
      )
        delete extras.formulaText;
      Object.assign(entry, extras);
    });
    return JSON.stringify(data);
  }
}
