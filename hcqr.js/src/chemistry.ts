import { isPlaceholder, restoreRGroups, writeRGroups } from "./rgroups.js";
import type { LegacyFields } from "./document.js";

// Atom numbers in this read-only snapshot are positions in the exported
// MOL. They never refer to editable object IDs or the order of selection.
export interface StructureSnapshot {
  molfile: string;
  atoms: {
    id: number;
    element: string;
    x: number;
    y: number;
    implicitHCount: number;
    map: string;
    query: boolean;
  }[];
  bonds: { a: number; b: number; bond: string }[];
  selectedAtoms: number[];
  selectedBonds: number[];
  containsReaction: boolean;
  fragment: (ids: number[], aromaticBonds: number[]) => string;
}

function writeMol(K: any, mol: any) {
  const format =
    mol.getNodeCount() > 999 || mol.getConnectorCount() > 999 ? "mol3k" : "mol";
  const result = K.IO.saveFormatData(mol, format);
  if (!result) throw new Error("无法导出分子");
  return writeRGroups(K, mol, result);
}

export function moleculeGraph(K: any, root: any) {
  const original: any[] = K.ChemStructureUtils.getAllStructFragments(
    root,
    true,
  ).filter((m: any) => m.getNodeCount() > 0);
  const sources: any[] = [],
    edgeSources: any[] = [];
  const fragments = original.map((m) => {
    // Use Kekule's shadow mapping to relate expanded groups to the
    // actual objects on the canvas, without changing group membership.
    const flat = m.getFlattenedShadowFragment(true);
    const source = (n: any) => m.getFlatternedShadowSourceObj(n, true) ?? n;
    sources.push(...flat.getNodes().map(source));
    edgeSources.push(...flat.getConnectors().map(source));
    return flat;
  });
  if (!fragments.length) return null;
  const mol =
    fragments.length === 1
      ? fragments[0].clone()
      : K.ChemStructureUtils.mergeStructFragments(fragments);
  return { mol, sources, edgeSources };
}

export function exportMolecules(
  K: any,
  root: any,
  output: "mol" | "blocks",
): string[] {
  const graph = moleculeGraph(K, root);
  if (!graph) return [];
  const { mol } = graph;
  let parts = [mol];
  try {
    if (output === "blocks")
      parts = K.ChemStructureUtils.splitStructFragment(mol);
    return parts.map((fragment) => writeMol(K, fragment));
  } finally {
    for (const part of parts) part.finalize();
  }
}

function selected(obj: any, selection: Set<any>) {
  for (let parent = obj; parent; parent = parent.getParent?.()) {
    if (selection.has(parent)) return true;
  }
  return false;
}

export function snapshot(
  K: any,
  editor: any,
  fields: LegacyFields,
): StructureSnapshot | null {
  const root = editor.getChemObj();
  const graph = moleculeGraph(K, root);
  if (!graph) return null;
  const { mol, sources, edgeSources } = graph;
  const selection = new Set(editor.getSelection());
  const nodes: any[] = mol.getNodes();
  const indices = new Map(nodes.map((n, i) => [n, i]));
  const atoms = nodes.map((node, id) => {
    const point = node.getAbsCoord2D() ?? { x: 0, y: 0 };
    const extras = fields.get(sources[id]);
    return {
      id,
      element: isPlaceholder(K, node)
        ? node.getAbbr()
        : (node.getSymbol?.() ?? "*"),
      x: point.x,
      y: -point.y,
      implicitHCount: node.getImplicitHydrogenCount?.() ?? 0,
      map: extras?.aam ? String(extras.aam) : "",
      query:
        !(node instanceof K.Atom) ||
        !!node.getRadical?.() ||
        !!extras?._ketcherQuery,
    };
  });
  const bonds: StructureSnapshot["bonds"] = mol
    .getConnectors()
    .map((b: any) => {
      const [a, end] = b.getConnectedObjs();
      const order = b.getBondOrder?.();
      return {
        a: indices.get(a),
        b: indices.get(end),
        bond:
          order === K.BondOrder.EXPLICIT_AROMATIC
            ? ":"
            : ["", "-", "=", "#"][order] || "~",
      };
    });
  const molfile = writeMol(K, mol);
  mol.finalize();
  return {
    molfile,
    atoms,
    bonds,
    selectedAtoms: sources.flatMap((n, i) =>
      selected(n, selection) ? [i] : [],
    ),
    selectedBonds: edgeSources.flatMap((b, i) =>
      selected(b, selection) ? [i] : [],
    ),
    containsReaction: root
      .getChildren()
      .some(
        (o: any) =>
          o instanceof K.Glyph.ReactionArrow || o instanceof K.Reaction,
      ),
    fragment(ids, aromaticBonds) {
      if (ids.length > 999) throw new Error("请缩小 SMARTS 选区");
      const keep = new Set(ids);
      const copy = K.IO.loadFormatData(molfile, "mol");
      restoreRGroups(K, copy, molfile);
      try {
        for (let i = bonds.length - 1; i >= 0; --i) {
          const { a, b } = bonds[i];
          if (!keep.has(a) || !keep.has(b)) copy.removeConnectorAt(i);
          else if (aromaticBonds.includes(i))
            copy.getConnectorAt(i).setBondOrder(K.BondOrder.EXPLICIT_AROMATIC);
        }
        for (let i = atoms.length - 1; i >= 0; --i)
          if (!keep.has(i)) copy.removeNodeAt(i);
        const lines = writeMol(K, copy).split(/\r?\n/);
        if (!lines[3]?.includes("V2000")) throw new Error("请缩小 SMARTS 选区");
        // The Kekule V2000 writer leaves atom-atom mapping columns blank.
        for (let i = 0; i < ids.length; ++i) {
          const line = lines[i + 4].padEnd(69);
          lines[i + 4] =
            line.slice(0, 60) + String(i + 1).padStart(3) + line.slice(63);
        }
        return lines.join("\n");
      } finally {
        copy.finalize();
      }
    },
  };
}

export function highlight(K: any, editor: any, ids: number[]) {
  const graph = moleculeGraph(K, editor.getChemObj());
  if (!graph) {
    editor.setSelection([]);
    return;
  }
  const targets = new Set(ids.map((i) => graph.sources[i]).filter(Boolean));
  const edges = graph.edgeSources.filter((edge) =>
    edge.getConnectedObjs().every((n: any) => targets.has(n)),
  );
  editor.setSelection([...targets, ...edges]);
  graph.mol.finalize();
}
