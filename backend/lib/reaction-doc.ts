// v3 反应正文：一个反应一份 Tiptap/ProseMirror 文档，用标题控制结构。
//
// 文档结构：
//   doc
//   ├─ heading (level 2 / 3 / 4)      自由标题，不再有 sectionType 枚举
//   ├─ paragraph / list / quote
//   └─ reactionScheme                 attrs: schemeId / kekule / caption / references
//
// v4 起反应条件改为 reaction_condition 子表（见 reaction-conditions.ts），
// reaction.temperature 等旧列仅作迁移兼容，不再由新路由读写。
// 旧正文仍然是 reaction_section + section_reaction + section_description 三张表，
// 本文件负责把旧结构 / v2 文档组装成 v3。

import { localizeEnum, type Locale } from "./i18n";

export type DocMark = {
  type: string;
  attrs?: Record<string, unknown>;
};

export type DocNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  marks?: DocMark[];
  text?: string;
};

export type ReactionDoc = {
  type: "doc";
  content: DocNode[];
};

/** 旧小节的类型；v3 只用于迁移和英文枚举映射，不再限制标题文字。 */
export const SECTION_TYPES = [
  "通式与概述",
  "机理",
  "活性",
  "化学选择性",
  "区域选择性",
  "立体选择性",
  "实例",
  "应用",
  "其它",
] as const;

// ---- 以下为 v3 固定字段条件的遗留工具，仅供 migrate-reactions-to-doc.ts 使用 ----

export const CONDITION_FIELDS = [
  "temperature",
  "pressure",
  "duration",
  "concentration",
  "solvent",
  "microwave",
  "acidityBasicity",
  "hydro",
] as const;

export type ConditionField = (typeof CONDITION_FIELDS)[number];

export const CONDITION_OPTIONS: Record<ConditionField, readonly string[]> = {
  temperature: ["-", "高温", "加热", "室温", "低温"],
  pressure: ["-", "高压", "低压"],
  duration: ["-", "短时间反应", "长时间反应"],
  concentration: ["-", "高浓度", "低浓度", "痕量"],
  solvent: ["-", "无", "非极性溶剂", "极性质子溶剂", "极性非质子溶剂"],
  microwave: ["-", "微波"],
  acidityBasicity: [
    "-",
    "强酸",
    "酸",
    "弱酸",
    "中性",
    "弱碱性",
    "碱性",
    "强碱性",
    "Lewis酸",
    "Lewis碱",
  ],
  hydro: ["-", "水", "无水"],
};

export type ReactionConditions = Record<ConditionField, string>;

export type SectionReference = {
  /** 教材/出处；空字符串表示只记了页码 */
  book: string;
  page: string;
  note: string;
};

export type SchemeAttrs = {
  schemeId: string;
  kekule: string;
  caption: string;
  references: SectionReference[];
  width: string;
};

export function defaultConditions(): ReactionConditions {
  return {
    temperature: "-",
    pressure: "-",
    duration: "-",
    concentration: "-",
    solvent: "-",
    microwave: "-",
    acidityBasicity: "-",
    hydro: "-",
  };
}

export function normalizeConditions(value: unknown): ReactionConditions {
  const conditions = defaultConditions();
  if (value && typeof value === "object") {
    for (const field of CONDITION_FIELDS) {
      const item = (value as Record<string, unknown>)[field];
      if (typeof item === "string" && item.trim()) conditions[field] = item;
    }
  }
  return conditions;
}

/** 从旧 sections 合并条件：每个字段取第一个非 "-" 值；调用方负责报告冲突。 */
export function conditionsFromSections(sections: unknown): ReactionConditions {
  const conditions = defaultConditions();
  if (!Array.isArray(sections)) return conditions;

  for (const section of sections) {
    if (!isRecord(section)) continue;
    for (const field of CONDITION_FIELDS) {
      const value = section[field];
      if (
        typeof value === "string" &&
        value.trim() &&
        value.trim() !== "-" &&
        conditions[field] === "-"
      ) {
        conditions[field] = value.trim();
      }
    }
  }

  return conditions;
}

function createId(prefix: string): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
}

