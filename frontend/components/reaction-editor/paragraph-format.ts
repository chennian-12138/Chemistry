import { Extension, type Editor, type Command } from "@tiptap/core";

type ParagraphAttrs = {
  textAlign: string | null;
  textIndent: string | null;
  lineHeight: string | null;
  spaceBefore: string | null;
  spaceAfter: string | null;
};

export const resetParagraph: ParagraphAttrs = {
  textAlign: null,
  textIndent: null,
  lineHeight: null,
  spaceBefore: null,
  spaceAfter: null,
};

// 一次事务处理选区中的正文和各级标题。不要触碰反应式、列表容器或代码块。
export function formatParagraphs(attrs: Partial<ParagraphAttrs>): Command {
  return ({ tr, dispatch }) => {
    const { from, to } = tr.selection;
    const marks = tr.storedMarks;
    let found = false;
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name !== "paragraph" && node.type.name !== "heading")
        return;
      found = true;
      if (dispatch)
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
      return false;
    });
    if (dispatch && marks) tr.setStoredMarks(marks);
    return found;
  };
}

function blockStyle(name: keyof ParagraphAttrs, css: string, valid: RegExp) {
  const normalize = (value: unknown) =>
    typeof value === "string" && valid.test(value) ? value : null;
  return {
    default: null,
    parseHTML: (element: HTMLElement) =>
      normalize(element.style.getPropertyValue(css)),
    renderHTML: (attrs: Record<string, unknown>) => {
      const value = normalize(attrs[name]);
      return value ? { style: css + ": " + value } : {};
    },
  };
}

const length = /^(?:0|\d+(?:\.\d+)?(?:pt|px|em|rem))$/;

export const ParagraphFormat = Extension.create({
  name: "paragraphFormat",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          textIndent: blockStyle("textIndent", "text-indent", length),
          spaceBefore: blockStyle("spaceBefore", "margin-top", length),
          spaceAfter: blockStyle("spaceAfter", "margin-bottom", length),
        },
      },
    ];
  },

  addKeyboardShortcuts() {
    const indent = (value: string | null) => {
      const { selection } = this.editor.state;
      if (selection.$from.depth !== 1 || selection.$to.depth !== 1)
        return false;
      return this.editor.commands.command(
        formatParagraphs({ textIndent: value }),
      );
    };
    return { Tab: () => indent("2em"), "Shift-Tab": () => indent(null) };
  },
});

export const fonts = {
  song: '"SimSun", "Songti SC", "Noto Serif CJK SC", serif',
  hei: '"SimHei", "Heiti SC", "Noto Sans CJK SC", sans-serif',
  yahei: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
  kai: '"KaiTi", "Kaiti SC", "STKaiti", "Noto Serif CJK SC", serif',
  fang: '"FangSong", "STFangsong", "Noto Serif CJK SC", serif',
  tnr: '"Times New Roman", "SimSun", serif',
  arial: 'Arial, "Noto Sans CJK SC", sans-serif',
  courier: '"Courier New", monospace',
};

const normalizeFont = (font: string) =>
  font.replace(/['"\s]/g, "").toLowerCase();
const fontKeys = new Map(
  Object.entries(fonts).map(([key, font]) => [normalizeFont(font), key]),
);
// 旧版宋体、黑体的西文部分都写成了 Times New Roman。
for (const key of ["song", "hei"] as const) {
  fontKeys.set(normalizeFont('"Times New Roman", ' + fonts[key]), key);
}

function fontKey(family: string) {
  if (!family) return "";
  return (
    fontKeys.get(normalizeFont(family)) ??
    family.split(",")[0].replace(/['"]/g, "")
  );
}

// undefined 表示尚未遇到该属性，空字符串表示自动，null 表示混合选区。
function common(previous: string | null | undefined, next: string) {
  return previous === undefined || previous === next ? next : null;
}

export function readSelection(editor: Editor) {
  const { doc, selection, storedMarks } = editor.state;
  const { from, to, empty, $head } = selection;
  type Value = string | null | undefined;
  let block: Value,
    align: Value,
    indent: Value,
    height: Value,
    before: Value,
    after: Value;
  let font: Value, size: Value, color: Value;
  function readText(attrs?: Record<string, string>) {
    font = common(font, fontKey(attrs?.fontFamily || ""));
    size = common(size, attrs?.fontSize || "");
    color = common(color, attrs?.color || "");
  }

  if (empty) {
    readText(
      (storedMarks ?? $head.marks()).find(
        (mark) => mark.type.name === "textStyle",
      )?.attrs,
    );
  }
  doc.nodesBetween(from, to, (node, _pos, parent) => {
    if (node.isText && !empty) {
      readText(
        node.marks.find((mark) => mark.type.name === "textStyle")?.attrs,
      );
    }
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return;
    const attrs = node.attrs;
    const level = attrs.level;
    const isBody = !level && parent?.type.name === "doc";
    block = common(block, String(level || "p"));
    align = common(
      align,
      attrs.textAlign || (level === 2 ? "center" : isBody ? "justify" : "left"),
    );
    indent = common(
      indent,
      parseFloat(attrs.textIndent) ? attrs.textIndent : "",
    );
    const lineHeight = String(attrs.lineHeight || "");
    height = common(
      height,
      /^\d+(\.\d+)?$/.test(lineHeight)
        ? String(Number(lineHeight))
        : lineHeight,
    );
    before = common(before, attrs.spaceBefore || "");
    after = common(after, attrs.spaceAfter || "");
  });

  return {
    block,
    align,
    hasIndent: !!indent,
    height,
    before,
    after,
    font,
    size,
    color,
  };
}
