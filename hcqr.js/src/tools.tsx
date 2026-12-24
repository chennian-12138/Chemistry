import { numberedGroup } from "./rgroups.js";
import { FontBar } from "./font-bar.js";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Session } from "./session.js";
import { themes, type RenderTheme } from "./render/theme.js";
import { ZoomSelector } from "./viewer-toolbar.js";
import { Button, Split, type ButtonProps } from "./button.js";
import { Dialog, Library, Periodic, RGroups } from "./panels.js";
import { icons } from "./ketcher/icons.js";
import {
  aromaticity,
  colors,
  removeSelection,
  saveDocument,
  select,
  symbols,
  type Tool,
} from "./controllers.js";
import {
  arrows,
  atomTools,
  bonds,
  chains,
  charges,
  erase,
  extraRings,
  formula,
  image,
  isCurrent,
  pan,
  plus,
  selection,
  shapes,
  shortcuts,
  templates,
  text,
  type Item,
} from "./catalog.js";

interface Props {
  session: Session;
  setTheme?: (theme: RenderTheme) => void;
  inspect: (obj: any) => boolean;
  tool: Tool;
  choose: (tool: Tool) => void;
  advanced: boolean;
  toggle: () => void;
  open: () => void;
  report: (error: unknown) => void;
}
type Panel = "rgroups" | "periodic" | "library" | "help" | "info" | "new";
type Context = { left: number; top: number };