export function createSchemeNode(
  kekule: string,
  caption = "",
  references: SectionReference[] = [],
  schemeId?: string | null,
): DocNode {
  return {
    type: "reactionScheme",
    attrs: {
      schemeId: schemeId ?? createId("scheme"),
      kekule,
      caption,
      references,
      width: "full",
    },
  };
}

export function emptyReactionDoc(): ReactionDoc {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

// ============ 旧数据组装 ============

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  times: "×",
  rarr: "→",
  larr: "←",
  deg: "°",
  plusmn: "±",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, code: string) => {
    if (code.startsWith("#x") || code.startsWith("#X")) {
      const n = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    if (code.startsWith("#")) {
      const n = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

const BLOCK_TAGS = "p|h[1-6]|blockquote|pre|div";
const BLOCK_RE = new RegExp("<(" + BLOCK_TAGS + ")\\b[^>]*>([\\s\\S]*?)<\\/\\1>", "gi");

function parseInline(html: string): DocNode[] {
  const tokens = html.match(/<[^>]*>|[^<]+/g) ?? [];
  const out: DocNode[] = [];
  const stack: { tag: string; mark?: DocMark }[] = [];

  const activeMarks = (): DocMark[] => {
    const marks: DocMark[] = [];
    for (const item of stack) if (item.mark) marks.push(item.mark);
    return marks;
  };

  const readMark = (tag: string, attrs: string): DocMark | undefined => {
    if (tag === "strong" || tag === "b") return { type: "bold" };
    if (tag === "em" || tag === "i") return { type: "italic" };
    if (tag === "s" || tag === "strike" || tag === "del") return { type: "strike" };
    if (tag === "u") return { type: "underline" };
    if (tag === "sub") return { type: "subscript" };
    if (tag === "sup") return { type: "superscript" };
    if (tag === "code") return { type: "code" };
    if (tag === "a") {
      const href = attrs.match(/href\s*=\s*"([^"]*)"/i)?.[1];
      if (href) return { type: "link", attrs: { href: decodeEntities(href) } };
    }
    return undefined;
  };

  for (const token of tokens) {
    if (token.startsWith("</")) {
      const tag = token.slice(2, -1).trim().toLowerCase();
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]?.tag === tag) {
          stack.splice(i, 1);
          break;
        }
      }
      continue;
    }

    if (token.startsWith("<")) {
      const m = token.match(/^<\s*([a-zA-Z0-9]+)([\s\S]*?)\/?>$/);
      if (!m) continue;
      const tag = (m[1] ?? "").toLowerCase();
      const attrs = m[2] ?? "";
      if (tag === "br") {
        out.push({ type: "hardBreak" });
        continue;
      }
      if (
        ["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre"].includes(
          tag,
        )
      ) {
        continue;
      }
      const mark = readMark(tag, attrs);
      if (mark) stack.push({ tag, mark });
      continue;
    }

    const text = decodeEntities(token);
    if (!text) continue;
    const node: DocNode = { type: "text", text };
    const marks = activeMarks();
    if (marks.length > 0) node.marks = marks;
    out.push(node);
  }

  return out;
}

function paragraphFromInline(nodes: DocNode[]): DocNode {
  return nodes.length > 0 ? { type: "paragraph", content: nodes } : { type: "paragraph" };
}

function plainTextToNodes(text: string): DocNode[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const out: DocNode[] = [];
  for (const block of normalized.split(/\n{2,}/)) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const content: DocNode[] = [];
    trimmed.split("\n").forEach((line, index) => {
      if (index > 0) content.push({ type: "hardBreak" });
      if (line) content.push({ type: "text", text: line });
    });
    out.push(content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" });
  }
  return out;
}

