"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import type { AnyExtension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Placeholder from "@tiptap/extension-placeholder";
import {
  Color,
  FontFamily,
  FontSize,
  LineHeight,
  TextStyle,
} from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { EditorToolbar } from "./EditorToolbar";
import { ParagraphFormat } from "./paragraph-format";
import { ReactionSchemeNode } from "./reaction-scheme-node";
import {
  emptyReactionDoc,
  ensureLeadingParagraph,
  isReactionDoc,
  type ReactionDoc,
} from "@/types/reaction-doc";

function WordCount({ editor }: { editor: Editor }) {
  const count = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current.state.doc.textContent.replace(/\s/g, "").length,
  });
  return <span>{count} 字</span>;
}

function applyHeadingIds(editor: Editor) {
  const headings = editor.view.dom.querySelectorAll("h2,h3,h4");
  headings.forEach((heading, index) => {
    heading.setAttribute("id", "heading-" + index);
  });
}

export function ReactionDocumentEditor({
  value,
  onChange,
  editable = true,
  framed = true,
  title,
  className = "",
}: {
  value: ReactionDoc;
  onChange: (doc: ReactionDoc) => void;
  editable?: boolean;
  framed?: boolean;
  title?: string;
  className?: string;
}) {
  const [preview, setPreview] = useState<ReactionDoc | null>(null);
  const [narrow, setNarrow] = useState(false);
  const normalizedValue = useMemo(() => ensureLeadingParagraph(value), [value]);
  const lastEmittedValue = useRef<ReactionDoc | null>(null);

  const extensions = useMemo(() => {
    const base: AnyExtension[] = [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
      }),
      Subscript,
      Superscript,
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      LineHeight.configure({ types: ["heading", "paragraph"] }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      ParagraphFormat,
      ReactionSchemeNode,
    ];

    if (editable) {
      base.splice(
        2,
        0,
        Placeholder.configure({
          placeholder: "从这里开始写反应介绍，或插入反应式……",
        }),
      );
    }
    return base;
  }, [editable]);

  const editor = useEditor({
    extensions,
    content: normalizedValue,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "reaction-doc outline-none" + (editable ? " min-h-[360px]" : ""),
        spellcheck: "false",
      },
    },
    onUpdate: ({ editor: current }) => {
      const doc = current.getJSON() as ReactionDoc;
      lastEmittedValue.current = doc;
      onChange(doc);
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (value !== lastEmittedValue.current) {
      const incoming = editor.schema.nodeFromJSON(normalizedValue);
      if (!editor.state.doc.eq(incoming)) {
        editor.commands.setContent(incoming, { emitUpdate: false });
      }
    }
    if (!editable) {
      const frame = window.requestAnimationFrame(() => applyHeadingIds(editor));
      return () => window.cancelAnimationFrame(frame);
    }
  }, [editor, editable, normalizedValue, value]);

  if (!editor) {
    return (
      <div
        className={
          "flex min-h-[300px] items-center justify-center text-sm text-muted-foreground " +
          className
        }
      >
        编辑器加载中…
      </div>
    );
  }

  return (
    <div className={className}>
      {editable && (
        <EditorToolbar
          editor={editor}
          onPreview={() => setPreview(editor.getJSON() as ReactionDoc)}
        />
      )}
      <div
        className={
          "reaction-page mx-auto w-full px-3 py-6 text-card-foreground sm:px-8 sm:py-10 md:px-12 md:py-12 " +
          (framed ? "rounded-sm border bg-card shadow-sm" : "bg-card")
        }
      >
        {title && <h1 className="reaction-title mb-8">{title}</h1>}
        <EditorContent editor={editor} />
      </div>
      {editable && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-2 pt-3 font-sans text-xs text-muted-foreground">
          <WordCount editor={editor} />
          <span>Enter 分段　Shift + Enter 换行　Tab 首行缩进</span>
        </div>
      )}
      {preview && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPreview(null);
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            className="flex h-[90dvh] flex-col gap-0 overflow-hidden bg-muted p-0 sm:max-w-5xl"
          >
            <DialogHeader className="flex-row items-center gap-4 border-b bg-background px-5 py-3">
              <DialogTitle>正文预览</DialogTitle>
              <div className="flex gap-1 rounded-md bg-muted p-1 font-sans">
                {["电脑", "手机"].map((name, index) => (
                  <Button
                    type="button"
                    size="xs"
                    key={name}
                    aria-pressed={narrow === !!index}
                    variant={narrow === !!index ? "outline" : "ghost"}
                    onClick={() => setNarrow(!!index)}
                  >
                    {name}
                  </Button>
                ))}
              </div>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
              <div
                className={
                  narrow ? "reaction-mobile-preview mx-auto max-w-[390px]" : ""
                }
              >
                <ReactionDocumentEditor
                  value={preview}
                  title={title}
                  editable={false}
                  onChange={() => {}}
                />
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** 阅读/审核态的只读文档渲染：反应式节点内部使用 hcqr.js Viewer。 */
export function ReactionContent({
  doc,
  className = "",
}: {
  doc: ReactionDoc | null | undefined;
  className?: string;
}) {
  const safeDoc = isReactionDoc(doc) ? doc : emptyReactionDoc();
  return (
    <ReactionDocumentEditor
      value={safeDoc}
      onChange={() => {}}
      editable={false}
      className={className}
    />
  );
}
