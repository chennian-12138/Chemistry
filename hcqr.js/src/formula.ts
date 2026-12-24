import type { KcjRecord } from "./kcj-normalize.js";

export type Formula = { input: string; molecule: KcjRecord };

function richText(label?: KcjRecord): string {
  return label?.text ?? label?.items?.map(richText).join("") ?? "";
}

export function formulaLabel(molecule: KcjRecord): string {
  return (
    molecule.formulaText ||
    richText(molecule.renderOptions?.customRtLabel) ||
    formulaSections(molecule.formula)
  );
}

function formulaSections(formula?: KcjRecord): string {
  const body = (formula?.sections ?? [])
    .map(({ obj, count }: KcjRecord) => {
      const label = obj.sections
        ? "(" + formulaSections(obj) + ")"
        : obj.isotopeId ||
          obj.symbol ||
          obj.abbr ||
          (obj.__type__ === "Kekule.SubGroup" ? "R" : "");
      return label + (count > 1 ? count : "");
    })
    .join("");
  const charge = formula?.charge;
  return (
    body +
    (charge
      ? (Math.abs(charge) === 1 ? "" : Math.abs(charge)) +
        (charge > 0 ? "+" : "-")
      : "")
  );
}

/** Mirrors EmbeddedSetter.Formula: retain both the hidden graph and its
 * ordered display label. A composition alone must not imply connectivity. */
export function parseFormula(K: any, source: string): Formula {
  const input = source
    .trim()
    .replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080));
  if (
    !input ||
    input.length > 160 ||
    !/[A-Z]/.test(input) ||
    /[^A-Za-z0-9()[\]{}+#=\-]/.test(input)
  ) {
    throw new Error("请输入分子式或结构简式");
  }
  const mol = new K.Molecule();
  try {
    const formula = mol.getFormula(true);
    let parsed;
    try {
      // Avoid expanding large stoichiometric counts in the structure parser.
      if (!/\d{3}/.test(input)) {
        const config = new K.Editor.StructureConfigs();
        parsed = K.CondensedFormulaUtils.parse(
          input,
          0,
          K.Editor.RepositoryData.subGroups,
          {
            structureClass: K.SubGroup,
            structure: true,
            richText: true,
            atomSymbolWhitelist:
              config.getEnableCondensedFormulaAtomSymbolWhitelist()
                ? config.getCondensedFormulaAtomSymbolWhitelist()
                : null,
          },
        );
      }
    } catch {
      // A valid molecular formula such as Fe(NO3)3 can have no unique graph.
    }
    if (parsed?.structure) {
      // Some condensed labels repeat the multiplier (AlCl33). Keep the
      // parsed graph, but use the ordered formula renderer in that case.
      if (richText(parsed.richText) !== input && validComposition(K, input)) {
        const display = K.FormulaUtils.textToFormula(input);
        if (display.getText() === input) {
          parsed.richText =
            K.Render.ChemDisplayTextUtils.formulaToRichText(display);
        }
      }
      parsed.structure.setRenderOptions({
        expanded: false,
        customRtLabel: parsed.richText,
      });
      mol.appendNode(parsed.structure);
      mol.setRenderOptions({ expanded: false, customRtLabel: parsed.richText });
    } else {
      if (/[=#]/.test(input) || !validComposition(K, input))
        throw new Error("无法识别分子式，请检查元素、括号和数量");
      formula.setText(input);
      if (!formula.getSectionCount()) throw new Error("无法识别分子式");
      mol.setRenderOptions({ expanded: true });
    }
    const molecule = JSON.parse(K.IO.saveFormatData(mol, "Kekule-JSON"));
    molecule.formulaText = input;
    return { input, molecule };
  } finally {
    mol.finalize();
  }
}

function validComposition(K: any, input: string) {
  const body = input.replace(/[+-]$/, "");
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const stack: string[] = [];
  let canCount = false;
  for (const token of body.match(/[A-Z][a-z]?|\d+|./g) ?? []) {
    if (pairs[token]) {
      stack.push(pairs[token]);
      canCount = false;
    } else if (/^[)\]}]$/.test(token)) {
      if (!canCount || stack.pop() !== token) return false;
    } else if (/^\d+$/.test(token)) {
      if (!canCount || token.startsWith("0")) return false;
    } else {
      if (!K.ChemicalElementsDataUtil.getElementInfo(token)) return false;
      canCount = true;
    }
  }
  return !stack.length && canCount;
}

// Keep the outer molecule so its identity, page position, style and
// attachments are unchanged. The same operation handles paste and typing.
export function formulaEdit(
  K: any,
  editor: any,
  target: any,
  molecule: KcjRecord,
) {
  const ops = [];
  if (target.getNodeCount()) {
    const refs = target
      .getOwner()
      ?.findObjRefRelations(
        { dest: target.getNodes() },
        { checkDestChildren: true },
      );
    if (refs?.some((ref: any) => !ref.src?.isChildOf?.(target))) {
      throw Error("简式内部有其他对象的锚点，请先解除关联");
    }
    ops.push(new K.ChemStructOperation.ClearCtab(target, editor));
  }
  const subgroup = molecule.ctab?.nodes?.[0];
  if (subgroup) {
    const node = K.IO.loadFormatData(JSON.stringify(subgroup), "Kekule-JSON");
    if (!target.hasCtab()) {
      // Undo must restore an absent table. Even an empty table can hide
      // a formula if a legacy document has expanded=true.
      const create = new K.Operation();
      create.doExecute = () => target.createCtab();
      create.doReverse = () => target.removeCtab();
      ops.push(create);
    }
    ops.push(new K.ChemStructOperation.AddNode(node, target, null, editor));
  }
  if (!subgroup || target.getFormula()?.getText()) {
    const text = subgroup ? "" : molecule.formulaText;
    if (target.hasFormula()) {
      ops.push(
        new K.ChemObjOperation.Modify(target.getFormula(), { text }, editor),
      );
    } else {
      const create = new K.Operation();
      create.doExecute = () => target.getFormula(true).setText(text);
      create.doReverse = () => target.removeFormula();
      ops.push(create);
    }
  }
  ops.push(
    new K.ChemObjOperation.ModifyRenderOptions(
      target,
      {
        expanded: false,
        customRtLabel: molecule.renderOptions?.customRtLabel ?? null,
      },
      false,
      editor,
    ),
  );
  return new K.MacroOperation(ops);
}