/** 把旧 section_description.description（Tiptap HTML 或纯文本）转成文档块。 */
export function descriptionToNodes(description: unknown): DocNode[] {
  if (typeof description !== "string") return [];
  const html = description.trim();
  if (!html) return [];
  if (!/[<>]/.test(html)) return plainTextToNodes(html);

  const blocks: DocNode[] = [];
  let lastIndex = 0;
  BLOCK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = BLOCK_RE.exec(html))) {
    const before = html.slice(lastIndex, match.index).trim();
    if (before) {
      const inline = parseInline(before);
      if (inline.length > 0) blocks.push(paragraphFromInline(inline));
    }

    const tag = (match[1] ?? "p").toLowerCase();
    const inner = match[2] ?? "";
    const inline = parseInline(inner);

    if (tag === "p" || tag === "div") {
      if (inline.length > 0 || inner.trim()) blocks.push(paragraphFromInline(inline));
    } else if (tag.startsWith("h")) {
      const level = Number(tag.slice(1)) || 3;
      blocks.push({ type: "heading", attrs: { level }, content: inline });
    } else if (tag === "blockquote") {
      blocks.push({ type: "blockquote", content: [paragraphFromInline(inline)] });
    } else if (tag === "pre") {
      const text = decodeEntities(inner.replace(/<[^>]*>/g, ""));
      blocks.push({ type: "codeBlock", content: text ? [{ type: "text", text }] : [] });
    }

    lastIndex = BLOCK_RE.lastIndex;
  }

  const after = html.slice(lastIndex).trim();
  if (after) {
    const inline = parseInline(after);
    if (inline.length > 0) blocks.push(paragraphFromInline(inline));
  }

  if (blocks.length === 0) {
    const inline = parseInline(html.replace(/<[^>]*>/g, ""));
    if (inline.length > 0) blocks.push(paragraphFromInline(inline));
  }

  return blocks;
}

export function parseReference(raw: unknown): SectionReference | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;

  let book = "";
  let page = text;

  if (text.includes(":")) {
    const index = text.indexOf(":");
    book = text.slice(0, index).trim();
    page = text.slice(index + 1).trim();
  } else if (text.includes("陆涛")) {
    book = "陆涛第九版《有机化学》";
    page = text
      .replace(/.*?陆涛.*?有机化学》?/, "")
      .replace(/^第/, "")
      .replace(/页$/, "")
      .trim();
  } else if (text.includes("邢其毅")) {
    book = "邢其毅第四版《基础有机化学》";
    page = text
      .replace(/.*?邢其毅.*?基础有机化学》?/, "")
      .replace(/^第/, "")
      .replace(/页$/, "")
      .trim();
  } else {
    page = text.replace(/^第/, "").replace(/页$/, "").trim();
  }

  if (!book && !page) return null;
  return { book, page, note: "" };
}

function collectReferences(descriptions: unknown): SectionReference[] {
  if (!Array.isArray(descriptions)) return [];
  const seen = new Set<string>();
  const out: SectionReference[] = [];

  for (const item of descriptions) {
    if (!isRecord(item)) continue;
    const ref = parseReference(item.refPageNo);
    if (!ref) continue;
    const key = ref.book + "\u0000" + ref.page;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }

  return out;
}

function normalizeReferences(value: unknown): SectionReference[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      book: typeof item.book === "string" ? item.book : "",
      page: typeof item.page === "string" ? item.page : "",
      note: typeof item.note === "string" ? item.note : "",
    }))
    .filter((item) => item.book || item.page || item.note);
}

function headingNode(text: string, level = 2): DocNode {
  return { type: "heading", attrs: { level }, content: [{ type: "text", text }] };
}

/** 旧结构（一个 reaction 的 sections）组装成 v3 单文档。 */
function sectionLabel(sectionType: string): string {
  return sectionType === "通式与概述" ? "概述" : sectionType;
}

function sectionTypeOf(section: Record<string, any>): string {
  return typeof section.sectionType === "string" && section.sectionType
    ? section.sectionType
    : "其它";
}

/** 把连续的同类型小节合并成一组，避免迁移后出现多个同名 H2。 */
function groupSections<T>(sections: T[], typeOf: (section: T) => string): { type: string; items: T[] }[] {
  const groups: { type: string; items: T[] }[] = [];
  for (const section of sections) {
    const type = typeOf(section);
    const existing = groups.find((group) => group.type === type);
    if (existing) existing.items.push(section);
    else groups.push({ type, items: [section] });
  }
  return groups;
}

function dedupeReferences(references: SectionReference[]): SectionReference[] {
  const seen = new Set<string>();
  const out: SectionReference[] = [];
  for (const reference of references) {
    const key = reference.book + "\u0000" + reference.page + "\u0000" + reference.note;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(reference);
  }
  return out;
}

