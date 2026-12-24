import { mergeAttributes, Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { ReactionSchemeView } from "./ReactionSchemeView";

/**
 * 正文里的一个反应式卡片。
 * atom = 不可编辑内部结构；整个 Kekulé JSON 作为属性保存，阅读时交给 Viewer。
 */
export const ReactionSchemeNode = Node.create({
  name: "reactionScheme",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      schemeId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-scheme-id"),
        renderHTML: (attributes) =>
          attributes.schemeId ? { "data-scheme-id": attributes.schemeId } : {},
      },
      kekule: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-kekule") || "",
        renderHTML: (attributes) => ({ "data-kekule": attributes.kekule || "" }),
      },
      caption: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-caption") || "",
        renderHTML: (attributes) => ({ "data-caption": attributes.caption || "" }),
      },
      references: {
        default: [],
        parseHTML: (element) => {
          const raw = element.getAttribute("data-references");
          if (!raw) return [];
          try {
            return JSON.parse(raw);
          } catch {
            return [];
          }
        },
        renderHTML: (attributes) => ({
          "data-references": JSON.stringify(attributes.references ?? []),
        }),
      },
      width: {
        default: "full",
        parseHTML: (element) => element.getAttribute("data-width") || "full",
        renderHTML: (attributes) => ({ "data-width": attributes.width || "full" }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="reaction-scheme"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "reaction-scheme" }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ReactionSchemeView, {
      update: ({ oldNode, newNode, updateProps }) => {
        if (!oldNode.eq(newNode)) updateProps();
        return true;
      },
      // 缩放输入框和画布自行处理输入，避免 ProseMirror 同时修改正文。
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return !!target?.closest?.("button, .hc-viewer-toolbar, .K-Widget, .K-Chem-Viewer, [role='dialog']");
      },
    });
  },
});
