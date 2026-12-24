import type { KcjRecord } from "../kcj-normalize.js";
export type Run = {
  text: string;
  format?: number;
  size?: number;
  family?: string;
};
export type Lines = Run[][];
export type BaseFont = { fontFamily?: string; fontSize?: number };
type Format = { lines: Lines; base: BaseFont };
export const legacyText = new WeakMap<object, Format>();
export const plainText = (lines: Lines) =>
  lines.map((row) => row.map((run) => run.text).join("")).join("\n");
export const validFamily = (value: unknown): value is string =>
  typeof value === "string" && /^[\p{L}\p{N} ,'"_-]{1,256}$/u.test(value);

// New blocks carry formatting in native ChemObject.info, so copy, undo and
// paste all travel with the TextBlock. Legacy runs remain read-only.
export function blockRuns(block: any): Lines | undefined {
  const saved: Format = block.getInfo?.()?.hcqrText ?? legacyText.get(block);
  const lines = saved?.lines;
  if (
    !Array.isArray(lines) ||
    !lines.length ||
    !lines.every(
      (row) =>
        Array.isArray(row) && row.every((run) => typeof run?.text === "string"),
    ) ||
    plainText(lines) !== block.getText()
  )
    return;
  const current = block.getRenderOptions();
  return lines.map((row) =>
    row.map((run) => {
      const item: Run = { text: run.text, format: (run.format ?? 0) & 99 };
      if (
        validFamily(run.family) &&
        saved.base?.fontFamily === current?.fontFamily
      )
        item.family = run.family;
      if (
        typeof run.size === "number" &&
        run.size >= 2.5 &&
        run.size <= 144 &&
        saved.base?.fontSize === current?.fontSize
      )
        item.size = run.size;
      return item;
    }),
  );
}
export function styleText(K: any, r: any) {
  const native = r.getRichText.bind(r);
  r.getRichText = (block: any, options: any) => {
    const lines = blockRuns(block);
    if (!lines) return native(block, options);
    const utils = K.Render.RichTextUtils;
    const rows = lines.map((row) => {
      const group = utils.createGroup();
      for (const run of row) {
        const style: KcjRecord = {};
        const format = run.format ?? 0;
        if (run.family) style.fontFamily = run.family;
        if (run.size) style.fontSize = run.size * (options.unitLength || 1);
        if (format & 1) style.fontWeight = "bold";
        if (format & 2) style.fontStyle = "italic";
        if (format & 32) style.textType = "subscript";
        if (format & 64) style.textType = "superscript";
        utils.appendText(group, run.text, style);
      }
      if (!row.length) utils.appendText(group, "\u00a0");
      return group;
    });
    return rows.length === 1
      ? rows[0]
      : { role: K.Render.RichText.LINES, items: rows };
  };
}
