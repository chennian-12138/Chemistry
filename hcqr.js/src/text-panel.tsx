import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  createEditor,
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  $isTextNode,
  $isElementNode,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  FORMAT_TEXT_COMMAND,
  type RangeSelection,
  type TextFormatType,
} from "lexical";
import { registerHistory, createEmptyHistoryState } from "@lexical/history";
import { registerRichText } from "@lexical/rich-text";
import {
  $patchStyleText,
  $getSelectionStyleValueForProperty,
} from "@lexical/selection";
import { blockRuns, validFamily, type Lines } from "./render/labels.js";
import { icons } from "./ketcher/icons.js";
import { families, parseFontSize, sizes } from "./typography.js";
import { Dialog } from "./panels.js";
import type { Session } from "./session.js";
import type { Point } from "./kcj-normalize.js";

const formats = [
  ["bold", "加粗", "text-bold"],
  ["italic", "斜体", "text-italic"],
  ["superscript", "上标", "text-superscript"],
  ["subscript", "下标", "text-subscript"],
] as const;
const symbols = Array.from("αβγδεζηθκλμνξπρστφχψωΔΘΛΣΦΨΩ°℃±×·−≈≡∞≤≥≠→←⇌↔↑↓");
function writeLines(lines: Lines, scale: number) {
  const root = $getRoot();
  root.clear();
  for (const row of lines) {
    const paragraph = $createParagraphNode();
    root.append(paragraph);
    for (const run of row) {
      const node = $createTextNode(run.text);
      node.setFormat(run.format ?? 0);
      node.setStyle(
        (run.family ? "font-family:" + run.family + ";" : "") +
          (run.size ? "font-size:" + run.size * scale + "px;" : ""),
      );
      paragraph.append(node);
    }
  }
  root.selectEnd();
}
function readLines(scale: number): Lines {
  const lines: Lines = [];
  for (const paragraph of $getRoot().getChildren()) {
    let row: Lines[number] = [];
    lines.push(row);
    const nodes = $isElementNode(paragraph)
      ? paragraph.getChildren()
      : [paragraph];
    for (const node of nodes) {
      if (!$isTextNode(node)) {
        if (node.getType() === "linebreak") {
          row = [];
          lines.push(row);
        }
        continue;
      }
      const css = document.createElement("span").style;
      css.cssText = node.getStyle();
      const family = css.fontFamily;
      const size = parseFontSize(css.fontSize);
      row.push({
        text: node.getTextContent(),
        format: node.getFormat() & 99,
        ...(validFamily(family) ? { family } : {}),
        ...(size ? { size: size / scale } : {}),
      });
    }
  }
  return lines;
}

