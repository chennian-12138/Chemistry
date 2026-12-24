// 前端共享的 v3 反应文档类型与旧数据转换。
// 后端 backend/lib/reaction-doc.ts 是同一套结构的镜像；改结构时两边一起改。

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

/** 旧小节类型；v3 只用于迁移，不再限制标题文字。 */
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

export type SectionReference = {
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

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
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

export function isReactionDoc(value: unknown): value is ReactionDoc {
  if (!value || typeof value !== "object") return false;
  const doc = value as { type?: unknown; content?: unknown };
  return doc.type === "doc" && Array.isArray(doc.content) && doc.content.length > 0;
}

// ============ 旧数据转换（本地草稿 / 兜底） ============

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

export function normalizeReferences(value: unknown): SectionReference[] {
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

function headingNode(text: string, level = 2): DocNode {
  return { type: "heading", attrs: { level }, content: [{ type: "text", text }] };
}

function sectionLabel(sectionType: string): string {
  return sectionType === "通式与概述" ? "概述" : sectionType;
}

function sectionTypeOf(section: Record<string, any>): string {
  return typeof section.sectionType === "string" && section.sectionType
    ? section.sectionType
    : "其它";
}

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

      // 本地旧草稿没有反应式时，在原小节末尾保留出处。
      if (sectionReferences.length && !reactions.some((r) => typeof r?.value === "string" && r.value.trim())) {
        content.push(paragraphFromInline([{
          type: "text",
          text: "参考：" + sectionReferences.map((ref) => [ref.book, ref.page].filter(Boolean).join(":")).join("；"),
        }]));
      }
    }

    if (content.length === groupStart) content.push({ type: "paragraph" });
  });

  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

export function isV2Doc(doc: unknown): boolean {
  if (!isRecord(doc) || !Array.isArray(doc.content)) return false;
  return doc.content.some((node) => isRecord(node) && node.type === "reactionSection");
}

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

    if (content.length === groupStart) content.push({ type: "paragraph" });
  });

  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

/** 文档第一块如果是反应式，补一个空段落，保证前面有光标可以写文字。 */
export function ensureLeadingParagraph(doc: ReactionDoc): ReactionDoc {
  if (doc.content.length === 0) return emptyReactionDoc();
  if (doc.content[0]?.type === "reactionScheme") {
    return { type: "doc", content: [{ type: "paragraph" }, ...doc.content] };
  }
  return doc;
}

export function normalizeReactionDoc(content: unknown, legacySections: unknown): ReactionDoc {
  if (isRecord(content) && content.type === "doc" && Array.isArray(content.content)) {
    const doc = content as ReactionDoc;
    if (isV2Doc(doc)) return v2ToV3Doc(doc);
    if (isReactionDoc(doc)) return doc;
  }
  return legacySectionsToDoc(legacySections);
}

// ============ 读取辅助 ============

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
        parts.push("参考：" + refs.map((ref) => [ref.book, ref.page].filter(Boolean).join(":")).join("；") + "\n");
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

export function getDocSummary(doc: ReactionDoc | null | undefined, maxLength = 180): string {
  const text = docToText(doc).replace(/\s+/g, " ").trim();
  return text.length > maxLength ? text.slice(0, maxLength) + "…" : text;
}

export function hasDocContent(doc: ReactionDoc | null | undefined): boolean {
  if (!doc) return false;
  let found = false;
  const walk = (nodes: DocNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      if (found) return;
      if (node.type === "text" && typeof node.text === "string" && node.text.trim()) {
        found = true;
        return;
      }
      if (
        node.type === "reactionScheme" &&
        typeof node.attrs?.kekule === "string" &&
        node.attrs.kekule.trim()
      ) {
        found = true;
        return;
      }
      walk(node.content);
    }
  };
  walk(doc.content);
  return found;
}

/** 提交前去掉还没画内容的空反应式占位，避免后端校验失败。 */
export function pruneEmptySchemes(doc: ReactionDoc): ReactionDoc {
  const walk = (nodes: DocNode[] | undefined): DocNode[] => {
    const out: DocNode[] = [];
    for (const node of nodes ?? []) {
      if (node.type === "reactionScheme" && !hasKekuleContent(node.attrs?.kekule)) {
        continue;
      }
      out.push({
        ...node,
        ...(node.content ? { content: walk(node.content) } : {}),
      });
    }
    return out;
  };
  return { type: "doc", content: walk(doc.content) };
}

export function firstSchemeKekule(doc: ReactionDoc | null | undefined): string | null {
  if (!doc) return null;
  let found: string | null = null;
  const walk = (nodes: DocNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      if (found) return;
      if (node.type === "reactionScheme") {
        const value = node.attrs?.kekule;
        if (typeof value === "string" && value.trim()) found = value;
      }
      walk(node.content);
    }
  };
  walk(doc.content);
  return found;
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

/** 从文档里收集标题（给目录/导航用）。 */
export function collectHeadings(doc: ReactionDoc | null | undefined): { text: string; level: number; index: number }[] {
  if (!doc) return [];
  const headings: { text: string; level: number; index: number }[] = [];
  let index = 0;
  const textOf = (nodes: DocNode[] | undefined): string => {
    let text = "";
    for (const node of nodes ?? []) {
      if (node.type === "text") text += node.text ?? "";
      else text += textOf(node.content);
    }
    return text;
  };
  for (const node of doc.content) {
    if (node.type === "heading") {
      const level = Number(node.attrs?.level ?? 2);
      if (level >= 2 && level <= 4) {
        headings.push({ text: textOf(node.content).trim(), level, index });
        index += 1;
      }
    }
  }
  return headings;
}
