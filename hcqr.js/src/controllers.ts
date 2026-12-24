// Small-molecule UI commands use the active Kekule editor and its operation
// history. Nothing here owns a copy of the document, even during a drag.
import type { Session } from "./session.js";
import { ELEMENT_COLORS } from "./render/colors.js";

export interface Tool {
  group: string;
  index?: number;
  symbol?: string;
  list?: { exclude: boolean; symbols: string[] };
  template?: string;
}

export const select: Tool = { group: "manipulate", index: 0 };
export const symbols = ["H", "C", "N", "O", "S", "P", "F", "Cl", "Br", "I"];
export const colors = ELEMENT_COLORS;

// Order follows the ten bond tools in catalog.ts.
export function bondChoices(K: any) {
  const T = K.BondType,
    O = K.BondOrder,
    S = K.BondStereo;
  return [
    [T.COVALENT, O.SINGLE, S.NONE],
    [T.COVALENT, O.DOUBLE, S.NONE],
    [T.COVALENT, O.TRIPLE, S.NONE],
    [T.COVALENT, O.SINGLE, S.UP],
    [T.COVALENT, O.SINGLE, S.DOWN],
    [T.COVALENT, O.SINGLE, S.UP_OR_DOWN],
    [T.COVALENT, O.DOUBLE, S.E_OR_Z],
    [T.COVALENT, O.EXPLICIT_AROMATIC, S.NONE],
    [T.COORDINATE, O.SINGLE, S.NONE],
    [T.HYDROGEN, O.SINGLE, S.NONE],
  ].map(([bondType, bondOrder, stereo]) => ({ bondType, bondOrder, stereo }));
}

export function activate(s: Session, tool: Tool) {
  const { K, editor: e } = s;
  const { group, index, symbol, template } = tool;
  if (template) {
    const item = new K.Editor.StoredStructFragmentRepositoryItem2D(
      template,
      "mol",
    );
    if (!item.getStructureFragment()?.getNodeCount())
      throw Error("无法读取结构模板");
    // Native named templates cache their repository ID. Avoid changing
    // that controller when placing a Ketcher template.
    const id = "hcqrTemplate";
    if (!e.getIaController(id))
      e.addIaController(
        id,
        new K.Editor.RepositoryStructureFragmentIaController(e),
      );
    const ctrl = e.getIaController(id);
    const previous = ctrl.getRepositoryItem();
    ctrl.setRepositoryItem(item);
    previous?.finalize();
    e.setActiveIaControllerId(id);
  } else if (group === "largeRing") {
    const ctrl = e.getIaController("MolRingIaController");
    ctrl.setRingAtomCount(index);
    ctrl.setIsAromatic(false);
    e.setActiveIaControllerId("MolRingIaController");
  } else if (group === "specialBond") {
    const ctrl = e.getIaController("MolBondIaController");
    const { bondType, bondOrder, stereo } = bondChoices(K)[index! + 5];
    ctrl.setBondType(bondType);
    ctrl.setBondOrder(bondOrder);
    ctrl.setBondStereo(stereo);
    e.setActiveIaControllerId("MolBondIaController");
  } else if (symbol || group === "formula" || group === "richText")
    s.run("manipulate", 0);
  else s.run(group, index);
}

export function aromaticity({ K, editor }: Session, aromatic: boolean) {
  const doc = editor.getChemObj();
  const selected = editor.getSelection() ?? [];
  const selectedBonds = selected.filter((item: any) => item instanceof K.Bond);
  const fragments = K.ChemStructureUtils.getAllStructFragments(doc, true);
  const targets = selected.length
    ? fragments.flatMap((m: any) =>
        (m.getConnectors() ?? []).filter(
          (bond: any) =>
            selected.includes(m) ||
            selectedBonds.includes(bond) ||
            bond.getConnectedObjs().some((n: any) => selected.includes(n)),
        ),
      )
    : undefined;
  if (targets && !targets.length) throw Error("请选择芳香环中的原子或键");
  const changes = aromatic
    ? doc.getHucklizationChanges(targets)
    : doc.getKekulizationChanges(targets);
  if (!changes?.length)
    throw Error(
      aromatic ? "未找到可芳香化的环" : "未找到可转换为交替单双键的芳香环",
    );
  const ops = changes.map(
    ({ bond, bondOrder }: any) =>
      new K.ChemObjOperation.Modify(bond, { bondOrder }, editor),
  );
  editor.execOperation(new K.MacroOperation(ops));
}

export function removeSelection(s: Session) {
  s.editor.getIaController("BasicMolEraserIaController").removeSelection();
}

export async function saveDocument(
  s: Session,
  format: "kcj" | "mol" | "smi",
  copy = false,
) {
  await s.ready();
  s.finishInput(true);
  const text =
    format === "kcj"
      ? s.kcj()
      : format === "mol"
        ? s.export("mol")[0]
        : await s.smiles();
  if (!text) throw Error("当前画布没有可导出的分子结构");
  if (copy) {
    if (!navigator.clipboard?.writeText)
      throw Error("浏览器不支持写入剪贴板，请下载文件");
    return navigator.clipboard.writeText(text);
  }
  const url = URL.createObjectURL(
    new Blob([text], {
      type: format === "kcj" ? "application/json" : "text/plain",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "structure." + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