export default function TextPanel({
  session: s,
  target,
  coord,
  close,
}: {
  session: Session;
  target?: any;
  coord: Point;
  close: () => void;
}) {
  const sizeList = useId();
  const scale = s.style.scale;
  const [base, setBase] = useState(() => s.typography.textFont(target));
  const [font, setFont] = useState(base.fontFamily);
  const [size, setSize] = useState(String(+(base.fontSize * scale).toFixed(2)));
  const [active, setActive] = useState<TextFormatType[]>([]);
  const [more, setMore] = useState(false);
  const [empty, setEmpty] = useState(!target);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const saved = useRef<RangeSelection | null>(null);
  const [editor] = useState(() =>
    createEditor({
      namespace: "hcqr-text",
      onError: (err) => setError(err.message),
      theme: {
        paragraph: "hq-paragraph",
        text: {
          bold: "hq-bold",
          italic: "hq-italic",
          subscript: "hq-sub",
          superscript: "hq-sup",
        },
      },
    }),
  );
  useLayoutEffect(() => {
    editor.setRootElement(root.current);
    const removeRich = registerRichText(editor);
    const removeHistory = registerHistory(
      editor,
      createEmptyHistoryState(),
      300,
    );
    const listen = editor.registerUpdateListener(({ editorState }) =>
      editorState.read(() => {
        setEmpty(!$getRoot().getTextContent().trim());
        const sel = $getSelection();
        if (!$isRangeSelection(sel)) return;
        saved.current = sel.clone();
        setActive(formats.map(([k]) => k).filter((k) => sel.hasFormat(k)));
        const family = $getSelectionStyleValueForProperty(
          sel,
          "font-family",
          "",
        );
        const px = $getSelectionStyleValueForProperty(sel, "font-size", "");
        if (document.activeElement === root.current) {
          setFont(family || root.current!.style.fontFamily);
          setSize(
            String(+parseFloat(px || root.current!.style.fontSize).toFixed(2)),
          );
        }
      }),
    );
    const rows = target
      ? (blockRuns(target) ??
        target
          .getText()
          .split("\n")
          .map((text: string) => [{ text }]))
      : [[]];
    editor.update(() => writeLines(rows, scale), { discrete: true });
    editor.focus();
    return () => {
      listen();
      removeHistory();
      removeRich();
      editor.setRootElement(null);
    };
  }, [editor, scale, target]);
  function edit(fn: (selection: RangeSelection) => void) {
    editor.update(
      () => {
        if (!$getSelection() && saved.current)
          $setSelection(saved.current.clone());
        const sel = $getSelection();
        if ($isRangeSelection(sel)) fn(sel);
      },
      { discrete: true },
    );
    editor.focus();
  }
  function style(key: "font-size" | "font-family", value: string) {
    edit((sel) => {
      if (
        sel.isCollapsed() ||
        sel.getTextContent() === $getRoot().getTextContent()
      ) {
        const orig = sel.clone();
        const all = $getRoot().select(0, $getRoot().getChildrenSize());
        $patchStyleText(all, { [key]: null });
        $setSelection(orig);
        setBase((prev) => ({
          ...prev,
          ...(key === "font-size"
            ? { fontSize: parseFloat(value) / scale }
            : { fontFamily: value }),
        }));
      } else $patchStyleText(sel, { [key]: value });
    });
  }
  const apply = () => {
    if (empty || !parseFontSize(size)) return;
    try {
      const rows = editor.getEditorState().read(() => readLines(scale));
      s.placeText(coord, target, rows, base.fontFamily, base.fontSize);
      close();
    } catch (err) {
      setError(String(err));
    }
  };
  const invalid = !parseFontSize(size);
  return (
    <Dialog title={target ? "编辑文字" : "添加文字"} icon="text" close={close}>
      <div
        className="hq-text-panel"
        onKeyDownCapture={(ev) => {
          if (ev.nativeEvent.isComposing) return;
          if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
            ev.stopPropagation();
            ev.preventDefault();
            apply();
          }
          if (more && ev.key === "Escape") {
            ev.stopPropagation();
            ev.preventDefault();
            setMore(false);
          }
        }}
      >
        <div className="hq-rich-tools" role="toolbar" aria-label="文字样式">
          {formats.map(([k, label, icon]) => (
            <button
              key={k}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={active.includes(k)}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() =>
                edit(() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, k))
              }
            >
              {icons[icon]}
            </button>
          ))}
          <button
            type="button"
            title="特殊符号"
            aria-label="特殊符号"
            aria-expanded={more}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => setMore(!more)}
          >
            {icons["text-special-symbols"]}
          </button>
          <select
            aria-label="文字字体"
            value={font}
            onChange={(ev) => {
              setFont(ev.target.value);
              style("font-family", ev.target.value);
            }}
          >
            {!families.some(([, v]) => v === font) && (
              <option value={font}>{font.split(",")[0]}</option>
            )}
            {families.map(([label, value]) => (
              <option key={label} value={value}>
                {label}
              </option>
            ))}
          </select>
          <input
            list={sizeList}
            aria-label="文字字号"
            value={size}
            aria-invalid={invalid}
            onFocus={(ev) => {
              ev.target.dataset.initial = ev.target.value;
              ev.target.select();
            }}
            onChange={(ev) => setSize(ev.target.value)}
            onBlur={(ev) => {
              const n = parseFontSize(size);
              if (n && ev.target.value !== ev.target.dataset.initial)
                style("font-size", n + "px");
            }}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" && !ev.nativeEvent.isComposing) {
                ev.stopPropagation();
                ev.preventDefault();
                ev.currentTarget.blur();
              }
            }}
          />
          <datalist id={sizeList}>
            {sizes.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
        {more && (
          <div className="hq-symbols">
            {symbols.map((symbol) => (
              <button
                key={symbol}
                type="button"
                onMouseDown={(ev) => ev.preventDefault()}
                onClick={() => {
                  edit((sel) => sel.insertText(symbol));
                  setMore(false);
                }}
              >
                {symbol}
              </button>
            ))}
          </div>
        )}
        <div
          ref={root}
          className="hq-rich-input"
          role="textbox"
          aria-label="文字内容"
          aria-multiline="true"
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          onPointerDown={() => setMore(false)}
          onPasteCapture={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const text = ev.clipboardData.getData("text/plain");
            edit((sel) => sel.insertRawText(text));
          }}
          style={{
            fontSize: base.fontSize * scale,
            fontFamily: base.fontFamily,
          }}
        />
        {(invalid || error) && (
          <p role="alert" className="hq-inline-error">
            {invalid ? "字号范围为 4 到 144 px" : error}
          </p>
        )}
        <footer>
          <small>Ctrl + Enter 应用</small>
          <button type="button" onClick={close}>
            取消
          </button>
          <button
            type="button"
            className="hq-primary"
            onClick={apply}
            disabled={empty || invalid}
          >
            应用
          </button>
        </footer>
      </div>
    </Dialog>
  );
}
