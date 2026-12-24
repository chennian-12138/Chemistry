// The ordering and grouping follow Ketcher's micromolecules toolbars. The
// numeric keys refer to attached actions in the bundled fullFunc Composer.
import type { Tool } from "./controllers.js";
import type { IconName } from "./ketcher/icons.js";
import { quick } from "./ketcher/quick.js";

export type Item = Tool & { label: string; icon: IconName; key?: string };
function item(
  icon: IconName,
  label: string,
  group: string,
  index?: number,
  key?: string,
): Item {
  return { icon, label, group, index, key };
}

export const selection = [
  item("select-rectangle", "框选", "manipulate", 0, "Esc"),
  item("select-lasso", "套索选择", "manipulate", 1, "L"),
  item("select-structure", "选择整个分子", "manipulate", 3),
  item("select-fragment", "笔刷选择", "manipulate", 2),
  item("select-rectangle", "切换选择", "manipulate", 5),
];
export const bonds = [
  item("bond-single", "单键", "bond", 0, "1"),
  item("bond-double", "双键", "bond", 1, "2"),
  item("bond-triple", "三键", "bond", 2, "3"),
  item("bond-up", "实楔键", "bond", 3, "4"),
  item("bond-down", "虚楔键", "bond", 4, "5"),
  item("bond-updown", "不确定立体键", "specialBond", 0),
  item("bond-crossed", "交叉双键", "specialBond", 1),
  item("bond-aromatic", "芳香键", "specialBond", 2),
  item("bond-dative", "配位键", "specialBond", 3),
  item("bond-hydrogen", "氢键", "specialBond", 4),
];
export const chains = [
  item("chain", "碳链", "bond", 5, "Z"),
  item("edit", "自由绘制", "bond", 6),
  item("atoms", "费歇尔投影", "bond", 7),
  item("template-2", "锯架式 · 交错", "bond", 8),
  item("template-3", "锯架式 · 重叠", "bond", 9),
];
export const charges = [
  item("charge-plus", "正电荷", "charge", 1, "+"),
  item("charge-minus", "负电荷", "charge", 2, "-"),
  item("radical", "自由基", "charge", 7),
  item("lone-pair", "孤对电子", "charge", 8),
  item("erase", "清除电荷", "charge", 0),
  item("charge-plus", "部分正电荷", "charge", 3),
  item("charge-minus", "部分负电荷", "charge", 4),
  item("lone-pair", "单重态", "charge", 5),
  item("radical", "三重态", "charge", 6),
];
export const arrows = [
  item(
    "reaction-arrow-elliptical-arc-arrow-open-angle",
    "双电子转移",
    "glyph",
    5,
  ),
  item(
    "reaction-arrow-elliptical-arc-arrow-open-half-angle",
    "单电子转移",
    "glyph",
    6,
  ),
  item("reaction-arrow-open-angle", "反应箭头", "glyph", 0, "A"),
  item("reaction-arrow-equilibrium-open-angle", "可逆箭头", "glyph", 1),
  item("reaction-arrow-both-ends-filled-triangle", "共振箭头", "glyph", 2),
  item("reaction-arrow-retrosynthetic-arrow", "逆合成箭头", "glyph", 3),
  item(
    "reaction-arrow-elliptical-arc-arrow-open-angle",
    "成键电子转移",
    "glyph",
    7,
  ),
];
export const shapes = [
  item("shape-line", "线段", "glyph", 4),
  item("delta-sign", "加热", "glyph", 9),
  item("edit", "光照", "glyph", 10),
];
export const atomTools = [
  item("atoms", "编辑原子", "atomAndFormula", 0),
  item("atoms", "甲烷", "atomAndFormula", 1),
  item("text", "原生分子式", "atomAndFormula", 2),
];
export const extraRings = [
  item("template-6", "可变环", "ring", 4),
  item("template-3", "五元环 Haworth", "ring", 6),
  item("template-2", "六元环 Haworth", "ring", 7),
  item("template-2", "椅式构象 1", "ring", 8),
  item("template-2", "椅式构象 2", "ring", 9),
];
export const templates: Item[] = [
  item("template-0", "苯环", "ring", 5),
  { ...item("template-1", "环戊二烯", "template", 1), template: quick[1] },
  item("template-2", "六元环", "ring", 3),
  item("template-3", "五元环", "ring", 2),
  item("template-4", "三元环", "ring", 0),
  item("template-5", "四元环", "ring", 1),
  item("template-6", "七元环", "largeRing", 7),
  item("template-7", "八元环", "largeRing", 8),
];
export const pan = item("hand", "平移", "manipulate", 4, "Space");
export const erase = item("erase", "橡皮擦", "erase", undefined, "E");
export const plus = item("reaction-plus", "添加反应加号", "glyph", 8);
export const text = item("text", "文字", "richText");
export const image = item("add-image", "图片", "textImage", 1);
export const formula = item("atoms", "输入结构简式", "formula", undefined, "Q");
export const shortcuts = [
  ...selection,
  ...bonds,
  ...chains,
  ...charges,
  ...arrows,
  pan,
  erase,
  formula,
];
export const isCurrent = (a: Tool, b: Tool) =>
  a.group === b.group &&
  a.index === b.index &&
  a.symbol === b.symbol &&
  a.template === b.template;
