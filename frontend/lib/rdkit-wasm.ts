import type { RDKitModule, JSMol } from "@rdkit/rdkit";
import { chQueries } from "./ch-queries.mjs";

const RDKIT_SCRIPT_SRC = "/rdkit/RDKit_minimal.js";
const RDKIT_WASM_SRC = "/rdkit/RDKit_minimal.wasm";

let rdkitPromise: Promise<RDKitModule> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window.initRDKitModule === "function") {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("RDKit 脚本加载失败"));
    };
    document.head.appendChild(script);
  });
}

/**
 * 获取 RDKit 单例。首次调用会注入脚本并初始化 WASM，
 * 后续调用复用同一个 Promise。
 */
export function getRDKit(): Promise<RDKitModule> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("RDKit 只能在浏览器环境加载"));
  }

  if (!rdkitPromise) {
    rdkitPromise = loadScript(RDKIT_SCRIPT_SRC)
      .then(() =>
        window.initRDKitModule({
          locateFile: () => RDKIT_WASM_SRC,
        }),
      )
      .catch((err) => {
        // 失败时清空缓存，允许下次重试
        rdkitPromise = null;
        throw err;
      });
  }

  return rdkitPromise;
}

// The bundled MinimalLib exposes these methods in addition to its .d.ts.
type LocalMol = JSMol & {
  add_hs_in_place(): boolean;
  remove_hs_in_place(): boolean;
};
type Atom = { z?: number; isotope?: number; impHs?: number; nRad?: number };
type Query = { descr?: string; val?: number; children?: Query[]; negated?: boolean };
type Drawing = {
  atoms: Atom[];
  bonds: { atoms: [number, number] }[];
  extensions: { name: string; atomQueries?: Query[]; bondQueries?: Query[] }[];
};

function hydrogenCount(query: Query): number | undefined {
  if (!query.descr) return;
  if (query.descr === "AtomAnd") {
    return query.children?.map(hydrogenCount).find((count) => count !== undefined);
  }
  if (!query.negated && ["AtomImplicitHCount", "less_AtomImplicitHCount"].includes(query.descr)) {
    return query.val;
  }
  if (query.negated || !["AtomAtomicNum", "AtomIsotope", "AtomFormalCharge"].includes(query.descr)) {
    throw new Error("分子包含查询条件，请绘制具体分子。");
  }
}

// MDL HCOUNT becomes a query atom. Resolve just this field, preserving the
// drawing's order, isotope and charge for V2000 and V3000 alike.
function normalizeDrawing(drawing: Drawing) {
  const { atoms, bonds, extensions } = drawing;
  if (!atoms.length) throw new Error("请先在画布上绘制分子。");
  const queries = extensions.find((ext) => ext.name === "rdkitQueries");
  if (atoms.some((a) => a.z === 0) || queries?.bondQueries?.some((q) => q.descr)) {
    throw new Error("分子包含占位原子或查询键，请绘制具体分子。");
  }
  if (!queries) return false;
  const drawnH = atoms.map(() => 0);
  for (const { atoms: [a, b] } of bonds) {
    if (atoms[a].z === 1) drawnH[b]++;
    if (atoms[b].z === 1) drawnH[a]++;
  }
  queries.atomQueries?.forEach((query, i) => {
    if (!query.descr) return;
    const count = hydrogenCount(query);
    if (count === undefined) throw new Error("分子包含查询条件，请绘制具体分子。");
    if (count < drawnH[i]) throw new Error(`第 ${i + 1} 个原子的氢计数小于已绘制的氢原子数。`);
    atoms[i].impHs = count - drawnH[i];
    // Sanitizing the unresolved query can assign spurious radicals.
    delete atoms[i].nRad;
  });
  drawing.extensions = extensions.filter((ext) => ext !== queries);
  return true;
}

// RDKit caps recursive matches at 1000 pairs. For the two whole-substrate
// C–H rules, test the forbidden atom directly so later sites cannot slip
// through on large targets. Only strip maps and the optional H count.
function excludedSubstrate(rdkit: RDKitModule, mol: JSMol, smarts: string) {
  const core = smarts.trim().replace(/:\d+\]/g, "]").replace(/;H[123]\]$/, "]");
  const forbidden = Object.values(chQueries).find(({ carbon }) => core === `[#1]-[${carbon}]`)?.exclude;
  if (!forbidden) return false;
  const atom = rdkit.get_qmol(forbidden);
  if (!atom) throw new Error("无法检查底物限制。");
  try {
    return Boolean(JSON.parse(mol.get_substruct_match(atom)).atoms?.length);
  } finally {
    atom.delete();
  }
}

