import type { RDKitModule } from "@rdkit/rdkit";
import type { ComposerRef } from "hcqr.js";

export type MapHint = { element: string; map: string };
export type MapContext = { used: string[]; previous: MapHint[]; opposite: MapHint[] };

export type NeighborRule = {
  element: string;
  bond: string;
  exclude: boolean;
};
export type Site = MapHint & { id: number; rules: NeighborRule[]; anyPositive?: boolean };
export type Core = {
  template: string;
  sites: Site[];
  atoms: { id: number; element: string; x: number; y: number }[];
  bonds: { a: number; b: number; bond: string }[];
};

export const elements = ["C", "H", "O", "N", "S", "P", "F", "Cl", "Br", "I", "卤素", "杂原子"];
const halogens = ["F", "Cl", "Br", "I"];

// Read only the top-level query atoms. RDKit JSON drops atom maps, whereas
// V3000 writes the map after the coordinates, including for query atoms.
export function queryAtoms(rdkit: RDKitModule, smarts: string): MapHint[] {
  if (!smarts) return [];
  const query = rdkit.get_qmol(smarts);
  if (!query) return [];
  try {
    // An aromatic core may be only part of a ring. The bundled WASM
    // accepts writer options even though its typings omit the overload.
    const writer = query as { get_v3Kmolblock(options: string): string };
    const block = writer
      .get_v3Kmolblock('{"kekulize":false}')
      .split("BEGIN ATOM")[1]
      ?.split("END ATOM")[0];
    if (!block) return [];
    return Array.from(
      block.matchAll(/^M  V30 \d+ ("[^"]+"|\S+) \S+ \S+ \S+ (\d+)/gm),
      ([, element, id]) => ({ element, map: id === "0" ? "" : id }),
    );
  } finally {
    query.delete();
  }
}

export function checkMappedAtoms(rdkit: RDKitModule, smarts: string, oppositePatterns: string[]) {
  const atoms = queryAtoms(rdkit, smarts);
  if (!atoms.length) throw new Error("SMARTS 模式无效，请检查括号、原子和键。");
  if (atoms.some((atom) => !atom.map)) throw new Error("还有核心原子缺少映射号，请先补齐映射号。");
  const opposite = oppositePatterns.flatMap((pattern) => queryAtoms(rdkit, pattern));
  const concrete = /^[A-Z][a-z]?$/;
  for (const atom of atoms) {
    if (!concrete.test(atom.element)) continue;
    if (
      opposite.some(
        (other) =>
          other.map === atom.map && concrete.test(other.element) && other.element !== atom.element,
      )
    ) {
      throw new Error(`映射号 ${atom.map} 对应的元素与反应另一侧不一致。`);
    }
  }
}

// Reserve all explicit numbers before filling gaps. An element match across
// sides is a suggestion, so the editor also exposes the identities for review.
export function assignMaps(atoms: MapHint[], context: MapContext): string[] {
  const reserved = new Set([...context.used, ...atoms.map((a) => a.map).filter(Boolean)]);
  const taken = new Set([
    ...reserved,
    ...context.opposite.map((a) => a.map),
    ...context.previous.map((a) => a.map),
  ]);
  let next = 1;
  return atoms.map(({ map, element }) => {
    if (map) return map;
    const same = [...context.previous, ...context.opposite].find(
      (a) => a.map && a.element === element && !reserved.has(a.map),
    );
    while (taken.has(String(next))) next++;
    const number = same?.map || String(next++);
    reserved.add(number);
    taken.add(number);
    return number;
  });
}

// Replace outer atoms only. In particular, do not map the atoms of a
// recursive SMARTS: they are predicates and must not participate in a reaction.
function rewriteAtoms(smarts: string, replace: (body: string, i: number) => string) {
  let result = "";
  let index = 0;
  for (let i = 0; i < smarts.length; ) {
    if (smarts[i] === "[") {
      const start = ++i;
      let depth = 1;
      while (depth && i < smarts.length) {
        if (smarts[i] === "[") depth++;
        if (smarts[i] === "]") depth--;
        i++;
      }
      if (depth) throw new Error("SMARTS 缺少右方括号。");
      result += "[" + replace(smarts.slice(start, i - 1), index++) + "]";
    } else {
      const atom = /^(Cl|Br|[BCNOPSFIconspbaA*])/.exec(smarts.slice(i));
      if (atom) {
        result += "[" + replace(atom[0], index++) + "]";
        i += atom[0].length;
      } else result += smarts[i++];
    }
  }
  return result;
}

export function fillMaps(rdkit: RDKitModule, smarts: string, context: MapContext) {
  const atoms = queryAtoms(rdkit, smarts);
  if (!atoms.length) throw new Error("请先输入有效的 SMARTS。");
  const maps = assignMaps(atoms, context);
  let count = 0;
  const value = rewriteAtoms(smarts, (body, i) => {
    count++;
    return body.replace(/:\d+$/, "") + ":" + maps[i];
  });
  if (count !== atoms.length) throw new Error("无法识别全部原子，请核对映射号。");
  return value;
}

export function matchesElement(group: string, symbol: string) {
  if (group === "卤素") return halogens.includes(symbol);
  if (group === "杂原子") return symbol !== "C" && symbol !== "H";
  return group === symbol;
}

function neighborConstraint(core: Core, site: Site, rule: NeighborRule) {
  // A recursive SMARTS can also see the other atoms IN the core. Count the
  // matching direct core neighbors first, then ask for one more distinct atom.
  const internal = core.bonds.filter(({ a, b, bond }) => {
    if (a !== site.id && b !== site.id) return false;
    if (rule.bond !== "~" && rule.bond !== bond) return false;
    const other = core.sites.find((s) => s.id === (a === site.id ? b : a));
    return other && matchesElement(rule.element, other.element);
  }).length;
  // The mapped H atoms already establish a lower bound. A different total
  // therefore means at least one additional H (implicit or explicit).
  if (rule.element === "H") return (rule.exclude ? "H" : "!H") + internal;
  const atom =
    rule.element === "卤素"
      ? "F,Cl,Br,I"
      : rule.element === "杂原子"
        ? "!#1;!#6"
        : ((
            { C: "#6", N: "#7", O: "#8", S: "#16", P: "#15", B: "#5", Si: "#14" } as Record<
              string,
              string
            >
          )[rule.element] ?? rule.element);
  const arm = rule.bond + "[" + atom + "]";
  return (rule.exclude ? "!" : "") + "$(*" + ("(" + arm + ")").repeat(internal) + arm + ")";
}

export function buildCoreSmarts(core: Core): string {
  return rewriteAtoms(core.template, (body) => {
    const token = /:(\d+)$/.exec(body);
    const site = token && core.sites[Number(token[1]) - 1];
    if (!site) throw new Error("核心原子编号丢失，请重新框选。");
    const required = site.rules.filter((r) => !r.exclude).map((r) => neighborConstraint(core, site, r));
    const excluded = site.rules.filter((r) => r.exclude).map((r) => neighborConstraint(core, site, r));
    // SMARTS ";" binds less tightly than ",". Keep the positive alternatives
    // together so the element and all negative conditions apply to each one.
    const constraints =
      site.anyPositive && required.length
        ? [required.join(","), ...excluded]
        : [...required, ...excluded];
    return [body.slice(0, token.index), ...constraints].join(";") + ":" + site.map;
  });
}

export async function extractCore(
  editor: Pick<ComposerRef, "getSnapshot">,
  rdkit: RDKitModule,
  context: MapContext,
  all: boolean,
): Promise<Core> {
  const structure = await editor.getSnapshot();
  if (!structure?.atoms.length) throw new Error("请先绘制一个分子。");
  if (structure.containsReaction) throw new Error("请在每个输入框中分别绘制分子。");
  const { atoms, bonds } = structure;
  const selected = new Set(all ? atoms.map((atom) => atom.id) : structure.selectedAtoms);
  // A box may include a boundary bond's midpoint without its far atom.
  // Only infer endpoints if the selection contains no atoms.
  if (!selected.size) {
    for (const index of structure.selectedBonds) {
      const edge = bonds[index];
      if (edge) {
        selected.add(edge.a);
        selected.add(edge.b);
      }
    }
  }
  if (!selected.size) throw new Error("请用选择工具框选核心原子或键，也可以使用整个结构。");

  const sites: Site[] = [];
  for (const atom of atoms) {
    if (!selected.has(atom.id)) continue;
    if (atom.query) {
      throw new Error("框选模式需要具体元素。查询原子或自由基请在「编辑 SMARTS」中设置。");
    }
    sites.push({ id: atom.id, element: atom.element, map: atom.map, rules: [] });
  }
  if (bonds.some((b) => selected.has(b.a) && selected.has(b.b) && b.bond === "~")) {
    throw new Error("核心包含查询键，请用具体键绘制或使用「编辑 SMARTS」。");
  }
  const maps = assignMaps(sites, context);
  sites.forEach((site, i) => {
    site.map = maps[i];
  });

  // Let RDKit serialize the topology (branches, ring closures and stereo).
  // Temporary maps keep each atom addressable even if traversal order changes.
  // Perceive aromaticity before cutting a ring. Otherwise a selection of
  // two carbons from a Kekulé drawing looks like an alkene or an alkane.
  const aromaticIds = new Set<number>();
  if (sites.length < atoms.length) {
    const whole = rdkit.get_mol(
      structure.molfile,
      JSON.stringify({ removeHs: false }),
    );
    if (whole) {
      try {
        const full = JSON.parse(whole.get_json()).molecules[0];
        const flags = full.extensions.find((e: { name: string }) => e.name === "rdkitRepresentation");
        for (const index of flags?.aromaticBonds ?? []) {
          const [a, b] = full.bonds[index].atoms.map((i: number) => atoms[i].id);
          const edge = bonds.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
          if (edge) edge.bond = ":";
        }
      } finally {
        whole.delete();
      }
    }
  }
  for (const edge of bonds) {
    if (edge.bond !== ":") continue;
    aromaticIds.add(edge.a);
    aromaticIds.add(edge.b);
  }
  const block = structure.fragment(
    sites.map((site) => site.id),
    bonds.flatMap((edge, i) => edge.bond === ":" ? [i] : []),
  );
  const mol =
    rdkit.get_mol(block, JSON.stringify({ removeHs: false })) ??
    (aromaticIds.size
      ? rdkit.get_mol(block, JSON.stringify({ removeHs: false, sanitize: false }))
      : null);
  if (!mol) throw new Error("核心结构无法解析，请检查价态或扩大选区。");
  try {
    const raw = mol.get_smarts();
    if (raw.includes(".")) throw new Error("核心原子需要相互连通，请把中间的原子一起框入。");
    const data = JSON.parse(mol.get_json()).molecules[0];
    const aromatic = data.extensions.find((e: { name: string }) => e.name === "rdkitRepresentation");
    for (const index of aromatic?.aromaticBonds ?? []) {
      const [a, b] = data.bonds[index].atoms.map((i: number) => sites[i].id);
      const edge = bonds.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
      if (edge) edge.bond = ":";
    }
    let count = 0;
    const template = rewriteAtoms(raw, (body) => {
      const index = Number(/:(\d+)$/.exec(body)?.[1]) - 1;
      if (!sites[index]) throw new Error("无法读取核心原子编号，请重新框选。");
      count++;
      const symbol = sites[index].element;
      if (symbol === "H") return body.replace(/^(\d*)H/, "$1#1");
      const aromaticAtom = aromaticIds.has(sites[index].id) || aromatic?.aromaticAtoms?.includes(index);
      const nh =
        aromaticAtom &&
        symbol === "N" &&
        atoms.find((atom) => atom.id === sites[index].id)?.implicitHCount === 1 &&
        !body.includes("H");
      return body.replace(/#\d+/, nh ? "nH" : aromaticAtom ? symbol.toLowerCase() : symbol);
    });
    if (count !== sites.length) throw new Error("部分原子未能映射，请检查选区。");
    return { template, sites, atoms, bonds };
  } finally {
    mol.delete();
  }
}
