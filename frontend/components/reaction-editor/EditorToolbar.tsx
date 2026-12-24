"use client";

import { useState, type ReactNode } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Eraser,
  Eye,
  FlaskConical,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { createSchemeNode } from "@/types/reaction-doc";
import {
  fonts,
  formatParagraphs,
  readSelection,
  resetParagraph,
} from "./paragraph-format";
import { FormatPicker } from "./FormatPicker";

const fontNames = {
  song: "宋体",
  hei: "黑体",
  yahei: "微软雅黑",
  kai: "楷体",
  fang: "仿宋",
  tnr: "Times New Roman",
  arial: "Arial",
  courier: "Courier New",
};
const alignments = [
  ["left", "左对齐", AlignLeft],
  ["center", "居中", AlignCenter],
  ["right", "右对齐", AlignRight],
  ["justify", "两端对齐", AlignJustify],
] as const;
const colors = [
  "#000000",
  "#374151",
  "#64748b",
  "#dc2626",
  "#d97706",
  "#16a34a",
  "#0891b2",
  "#2563eb",
  "#9333ea",
  "#be185d",
];

function Tool({
  title,
  active,
  onClick,
  children,
  disabled,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      className="aria-pressed:bg-primary/10 aria-pressed:text-primary"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-border" />;
}

function ColorPicker({
  editor,
  color,
}: {
  editor: Editor;
  color?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const apply = (value?: string) => {
    setOpen(false);
    const chain = editor.chain().focus();
    if (value) chain.setColor(value).run();
    else chain.unsetColor().run();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          title="字体颜色"
          aria-label="字体颜色"
        >
          <Baseline style={{ color: color || "currentColor" }} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-48 space-y-3 p-3 font-sans text-xs"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="grid grid-cols-5 gap-2">
          {colors.map((item) => (
            <button
              key={item}
              type="button"
              aria-label={"颜色 " + item}
              onClick={() => apply(item)}
              className="size-6 rounded-full hover:ring-2 hover:ring-ring hover:ring-offset-1"
              style={{ backgroundColor: item }}
            />
          ))}
        </div>
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => apply()}>
            自动颜色
          </button>
          <label className="flex cursor-pointer items-center gap-1">
            自定义
            <input
              type="color"
              className="size-6"
              defaultValue={color?.match(/^#[\da-f]{6}$/i)?.[0] || "#000000"}
              onChange={(event) =>
                editor.commands.setColor(event.currentTarget.value)
              }
            />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function EditorToolbar({
  editor,
  onPreview,
}: {
  editor: Editor;
  onPreview: () => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      ...readSelection(current),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      strike: current.isActive("strike"),
      subscript: current.isActive("subscript"),
      superscript: current.isActive("superscript"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      blockquote: current.isActive("blockquote"),
    }),
  });
  const chain = () => editor.chain().focus(null, { scrollIntoView: false });
  const paragraph = (attrs: Parameters<typeof formatParagraphs>[0]) =>
    chain().command(formatParagraphs(attrs)).run();
  const insertScheme = () => {
    chain().insertContent(createSchemeNode("")).run();
    if (editor.state.doc.firstChild?.type.name === "reactionScheme") {
      chain()
        .insertContentAt(0, { type: "paragraph" })
        .setTextSelection(1)
        .run();
    }
  };
  const clear = () =>
    chain()
      .unsetAllMarks()
      .command(formatParagraphs(resetParagraph))
      .command(({ tr }) => {
        if (tr.selection.empty) tr.setStoredMarks([]);
        return true;
      })
      .run();
  const { block, font } = state;
  const selectClass =
    "h-8 shrink-0 cursor-pointer rounded-md border bg-background px-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div
      role="group"
      aria-label="正文排版"
      className="sticky top-0 z-20 rounded-lg border bg-background font-sans shadow-sm"
    >
      <div className="reaction-tools">
        <Tool
          title="撤销"
          disabled={!state.canUndo}
          onClick={() => chain().undo().run()}
        >
          <Undo2 />
        </Tool>
        <Tool
          title="重做"
          disabled={!state.canRedo}
          onClick={() => chain().redo().run()}
        >
          <Redo2 />
        </Tool>
        <Divider />
        <select
          className={selectClass}
          aria-label="段落样式"
          value={block ?? "-"}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (next === "p") chain().setParagraph().run();
            else
              chain()
                .setHeading({ level: Number(next) as 2 | 3 | 4 })
                .run();
          }}
        >
          {block == null && (
            <option disabled value="-">
              样式
            </option>
          )}
          <option value="p">正文</option>
          {[2, 3, 4].map((n) => (
            <option key={n} value={n}>
              标题 {n}
            </option>
          ))}
        </select>
        <select
          className={selectClass + " w-[190px]"}
          aria-label="字体"
          value={font ?? "-"}
          onChange={(event) => {
            const key = event.currentTarget.value as keyof typeof fonts;
            if (key) chain().setFontFamily(fonts[key]).run();
            else chain().unsetFontFamily().run();
          }}
        >
          {font == null && (
            <option value="-" disabled>
              混合字体
            </option>
          )}
          {font && !(font in fonts) && (
            <option value={font} disabled>
              {font}
            </option>
          )}
          <option value="">宋体 / Times New Roman</option>
          {Object.entries(fontNames).map(([key, name]) => (
            <option
              key={key}
              value={key}
              style={{ fontFamily: fonts[key as keyof typeof fonts] }}
            >
              {name}
            </option>
          ))}
        </select>
        <FormatPicker
          label="字号"
          value={state.size}
          fallback={block === "2" ? "14pt" : "12pt"}
          onChange={(size) =>
            size
              ? chain().setFontSize(size).run()
              : chain().unsetFontSize().run()
          }
        />
        <Divider />
        <Tool
          title="加粗"
          active={state.bold}
          onClick={() => chain().toggleBold().run()}
        >
          <Bold />
        </Tool>
        <Tool
          title="斜体"
          active={state.italic}
          onClick={() => chain().toggleItalic().run()}
        >
          <Italic />
        </Tool>
        <Tool
          title="下划线"
          active={state.underline}
          onClick={() => chain().toggleUnderline().run()}
        >
          <Underline />
        </Tool>
        <Tool
          title="删除线"
          active={state.strike}
          onClick={() => chain().toggleStrike().run()}
        >
          <Strikethrough />
        </Tool>
        <Tool
          title="下标"
          active={state.subscript}
          onClick={() => chain().toggleSubscript().run()}
        >
          <Subscript />
        </Tool>
        <Tool
          title="上标"
          active={state.superscript}
          onClick={() => chain().toggleSuperscript().run()}
        >
          <Superscript />
        </Tool>
        <ColorPicker editor={editor} color={state.color} />
        <Tool title="清除格式" onClick={clear}>
          <Eraser />
        </Tool>
        <div className="ml-auto flex gap-1 pl-2">
          <Button type="button" size="sm" onClick={insertScheme}>
            <FlaskConical />
            插入反应式
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onPreview}>
            <Eye />
            预览
          </Button>
        </div>
      </div>
      <div className="reaction-tools border-t bg-muted/25">
        {alignments.map(([value, title, Icon]) => (
          <Tool
            key={value}
            title={title}
            active={state.align === value}
            onClick={() => paragraph({ textAlign: value })}
          >
            <Icon />
          </Tool>
        ))}
        <Tool
          title={state.hasIndent ? "取消首行缩进" : "首行缩进 2 字符"}
          active={state.hasIndent}
          onClick={() =>
            paragraph({ textIndent: state.hasIndent ? null : "2em" })
          }
        >
          <IndentIncrease />
        </Tool>
        <Divider />
        <FormatPicker
          label="行距"
          value={state.height}
          fallback={block === "p" ? "1.5" : "1.3"}
          onChange={(lineHeight) => paragraph({ lineHeight })}
        />
        <FormatPicker
          label="段前"
          value={state.before}
          fallback={block === "p" ? "0pt" : "12pt"}
          onChange={(spaceBefore) => paragraph({ spaceBefore })}
        />
        <FormatPicker
          label="段后"
          value={state.after}
          fallback="6pt"
          onChange={(spaceAfter) => paragraph({ spaceAfter })}
        />
        <Divider />
        <Tool
          title="无序列表"
          active={state.bulletList}
          onClick={() => chain().toggleBulletList().run()}
        >
          <List />
        </Tool>
        <Tool
          title="有序列表"
          active={state.orderedList}
          onClick={() => chain().toggleOrderedList().run()}
        >
          <ListOrdered />
        </Tool>
        <Tool
          title="引用"
          active={state.blockquote}
          onClick={() => chain().toggleBlockquote().run()}
        >
          <Quote />
        </Tool>
      </div>
    </div>
  );
}