/** RDKit accepts either a MOL drawing or a SMILES example as the target. */
export async function matchSmartsLocal(smarts: string, molInput: string) {
  const rdkit = await getRDKit();
  const query = rdkit.get_qmol(smarts.trim());
  if (!query) throw new Error("SMARTS 模式无效，请检查括号、原子和键的写法。");
  const options = JSON.stringify({ removeHs: false });
  let mol: LocalMol | null = null;
  try {
    // Inspect RDKit's parsed query, including recursive SMARTS. H1 and h1
    // constrain an atom's H count and must not trigger graph expansion.
    let expand = false;
    let stereo = false;
    const pattern = JSON.parse(query.get_json(), (key, value) => {
      if (value?.descr === "AtomAtomicNum" && value.val === 1 && !value.negated) expand = true;
      if (key === "stereo" && value !== "unspecified") stereo = true;
      return value;
    });
    if (!pattern.molecules[0]?.atoms.length || pattern.molecules[0].name) {
      throw new Error("请填写完整的 SMARTS，检查是否有多余的空格。");
    }
    mol = rdkit.get_mol(molInput, options) as LocalMol | null;
    if (!mol) throw new Error("无法解析分子，请检查原子价态和连接。");
    const doc = JSON.parse(mol.get_json());
    const drawing: Drawing = doc.molecules[0];
    if (normalizeDrawing(drawing)) {
      const normalized = rdkit.get_mol(JSON.stringify(doc), options) as LocalMol | null;
      if (!normalized) throw new Error("无法解析氢计数，请检查原子价态。");
      mol.delete();
      mol = normalized;
    }
    if (expand && smarts.includes("$(") && excludedSubstrate(rdkit, mol, smarts)) {
      return { matched: false, matchCount: 0, atomIndices: [] };
    }
    let indices = drawing.atoms.map((_, i) => i);
    if (expand) {
      mol.add_hs_in_place();
    } else if (drawing.atoms.some((a) => a.z === 1)) {
      mol.remove_hs_in_place();
      // Removal preserves order and can keep isotopic or disconnected H.
      const kept: Drawing = JSON.parse(mol.get_json()).molecules[0];
      let cursor = 0;
      indices = kept.atoms.map((atom) => {
        while (drawing.atoms[cursor]?.z === 1 &&
          (atom.z !== 1 || atom.isotope !== drawing.atoms[cursor].isotope)) cursor++;
        return cursor++;
      });
    }
    const matches: { atoms: number[] }[] = JSON.parse(mol.get_substruct_matches(query));
    if (!Array.isArray(matches) || !matches.length) {
      return { matched: false, matchCount: 0, atomIndices: [] };
    }
    if (stereo) {
      // MinimalLib's index API ignores chirality. Its library API can verify
      // the full molecule, but can't disambiguate several candidate sites.
      const library = new rdkit.SubstructLibrary() as InstanceType<RDKitModule["SubstructLibrary"]> & { delete(): void };
      try {
        library.add_mol(mol);
        if (!library.count_matches(query, true, 1)) return { matched: false, matchCount: 0, atomIndices: [] };
        if (matches.length > 1) return { matched: true, matchCount: null, atomIndices: [] };
      } finally {
        library.delete();
      }
    }
    const highlighted = new Set<number>();
    for (const { atoms } of matches) {
      for (const index of atoms) {
        if (index < indices.length) highlighted.add(indices[index]);
      }
    }
    return { matched: true, matchCount: matches.length, atomIndices: [...highlighted].sort((a, b) => a - b) };
  } finally {
    mol?.delete();
    query.delete();
  }
}

/**
 * 将 SMILES 渲染为 SVG 字符串，用于在逆合成图的节点里展示分子结构。
 * 纯客户端，无需网络往返。非法 SMILES 返回空字符串。
 */
export async function smilesToSvg(
  smiles: string,
  width = 220,
  height = 160,
): Promise<string> {
  const rdkit = await getRDKit();
  let mol: ReturnType<RDKitModule["get_mol"]> = null;
  try {
    mol = rdkit.get_mol(smiles);
    if (!mol) return "";
    return mol.get_svg(width, height);
  } catch {
    return "";
  } finally {
    mol?.delete();
  }
}