export function Tools({
  session: s,
  setTheme,
  inspect,
  tool,
  choose,
  advanced,
  toggle,
  open,
  report,
}: Props) {
  const e = s.editor;
  const root = s.host.parentElement!;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [context, setContext] = useState<Context | null>(null);
  const [max, setMax] = useState(false);
  const [last, setLast] = useState<Record<string, Item>>({});
  const count = e.getSelection()?.length ?? 0;
  const canPaste = !!s.composer.getBoundEditorAction("paste")?.getEnabled();
  const close = () => setPanel(null);
  const safely = (fn: () => unknown) => () => {
    try {
      void Promise.resolve(fn()).catch(report);
    } catch (err) {
      report(err);
    }
  };
  const act = (name: string) => safely(() => s.run(name));
  const focus = () => s.host.focus({ preventScroll: true });
  function pick(item: Tool) {
    close();
    choose(item);
    focus();
  }
  function newDocument() {
    if (e.getChemObj()?.getChildCount()) setPanel("new");
    else pick(select);
  }
  function inspector() {
    if (!advanced && count === 1 && inspect(e.getSelection()[0])) return;
    s.run("objInspector");
    s.resize();
  }
  function issues() {
    s.composer.setShowIssueInspector(!s.composer.getShowIssueInspector());
    s.resize();
    s.notifyZoom();
  }
  const zoom = useCallback(
    (value: number) => {
      e.zoomTo(s.style.scale * value);
      s.notifyZoom();
    },
    [e, s],
  );
  const fit = () => {
    s.fit();
    s.notifyZoom();
  };
  const file = (format: "kcj" | "mol" | "smi", copy = false) =>
    safely(() => saveDocument(s, format, copy));
  const command = (item: Item): ButtonProps => ({
    label: item.label,
    icon: item.icon,
    active: isCurrent(tool, item),
    shortcut: item.key,
    run: () => pick(item),
  });
  const single = (item: Item) => <Button key={item.label} {...command(item)} />;
  function group(label: string, items: Item[]) {
    const active = items.find((item) => isCurrent(item, tool));
    const face = active ?? last[label] ?? items[0];
    return (
      <Split label={label} face={command(face)}>
        {items.map((item) => (
          <Button
            key={item.label}
            {...command(item)}
            run={() => {
              setLast((old) => ({ ...old, [label]: item }));
              pick(item);
            }}
          />
        ))}
      </Split>
    );
  }
  function formats(copy = false) {
    return (
      <>
        {(
          [
            ["kcj", "完整文档 · KCJ"],
            ["mol", "分子结构 · MOL"],
            ["smi", "分子结构 · SMILES"],
          ] as const
        ).map(([type, label]) => (
          <Button
            key={type}
            label={(copy ? "复制" : "下载") + label}
            run={file(type, copy)}
          >
            {label}
          </Button>
        ))}
      </>
    );
  }

  useEffect(() => {
    root.toggleAttribute("data-max", max);
    return () => root.removeAttribute("data-max");
  }, [max, root]);
  useEffect(() => {
    if (!context) return;
    const stop = () => setContext(null);
    const outside = (event: Event) => {
      if (!(event.target as Element).closest?.(".hq-context")) stop();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", stop);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", stop);
    };
  }, [context]);
  // Scope capture to this instance. Avoid firing both a native Kekule
  // shortcut and its toolbar equivalent, or consuming input in a text field.
  useEffect(() => {
    const menu = (ev: MouseEvent) => {
      if (advanced || !(ev.target as Element).closest(".K-Chem-Editor-Client"))
        return;
      ev.preventDefault();
      ev.stopPropagation();
      const { hit } = s.point(ev.clientX, ev.clientY);
      if (hit && !e.getSelection()?.includes(hit)) e.setSelection([hit]);
      const r = root.getBoundingClientRect();
      focus();
      setContext({
        left: Math.max(4, Math.min(ev.clientX - r.left, r.width - 172)),
        top: Math.max(4, Math.min(ev.clientY - r.top, r.height - 216)),
      });
    };
    const key = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement;
      if (
        panel ||
        ev.isComposing ||
        ev.altKey ||
        (ev.defaultPrevented && ev.key !== "Escape") ||
        target.closest(
          "input,textarea,select,dialog.hq-panel,[contenteditable=true],.hc-viewer-zoom-panel,.hq-menu,.K-TextBox,.K-TextArea",
        )
      )
        return;
      const k = ev.key.toLowerCase();
      const control = ev.ctrlKey || ev.metaKey;
      let fn: (() => unknown) | undefined;
      if (k === "escape" && context) fn = () => setContext(null);
      else if (k === "escape" && max && (advanced || isCurrent(tool, select)))
        fn = () => setMax(false);
      else if (advanced) return;
      else if (control) {
        const bindings: Record<string, () => unknown> = {
          o: open,
          s: file("kcj"),
          a: () => e.selectAll(),
          z: act(ev.shiftKey ? "redo" : "undo"),
          y: act("redo"),
          c: act("copy"),
          x: act("cut"),
          v: () => (canPaste ? act("paste")() : open()),
          "0": fit,
        };
        fn = bindings[k];
      } else if (k === "escape") {
        if (!isCurrent(tool, select) || count)
          fn = () => {
            e.deselectAll();
            pick(select);
          };
      } else if (k === "delete" || k === "backspace") {
        if (count) fn = () => removeSelection(s);
      } else if (k === "t") {
        const next =
          (templates.findIndex((item) => isCurrent(item, tool)) + 1) %
          templates.length;
        fn = () => (ev.shiftKey ? setPanel("library") : pick(templates[next]));
      } else if (k === " " && target.closest("button")) return;
      else {
        const action = shortcuts.find(
          (item) => item.key?.toLowerCase() === (k === " " ? "space" : k),
        );
        const symbol = symbols.find((name) => name.toLowerCase() === k);
        if (action) fn = () => pick(action);
        else if (symbol) fn = () => pick({ group: "element", symbol });
      }
      if (fn) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!ev.repeat) safely(fn)();
      }
    };
    root.addEventListener("keydown", key, true);
    s.host.addEventListener("contextmenu", menu, true);
    return () => {
      root.removeEventListener("keydown", key, true);
      s.host.removeEventListener("contextmenu", menu, true);
    };
  });
  return (
    <>
      <div className="hq-top hq-bar" role="toolbar" aria-label="文档与编辑">
        <div className="hq-scroll hq-actions">
          <Button label="新建" icon="clear" run={newDocument} />
          <Button
            label="打开文件或粘贴结构"
            shortcut="Ctrl+O"
            icon="open"
            run={open}
          />
          <Split
            label="导出格式"
            vertical
            face={{
              label: "下载 KCJ",
              shortcut: "Ctrl+S",
              icon: "save",
              run: file("kcj"),
            }}
          >
            {formats()}
          </Split>
          <i />
          <Split
            label="复制为"
            vertical
            face={{
              label: "复制",
              shortcut: "Ctrl+C",
              icon: "copy",
              disabled: !count,
              run: act("copy"),
            }}
          >
            {formats(true)}
          </Split>
          <Button
            label="粘贴"
            shortcut="Ctrl+V"
            icon="paste"
            run={() => (canPaste ? act("paste")() : open())}
          />
          <Button
            label="剪切"
            shortcut="Ctrl+X"
            icon="cut"
            disabled={!count}
            run={act("cut")}
          />
          <i />
          <Button
            label="撤销"
            shortcut="Ctrl+Z"
            icon="undo"
            disabled={!e.canUndo()}
            run={act("undo")}
          />
          <Button
            label="重做"
            shortcut="Ctrl+Shift+Z"
            icon="redo"
            disabled={!e.canRedo()}
            run={act("redo")}
          />
          <i />
          <Button
            label="芳香化"
            icon="arom"
            run={safely(() => aromaticity(s, true))}
          />
          <Button
            label="转换为交替单双键"
            icon="dearom"
            run={safely(() => aromaticity(s, false))}
          />
          <Button
            label="适应画布"
            shortcut="Ctrl+0"
            icon="zoom-reset"
            run={safely(fit)}
          />
          <Button
            label="结构检查"
            icon="check"
            active={!!s.composer.getShowIssueInspector()}
            run={safely(issues)}
          />
          <Button
            label="结构信息"
            icon="analyse"
            run={() => setPanel("info")}
          />
          {!advanced && (
            <>
              <i />
              <Button {...command(formula)}>
                <b>H₂O</b>
              </Button>
            </>
          )}
        </div>
        <span className="hq-space" />
        <FontBar
          fonts={s.typography}
          textTool={isCurrent(tool, text)}
          report={report}
        />
        <i />
        <Button
          label="对象属性"
          icon="edit"
          run={safely(inspector)}
          active={!!s.composer.getShowObjInspector()}
        />
        {setTheme ? (
          <Split
            label="绘制主题"
            vertical
            face={{
              label: "原生高级工具",
              icon: "settings",
              run: toggle,
              active: advanced,
            }}
          >
            {(Object.keys(themes) as RenderTheme[]).map((name) => (
              <Button
                key={name}
                label={themes[name]}
                active={name === s.style.theme}
                run={() => setTheme(name)}
              >
                {themes[name]}
              </Button>
            ))}
          </Split>
        ) : (
          <Button
            label="原生高级工具"
            icon="settings"
            run={toggle}
            active={advanced}
          />
        )}
        <Button label="快捷键与帮助" icon="help" run={() => setPanel("help")} />
        <Button
          label={max ? "退出全屏" : "全屏"}
          icon={max ? "fullscreen-exit" : "fullscreen-enter"}
          run={() => setMax(!max)}
        />
        <i />
        <ZoomSelector
          zoom={e.getCurrZoom() / s.style.scale}
          onZoom={zoom}
          onFit={fit}
          disabled={false}
        />
      </div>
      {!advanced && (
        <>
          <div
            className="hq-left hq-scroll"
            role="toolbar"
            aria-label="绘制工具"
          >
            <div className="hq-bar">
              {single(pan)}
              {group("选择与移动", selection)}
              {single(erase)}
            </div>
            <div className="hq-bar">
              {group("化学键", bonds)}
              {group("碳链与投影", chains)}
              {group("电荷与电子", [charges[0], ...charges.slice(2)])}
              {single(charges[1])}
            </div>
            <div className="hq-bar">
              {group("原子和分子式", atomTools)}
              {group("更多环结构", extraRings)}
            </div>
            <div className="hq-bar">
              {single(plus)}
              {group("反应箭头与符号", arrows)}
              {group("线段与条件", shapes)}
            </div>
            <div className="hq-bar">
              {single(text)}
              {single(image)}
            </div>
          </div>
          <div
            className="hq-right hq-scroll"
            role="toolbar"
            aria-label="常用元素"
          >
            <div className="hq-bar">
              {symbols.map((symbol) => (
                <ElementButton
                  key={symbol}
                  symbol={symbol}
                  active={tool.symbol === symbol}
                  pick={pick}
                />
              ))}
              <Button
                label="元素周期表"
                icon="period-table"
                active={
                  !!tool.list ||
                  !!(
                    tool.symbol &&
                    tool.symbol !== "*" &&
                    !numberedGroup(tool.symbol) &&
                    !symbols.includes(tool.symbol)
                  )
                }
                run={() => setPanel("periodic")}
              />
            </div>
            <div className="hq-bar">
              <Button
                label="R 基"
                icon="rgroup-label"
                active={numberedGroup(tool.symbol) || tool.symbol === "*"}
                run={() => setPanel("rgroups")}
              >
                {numberedGroup(tool.symbol) || tool.symbol === "*" ? (
                  <b>{tool.symbol}</b>
                ) : undefined}
              </Button>
              <Button
                label="输入结构简式或分子式"
                icon="extended-table"
                active={tool.group === "formula"}
                run={() => pick(formula)}
              />
            </div>
          </div>
          <div
            className="hq-bar hq-bottom hq-scroll"
            role="toolbar"
            aria-label="结构模板"
          >
            {templates.map(single)}
            <Button
              label="结构模板库"
              icon="template-lib"
              active={tool.group === "template" && tool.index === undefined}
              shortcut="Shift+T"
              run={() => setPanel("library")}
            />
          </div>
        </>
      )}
      {panel === "rgroups" && (
        <RGroups
          current={tool.symbol}
          close={close}
          pick={(symbol) => pick({ group: "element", symbol })}
        />
      )}
      {panel === "periodic" && <Periodic s={s} pick={pick} close={close} />}
      {panel === "library" && <Library pick={pick} close={close} />}
      {panel === "new" && (
        <Dialog title="新建文档" icon="clear" close={close}>
          清空当前画布并新建文档？未保存的内容会丢失。
          <footer>
            <button type="button" data-focus onClick={close}>
              取消
            </button>
            <button
              type="button"
              className="hq-primary"
              onClick={() => {
                close();
                pick(select);
                void s.load("", true).catch(report);
              }}
            >
              新建
            </button>
          </footer>
        </Dialog>
      )}
      {panel === "info" && (
        <Dialog title="结构信息" icon="analyse" close={close}>
          <Summary s={s} />
        </Dialog>
      )}
      {panel === "help" && (
        <Dialog title="快捷键与帮助" icon="help" close={close}>
          <p>
            点工具右下角的三角或长按工具以展开选项。选择模式下双击原子、化学键或结构简式可修改属性。点齿轮旁的小三角可切换绘制主题。
          </p>
          <p>
            顶部字体和字号作用于当前选区。框选模式下点空白处可设置全图默认值，窄屏请点
            Aa。字号以画布缩放 100% 时的像素数为准。
          </p>
          <dl className="hq-help">
            {[
              ["1 / 2 / 3", "单键、双键、三键"],
              ["4 / 5", "实楔键、虚楔键"],
              ["C / N / O / F …", "选择对应元素"],
              ["T / Shift+T", "切换常用环、打开模板库"],
              ["A / Q", "反应箭头、结构简式"],
              ["L / E / Space", "套索、橡皮擦、平移"],
              ["Ctrl+Z / Ctrl+Y", "撤销、重做"],
              ["Ctrl+O / Ctrl+S", "导入、保存 KCJ"],
              ["Esc", "回到框选"],
            ].map(([key, label]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
          <p>请用 KCJ 保存反应式。MOL 和 SMILES 仅导出分子结构。</p>
        </Dialog>
      )}
      {context && (
        <div
          className="hq-menu hq-context"
          data-vertical
          role="group"
          aria-label="画布菜单"
          style={context}
          onClick={() => setContext(null)}
          onMouseDown={(ev) => ev.preventDefault()}
        >
          <Button label="全选" run={() => e.selectAll()}>
            {icons["select-rectangle"]}全选
          </Button>
          <Button label="复制选区" disabled={!count} run={act("copy")}>
            {icons.copy}复制
          </Button>
          <Button label="剪切选区" disabled={!count} run={act("cut")}>
            {icons.cut}剪切
          </Button>
          <Button
            label="粘贴选区"
            run={() => (canPaste ? act("paste")() : open())}
          >
            {icons.paste}粘贴
          </Button>
          <Button label="编辑属性" run={safely(inspector)}>
            {icons.edit}对象属性
          </Button>
          <Button
            label="删除选区"
            disabled={!count}
            run={safely(() => removeSelection(s))}
          >
            {icons.erase}删除
          </Button>
        </div>
      )}
    </>
  );
}

function ElementButton({
  symbol,
  active,
  pick,
}: {
  symbol: string;
  active: boolean;
  pick: (t: Tool) => void;
}) {
  return (
    <>
      {symbol === "P" && <i />}
      <Button
        label={symbol}
        active={active}
        run={() => pick({ group: "element", symbol })}
      >
        <span style={{ color: colors[symbol] }}>{symbol}</span>
      </Button>
    </>
  );
}
function Summary({ s }: { s: Session }) {
  const mols: any[] = s.K.ChemStructureUtils.getAllStructFragments(
    s.editor.getChemObj(),
    true,
  );
  const values: ReactNode[] = mols.map((mol, i) => {
    const formula = mol.getFormula?.() ?? mol.calcFormula?.();
    return (
      <div key={i}>
        <dt>{formula?.getText?.() || "分子 " + (i + 1)}</dt>
        <dd>
          {mol.getNodeCount()} 个节点 · {mol.getConnectorCount()} 条键
        </dd>
      </div>
    );
  });
  return values.length ? (
    <dl className="hq-help">{values}</dl>
  ) : (
    <p>画布上还没有分子结构。</p>
  );
}
