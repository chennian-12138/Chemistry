"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { Pencil, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Composer,
  Viewer,
  type ComposerRef,
} from "hcqr.js";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SchemeMetaDialog } from "./SchemeMetaDialog";
import {
  hasKekuleContent,
  normalizeReferences,
  type SchemeAttrs,
  type SectionReference,
} from "@/types/reaction-doc";

function formatReference(reference: SectionReference): string {
  const base = [reference.book, reference.page].filter(Boolean).join(" ");
  return reference.note ? base + "（" + reference.note + "）" : base;
}

export function ReactionSchemeView({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}: ReactNodeViewProps) {
  const [metaOpen, setMetaOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const composerRef = useRef<ComposerRef>(null);
  const editedKcj = useRef<string | null>(null);
  const closing = useRef(false);
  const editable = editor.isEditable;
  const attrs = node.attrs as Partial<SchemeAttrs>;
  const kekule = typeof attrs.kekule === "string" ? attrs.kekule : "";
  const caption = typeof attrs.caption === "string" ? attrs.caption : "";
  const references = normalizeReferences(attrs.references);
  const hasScheme = hasKekuleContent(kekule);

  const actions = editable && (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        title="图注与参考"
        aria-label="图注与参考"
        onClick={() => setMetaOpen(true)}
      >
        <Settings2 className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        title="删除反应式"
        aria-label="删除反应式"
        data-danger=""
        className="text-muted-foreground hover:text-destructive"
        onClick={() => deleteNode()}
      >
        <Trash2 className="size-4" />
      </Button>
    </>
  );

  return (
    <NodeViewWrapper
      contentEditable={false}
      className={
        "reaction-scheme group my-5 rounded-md transition-shadow " +
        (editable && selected ? "ring-1 ring-primary/40" : "")
      }
      data-type="reaction-scheme"
    >
      <div className="relative">
        {hasScheme ? (
          <div className="w-full overflow-hidden rounded-md border bg-background">
            <Viewer
              value={kekule}
              ariaLabel="反应式"
              enableEdit={editable}
              onEdit={() => setEditorOpen(true)}
              toolbarActions={actions}
              autoSize
              className="w-full"
            />
          </div>
        ) : editable ? (
          <>
            <div className="absolute right-1 top-1 flex gap-0.5">
              {actions}
            </div>
            <button
              type="button"
              className="flex min-h-28 w-full items-center justify-center gap-2 rounded-md border border-dashed bg-muted/20 text-sm text-muted-foreground hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => setEditorOpen(true)}
            >
              <Pencil className="size-4" />
              绘制反应式
            </button>
          </>
        ) : null}
      </div>

      {(caption || references.length > 0) && (
        <div
          className="reaction-figure-caption mt-2 text-center text-[9pt] leading-relaxed text-gray-500"
          style={{ fontFamily: "var(--font-song)" }}
        >
          {caption && <div>{caption}</div>}
          {references.length > 0 && (
            <div>参考：{references.map(formatReference).join("；")}</div>
          )}
        </div>
      )}

      {editable && (
        <Dialog
          // Kekule's floating text and atom setters are mounted on body.
          modal={false}
          open={editorOpen}
          onOpenChange={async (open) => {
            if (!open) {
              if (closing.current) return;
              closing.current = true;
              try {
                const canvas = composerRef.current;
                const value = (await canvas?.flush()) ?? editedKcj.current ??
                  (!kekule ? await canvas?.getKCJ() : null);
                if (value !== null && value !== undefined) {
                  const next = hasKekuleContent(value) ? value : "";
                  if (next !== kekule) updateAttributes({ kekule: next });
                }
              } catch (error) {
                console.error("Failed to flush reaction scheme:", error);
                toast.error("反应式未能保存，请重试。");
                return;
              } finally {
                closing.current = false;
              }
              editedKcj.current = null;
            }
            setEditorOpen(open);
          }}
        >
          {editorOpen && createPortal(<div className="fixed inset-0 z-50 bg-black/50" />, document.body)}
          <DialogContent
            onInteractOutside={(event) => {
              if ((event.target as Element)?.closest?.(".K-Top-Layer, .K-Widget")) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              if (document.querySelector(".K-Top-Layer .K-Show-Popup, .hq-root :is(.hq-panel, .hq-menu, .hc-viewer-zoom-panel), .hq-root[data-max]")) event.preventDefault();
            }}
            aria-describedby={undefined}
            className="flex max-w-none flex-col gap-2 p-3 sm:max-w-none"
            style={{
              width: "min(94vw, 1400px, calc((100vh - 120px) * 16 / 9))",
              aspectRatio: "16 / 9",
            }}
          >
            <DialogHeader className="px-1">
              <DialogTitle>编辑反应式</DialogTitle>
            </DialogHeader>
            <div className="min-h-0 w-full flex-1 overflow-hidden rounded-md border bg-white">
              <Composer
                ref={composerRef}
                value={kekule || undefined}
                onChange={(kcj) => { editedKcj.current = kcj; }}
                className="h-full w-full"
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {editable && (
        <SchemeMetaDialog
          open={metaOpen}
          onOpenChange={setMetaOpen}
          caption={caption}
          references={references}
          onSave={({ caption: nextCaption, references: nextReferences }) => {
            updateAttributes({ caption: nextCaption, references: nextReferences });
          }}
        />
      )}
    </NodeViewWrapper>
  );
}