export function legacySectionsToDoc(sections: unknown): ReactionDoc {
  if (!Array.isArray(sections) || sections.length === 0) return emptyReactionDoc();

  const sourceSections = sections.filter(isRecord);
  const groups = groupSections(sourceSections, sectionTypeOf);
  const onlyGeneric = groups.length === 1 && groups[0]?.type === "通式与概述";
  const content: DocNode[] = [];

  groups.forEach((group, groupIndex) => {
    if (!(onlyGeneric && groupIndex === 0)) {
      content.push(headingNode(sectionLabel(group.type), 2));
    }
    const groupStart = content.length;

    for (const section of group.items) {
      const sectionReferences = dedupeReferences(
        collectReferences(Array.isArray(section.descriptions) ? section.descriptions : []),
      );
      const reactions = Array.isArray(section.reactions) ? section.reactions : [];
      for (const reaction of reactions) {
        if (isRecord(reaction) && typeof reaction.value === "string" && reaction.value.trim()) {
          content.push(
            createSchemeNode(
              reaction.value,
              "",
              sectionReferences,
              typeof reaction.id === "string" ? reaction.id : null,
            ),
          );
        }
      }

      const descriptions = Array.isArray(section.descriptions) ? section.descriptions : [];
      for (const description of descriptions) {
        if (isRecord(description)) {
          content.push(...descriptionToNodes(description.description));
        }
      }

      // 旧小节可能只有文字或空画布。出处仍属于这个小节，不能挂到下一张图。
      if (sectionReferences.length && !reactions.some((r) => typeof r?.value === "string" && r.value.trim())) {
        content.push(paragraphFromInline([{
          type: "text",
          text: "参考：" + sectionReferences.map(referenceToText).join("；"),
        }]));
      }
    }

    if (content.length === groupStart) {
      content.push({ type: "paragraph" });
    }
  });

  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

/** 是否还是 v2 的“小节容器”文档。 */
export function isV2Doc(doc: unknown): boolean {
  if (!isRecord(doc) || !Array.isArray(doc.content)) return false;
  return doc.content.some((node) => isRecord(node) && node.type === "reactionSection");
}

/** 把 v2 的 reactionSection 文档转成 v3 的 heading + 正文。 */
export function v2ToV3Doc(doc: ReactionDoc): ReactionDoc {
  if (!isV2Doc(doc)) return doc;

  const sections = doc.content.filter((node) => node.type === "reactionSection");
  const sectionType = (section: DocNode): string => {
    const attrs = isRecord(section.attrs) ? section.attrs : {};
    return typeof attrs.sectionType === "string" && attrs.sectionType
      ? attrs.sectionType
      : "其它";
  };
  const groups = groupSections(sections, sectionType);
  const onlyGeneric = groups.length === 1 && groups[0]?.type === "通式与概述";
  const content: DocNode[] = [];

  groups.forEach((group, groupIndex) => {
    if (!(onlyGeneric && groupIndex === 0)) {
      content.push(headingNode(sectionLabel(group.type), 2));
    }
    const groupStart = content.length;

    for (const section of group.items) {
      const attrs = isRecord(section.attrs) ? section.attrs : {};
      const sectionReferences = normalizeReferences(attrs.references);
      for (const child of section.content ?? []) {
        if (child.type === "reactionScheme") {
          const ownReferences = normalizeReferences(child.attrs?.references);
          content.push({
            ...child,
            attrs: {
              ...(child.attrs ?? {}),
              references: ownReferences.length ? ownReferences : sectionReferences,
            },
          });
        } else {
          content.push(child);
        }
      }
    }

    if (content.length === groupStart) {
      content.push({ type: "paragraph" });
    }
  });

  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

// ============ 读取辅助 ============

function walkDoc(nodes: DocNode[] | undefined, visit: (node: DocNode) => void): void {
  if (!nodes) return;
  for (const node of nodes) {
    visit(node);
    walkDoc(node.content, visit);
  }
}

function referenceToText(reference: SectionReference): string {
  return [reference.book, reference.page].filter(Boolean).join(":");
}

export function docToText(doc: ReactionDoc | null | undefined): string {
  if (!doc || !Array.isArray(doc.content)) return "";
  const parts: string[] = [];

  const walk = (node: DocNode): void => {
    if (node.type === "text" && typeof node.text === "string") {
      parts.push(node.text);
      return;
    }
    if (node.type === "hardBreak") {
      parts.push("\n");
      return;
    }
    if (node.type === "reactionScheme") {
      const caption = typeof node.attrs?.caption === "string" ? node.attrs.caption.trim() : "";
      parts.push(caption ? "\n[反应式: " + caption + "]\n" : "\n[反应式]\n");
      const refs = normalizeReferences(node.attrs?.references);
      if (refs.length > 0) {
        parts.push("参考：" + refs.map(referenceToText).join("；") + "\n");
      }
      return;
    }
    for (const child of node.content ?? []) walk(child);
    if (
      ["paragraph", "heading", "listItem", "blockquote", "codeBlock", "bulletList", "orderedList"].includes(
        node.type,
      )
    ) {
      parts.push("\n");
    }
  };

  for (const node of doc.content) walk(node);
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function firstSchemeKekule(doc: ReactionDoc | null | undefined): string | null {
  if (!doc) return null;
  let found: string | null = null;
  walkDoc(doc.content, (node) => {
    if (found) return;
    if (node.type === "reactionScheme") {
      const value = node.attrs?.kekule;
      if (typeof value === "string" && value.trim()) found = value;
    }
  });
  return found;
}

export function localizeReactionDoc(doc: ReactionDoc, locale: Locale): ReactionDoc {
  if (locale === "zh") return doc;
  const clone = JSON.parse(JSON.stringify(doc)) as ReactionDoc;

  for (const node of clone.content) {
    if (node.type !== "heading") continue;
    const children = node.content ?? [];
    if (children.length !== 1 || children[0]?.type !== "text") continue;
    const text = children[0].text ?? "";
    const translated = localizeEnum(text, locale);
    if (translated && translated !== text) {
      children[0].text = translated;
    }
  }

  return clone;
}

export function localizeConditions(
  conditions: ReactionConditions,
  locale: Locale,
): ReactionConditions {
  if (locale === "zh") return conditions;
  const out = { ...conditions };
  for (const field of CONDITION_FIELDS) {
    out[field] = localizeEnum(out[field], locale) ?? out[field];
  }
  return out;
}

export function getDocSummary(doc: ReactionDoc | null | undefined, maxLength = 180): string {
  const text = docToText(doc).replace(/\s+/g, " ").trim();
  return text.length > maxLength ? text.slice(0, maxLength) + "…" : text;
}

/** 接受 KCJ 原生对象，排除空白文档。 */
export function hasKekuleContent(value: unknown): boolean {
  if (typeof value !== "string" || !value.includes("Kekule.")) return false;
  try {
    const doc = JSON.parse(value);
    if (!isRecord(doc)) return false;
    const items = doc.root?.children?.items ?? doc.root?.items ?? doc.items;
    if (Array.isArray(items)) {
      return items.some((item) => typeof item?.__type__ === "string" && item.__type__.startsWith("Kekule."));
    }
    // A standalone molecule, reaction, image or other native object
    // can also be the root of a KCJ file.
    return typeof doc.__type__ === "string" && doc.__type__.startsWith("Kekule.") &&
      !["Kekule.ChemDocument", "Kekule.ChemSpace", "Kekule.ChemObjList"].includes(doc.__type__);
  } catch {
    return false;
  }
}

// ============ 校验 ============

const MAX_DOC_BYTES = 4 * 1024 * 1024;
const MAX_SCHEMES = 100;
const MAX_SCHEME_BYTES = 300 * 1024;
const ALLOWED_NODE_TYPES = new Set([
  "doc",
  "paragraph",
  "heading",
  "text",
  "hardBreak",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "reactionScheme",
]);
const ALLOWED_MARK_TYPES = new Set([
  "bold",
  "italic",
  "strike",
  "code",
  "subscript",
  "superscript",
  "link",
  "underline",
  "textStyle",
]);

function assertNode(node: unknown, depth: number, counters: { schemes: number }): void {
  if (!isRecord(node)) throw new Error("正文节点格式不正确");
  if (typeof node.type !== "string" || !ALLOWED_NODE_TYPES.has(node.type)) {
    throw new Error("正文包含不支持的节点类型：" + String(node.type));
  }
  if (depth > 30) throw new Error("正文嵌套层级过深");

  if (node.type === "text") {
    if (typeof node.text !== "string" || node.text.length > 100_000) {
      throw new Error("正文文本过长");
    }
  }

  if (node.type === "heading") {
    const level = (node.attrs as Record<string, unknown> | undefined)?.level;
    if (typeof level !== "number" || level < 1 || level > 4) {
      throw new Error("标题层级必须为 1-4");
    }
  }

  if (node.type === "reactionScheme") {
    counters.schemes += 1;
    if (counters.schemes > MAX_SCHEMES) throw new Error("反应式数量过多");
    const attrs = node.attrs;
    if (!isRecord(attrs) || !hasKekuleContent(attrs.kekule)) {
      throw new Error("反应式内容为空");
    }
    if (typeof attrs.kekule === "string" && attrs.kekule.length > MAX_SCHEME_BYTES) {
      throw new Error("单个反应式过大");
    }
    if (attrs.caption !== undefined && typeof attrs.caption !== "string") {
      throw new Error("反应式图注格式不正确");
    }
    if (typeof attrs.caption === "string" && attrs.caption.length > 500) {
      throw new Error("反应式图注过长");
    }
    if (attrs.references !== undefined && !Array.isArray(attrs.references)) {
      throw new Error("反应式参考出处格式不正确");
    }
    for (const ref of (attrs.references ?? []) as unknown[]) {
      if (!isRecord(ref)) throw new Error("反应式参考出处格式不正确");
      if (
        (ref.book !== undefined && typeof ref.book !== "string") ||
        (ref.page !== undefined && typeof ref.page !== "string") ||
        (ref.note !== undefined && typeof ref.note !== "string")
      ) {
        throw new Error("反应式参考出处格式不正确");
      }
    }
  }

  if (node.marks !== undefined) {
    if (!Array.isArray(node.marks)) throw new Error("正文标记格式不正确");
    for (const mark of node.marks) {
      if (!isRecord(mark) || typeof mark.type !== "string" || !ALLOWED_MARK_TYPES.has(mark.type)) {
        throw new Error("正文包含不支持的格式标记");
      }
    }
  }

  if (node.content !== undefined) {
    if (!Array.isArray(node.content)) throw new Error("正文子节点格式不正确");
    for (const child of node.content) assertNode(child, depth + 1, counters);
  }
}

/** 校验前端提交的整篇 v3 文档；失败时抛错，由路由转成 400。 */
export function assertReactionDoc(doc: unknown): asserts doc is ReactionDoc {
  if (!isRecord(doc) || doc.type !== "doc" || !Array.isArray(doc.content)) {
    throw new Error("正文必须是 Tiptap doc 文档");
  }
  if (doc.content.length === 0) throw new Error("正文不能为空");
  if (doc.content.some((node) => isRecord(node) && node.type === "reactionSection")) {
    throw new Error("v2 小节文档需要先升级到 v3");
  }

  const counters = { schemes: 0 };
  for (const node of doc.content) {
    assertNode(node, 0, counters);
  }

  if (JSON.stringify(doc).length > MAX_DOC_BYTES) {
    throw new Error("正文体积过大");
  }
}

export function isReactionDoc(value: unknown): value is ReactionDoc {
  try {
    assertReactionDoc(value);
    return true;
  } catch {
    return false;
  }
}

/** 优先使用 v3 文档；v2 自动升级；没有则从旧 sections 组装。 */
export function ensureReactionDoc(
  content: unknown,
  legacySections: unknown,
): ReactionDoc {
  if (isRecord(content) && content.type === "doc" && Array.isArray(content.content)) {
    const doc = content as ReactionDoc;
    if (isV2Doc(doc)) return v2ToV3Doc(doc);
    if (isReactionDoc(doc)) return doc;
  }
  return legacySectionsToDoc(legacySections);
}
