import type { RenderStyle } from "./render/index.js";

type TextStyle = { fontFamily?: string; fontSize?: number };
export type FontTarget = {
  label: string;
  objects: any[];
  drafting?: boolean;
  newText?: boolean;
};
export const families = [
  ["Arial", "Arial, Helvetica, sans-serif"],
  ["Times New Roman", '"Times New Roman", "Liberation Serif", serif'],
  ["Georgia", "Georgia, serif"],
  ["Verdana", "Verdana, Geneva, sans-serif"],
  ["Courier New", '"Courier New", "Liberation Mono", monospace'],
  [
    "微软雅黑",
    '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
  ],
  ["宋体", 'SimSun, "Songti SC", "Noto Serif CJK SC", serif'],
  ["楷体", 'KaiTi, STKaiti, "Kaiti SC", "Noto Serif CJK SC", serif'],
  ["黑体", 'SimHei, "Heiti SC", "Noto Sans CJK SC", sans-serif'],
  ["系统无衬线", "sans-serif"],
  ["系统衬线", "serif"],
  ["等宽", "monospace"],
] as const;
export const sizes = [
  8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 56,
  64, 72, 96,
];
export function parseFontSize(input: string) {
  const text = input.trim().replace(/\s*px$/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return;
  const n = Number(text);
  if (n >= 4 && n <= 144) return n;
}
function shared<T>(values: T[]) {
  return values.every((value) => value === values[0]) ? values[0] : undefined;
}
function update(previous: TextStyle, patch: TextStyle) {
  const next = { ...previous, ...patch };
  if (next.fontSize == null) delete next.fontSize;
  if (!next.fontFamily) delete next.fontFamily;
  return next;
}

// Native fontSize is in unzoomed Kekule pixels. Controls always read and
// write the size at the current theme's 100%, independently of wheel zoom.
export class Typography {
  private defaults: TextStyle = {};
  private setter: any;
  constructor(
    private K: any,
    private editor: any,
    private style: RenderStyle,
    private notify: () => void,
  ) {
    const setter = (this.setter = editor
      .getEmbeddedSetterHolder()
      .getSetter(K.Editor.EmbeddedSetter.TextBlock));
    const create = setter.doCreateNewObj.bind(setter);
    setter.doCreateNewObj = (...args: any[]) => {
      const block = create(...args);
      if (Object.keys(this.defaults).length)
        block.setRenderOptions({ ...this.defaults });
      return block;
    };
    const prepare = setter.prepareOpeningSetterUi.bind(setter);
    setter.prepareOpeningSetterUi = (widget: any, block: any, coord: any) => {
      prepare(widget, block, coord);
      this.fontForInput(widget, block);
    };
  }
  private fontForInput(widget: any, block: any) {
    const input = widget.getElement();
    const { fontFamily, fontSize } = this.computed(block);
    input.style.fontSize = fontSize * this.editor.getCurrZoom() + "px";
    input.style.fontFamily = fontFamily;
    input.style.fontWeight =
      block.getCascadedRenderOption("fontWeight") || "normal";
    input.classList.add("hq-text-input");
    widget.adjustAutoSize();
  }
  target(textTool: boolean): FontTarget {
    const { editor: e, K } = this;
    const editing = this.setter.getCurrObj();
    if (
      editing &&
      editing.getOwner() === e.getChemObj() &&
      this.setter.getSetterWidget()?.isShown()
    )
      return {
        label: "文字",
        objects: [editing],
        drafting: !editing.getText(),
      };
    const selection: any[] = (e.getSelection() ?? []).filter(
      (obj: any) => obj.getOwner?.() === e.getChemObj(),
    );
    const selected = selection.filter(
      (obj) => obj instanceof K.TextBlock || obj instanceof K.ChemStructureNode,
    );
    if (textTool && !selected.some((obj) => obj instanceof K.TextBlock))
      return { label: "新文字", objects: [], newText: true };
    if (!selection.length)
      return { label: "全图默认", objects: [e.getChemObj()] };
    if (!selected.length) {
      const atoms = selection
        .filter((obj) => obj instanceof K.Bond)
        .flatMap((obj) => obj.getConnectedObjs());
      return {
        label: atoms.length ? "键端原子" : "无文字",
        objects: [...new Set(atoms)],
      };
    }
    const obj = selected[0];
    const label =
      selected.length > 1
        ? "选区"
        : obj instanceof K.TextBlock
          ? "文字"
          : obj instanceof K.StructureFragment
            ? obj.isLabelExposed()
              ? "简式"
              : "分子"
            : "原子";
    return { label, objects: selected };
  }
  textFont(block?: any) {
    const font = block
      ? this.computed(block)
      : this.computed(this.editor.getChemObj(), this.defaults);
    return {
      fontFamily: String(font.fontFamily),
      fontSize: Number(font.fontSize),
    };
  }
  private computed(obj: any, next?: TextStyle) {
    const cfg = this.editor.getRenderConfigs();
    const isText = !!next || obj instanceof this.K.TextBlock;
    const fontFamily =
      next?.fontFamily ??
      obj.getCascadedRenderOption("fontFamily") ??
      (isText
        ? cfg.getTextFontConfigs().getLabelFontFamily()
        : cfg.getTextFontConfigs().getAtomFontFamily());
    const fontSize =
      next?.fontSize ??
      obj.getCascadedRenderOption("fontSize") ??
      (isText
        ? cfg.getLengthConfigs().getLabelFontSize()
        : cfg.getLengthConfigs().getAtomFontSize());
    return { fontFamily, fontSize };
  }
  read(target: FontTarget) {
    const values = target.newText
      ? [this.computed(this.editor.getChemObj(), this.defaults)]
      : target.objects.map((obj) => this.computed(obj));
    const family = shared<string>(values.map((v) => v.fontFamily));
    const size = shared<number>(values.map((v) => v.fontSize));
    const doc = target.objects[0] === this.editor.getChemObj();
    return {
      family,
      size:
        doc && !target.objects[0]?.getRenderOption("fontSize")
          ? "默认"
          : size
            ? String(Number((size * this.style.scale).toFixed(2)))
            : "混合",
    };
  }
  change(target: FontTarget, patch: TextStyle) {
    const { K, editor: e } = this;
    if (patch.fontSize != null)
      patch = { ...patch, fontSize: patch.fontSize / this.style.scale };
    if (target.newText) {
      this.defaults = update(this.defaults, patch);
      this.notify();
      return;
    }
    const ops = [];
    for (const obj of target.objects) {
      if (obj !== e.getChemObj() && obj.getOwner() !== e.getChemObj()) continue;
      const old = obj.getRenderOptions() ?? {};
      if (
        Object.keys(patch).every(
          (key) => old[key] === patch[key as keyof TextStyle],
        )
      )
        continue;
      const options = update(old, patch);
      const renderOptions = Object.keys(options).length ? options : undefined;
      // Before the first text commit the pending native Add owns this
      // object. A standalone style operation here would break undo order.
      if (target.drafting && !obj.getText())
        obj.setRenderOptions(renderOptions);
      else ops.push(new K.ChemObjOperation.Modify(obj, { renderOptions }, e));
    }
    if (ops.length) e.execOperation(new K.MacroOperation(ops));
    const widget = this.setter.getSetterWidget();
    if (widget?.isShown() && target.objects.includes(this.setter.getCurrObj()))
      this.fontForInput(widget, this.setter.getCurrObj());
    this.notify();
  }
}
