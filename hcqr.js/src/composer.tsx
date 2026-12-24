"use client";
import { useRenderTheme } from "./render/provider.js";
import { type RenderTheme } from "./render/theme.js";

import {
  lazy,
  Suspense,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Properties } from "./properties.js";
import { isPlaceholder } from "./rgroups.js";
import { Dialog, RGroups } from "./panels.js";
import { icons } from "./ketcher/icons.js";
import { loadKekule } from "./kekule-runtime.js";
import { Session } from "./session.js";
import { Tools } from "./tools.js";
import { activate, select as normal, type Tool } from "./controllers.js";
import type { KcjRecord, Point } from "./kcj-normalize.js";
import type { StructureSnapshot } from "./chemistry.js";

const TextPanel = lazy(() => import("./text-panel.js"));
export type ComposerExportFormat = "json" | "smiles" | "molblock";
export interface ComposerProps {
  pixelRatio?: 1 | 2 | 3;
  theme?: RenderTheme;
  value?: string | KcjRecord;
  className?: string;
  onChange?: (value: string) => void;
  onMolBlocksChange?: (blocks: string[]) => void;
  onError?: (error: unknown) => void;
  onReady?: (composer: any) => void;
  exportFormat?: ComposerExportFormat;
  loadingText?: ReactNode;
}
export interface ComposerRef {
  getComposer: () => any;
  getEditor: () => any;
  getChemObj: () => any;
  getKCJ: () => Promise<string | null>;
  getMolfile: () => Promise<string | null>;
  getMolBlocks: () => Promise<string[]>;
  getSmiles: () => Promise<string | null>;
  getSnapshot: () => Promise<StructureSnapshot | null>;
  highlightAtoms: (ids: number[]) => void;
  setMolecule: (value: string) => Promise<void>;
  flush: () => Promise<string | null>;
  exportToKekuleJson: () => string | null;
  /** Last completed getSmiles() for the current drawing. */
  exportToSmiles: () => string | null;
  exportToMolBlock: () => string | null;
  exportToMolBlocks: () => string[];
  importFromKekuleJson: (json: string) => Promise<void>;
  importFromSmiles: (smiles: string) => Promise<void>;
  createEmptyMolecule: () => Promise<void>;
}

export const Composer = forwardRef<ComposerRef, ComposerProps>((props, ref) => {
  const { theme, setTheme } = useRenderTheme(props.theme);
  const themeRef = useRef(theme);
  const raw =
    typeof props.value === "object" ? JSON.stringify(props.value) : props.value;
  const latest = useRef(props);
  const host = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const boot = useRef<Promise<void> | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [tool, setTool] = useState<Tool>(normal);
  const [formula, setFormula] = useState<{
    coord: Point;
    target?: any;
    text?: string;
  } | null>(null);
  const [textEdit, setTextEdit] = useState<{
    target?: any;
    coord: Point;
  } | null>(null);
  const [group, setGroup] = useState<any>(null);
  const [target, setTarget] = useState<any>(null);
  const [opening, setOpening] = useState(false);
  const [pending, setPending] = useState(false);
  const [source, setSource] = useState("");
  const [, refresh] = useState(0);
  const echo = useRef<string | undefined>(undefined);
  const last = useRef<string | undefined>(undefined);
  const input = useRef(raw);
  useLayoutEffect(() => {
    latest.current = props;
    themeRef.current = theme;
    input.current = raw;
  });
  function report(err: unknown) {
    setError(err instanceof Error ? err.message : String(err));
    latest.current.onError?.(err);
  }
  useEffect(() => {
    let stopped = false;
    const update = () => {
      if (!stopped) refresh((n) => n + 1);
    };
    const publish = async (json: string) => {
      const s = session.current;
      if (stopped || !s || last.current === json) return;
      const { exportFormat, onMolBlocksChange, onChange } = latest.current;
      if (onMolBlocksChange) onMolBlocksChange(s.export("blocks"));
      if (onChange) {
        const value =
          exportFormat === "molblock"
            ? (s.export("mol")[0] ?? "")
            : exportFormat === "smiles"
              ? ((await s.smiles()) ?? "")
              : json;
        if (
          stopped ||
          last.current === json ||
          (exportFormat === "smiles" && s.kcj() !== json)
        )
          return;
        echo.current = value;
        onChange(value);
      }
      last.current = json;
    };
    boot.current = (async () => {
      const K = await loadKekule();
      if (stopped) return;
      const s = (session.current = new Session(
        K,
        host.current!,
        publish,
        update,
        report,
        themeRef.current,
      ));
      try {
        await s.load(input.current ?? "");
      } finally {
        if (!stopped) setReady(true);
      }
      if (!stopped) latest.current.onReady?.(s.composer);
    })();
    void boot.current.catch((err) => {
      if (!stopped) report(err);
    });
    return () => {
      stopped = true;
      session.current?.dispose();
      session.current = null;
    };
  }, []);
  async function load(value: string, user = false) {
    if (!session.current) await boot.current;
    const s = session.current;
    if (!s) return;
    setError("");
    echo.current = undefined;
    last.current = undefined;
    await s.load(value, user);
  }
  useEffect(() => {
    if (!session.current || raw === undefined || raw === echo.current) return;
    void load(raw).catch(report);
  }, [raw]);
  useLayoutEffect(() => {
    session.current?.paper.setRatio(props.pixelRatio);
    session.current?.resize();
  }, [advanced, ready, props.pixelRatio]);
  useLayoutEffect(() => {
    const s = session.current;
    if (s && ready && s.style.theme !== theme) {
      s.style.switch(theme);
      s.notifyZoom();
    }
  }, [theme, ready]);
  useImperativeHandle(ref, () => {
    const current = async () => {
      if (!session.current) await boot.current;
      const s = session.current;
      await s?.ready();
      return s === session.current ? s : null;
    };
    return {
      getComposer: () => session.current?.composer ?? null,
      getEditor: () => session.current?.editor ?? null,
      getChemObj: () => session.current?.editor.getChemObj() ?? null,
      getKCJ: async () => (await current())?.kcj() ?? null,
      getMolfile: async () => (await current())?.export("mol")[0] ?? null,
      getMolBlocks: async () => (await current())?.export("blocks") ?? [],
      getSmiles: async () => (await current())?.smiles() ?? null,
      getSnapshot: async () => (await current())?.snapshot() ?? null,
      highlightAtoms: (ids) => session.current?.highlight(ids),
      setMolecule: load,
      flush: async () => (await current())?.flush() ?? null,
      exportToKekuleJson: () => session.current?.kcj() ?? null,
      exportToSmiles: () => session.current?.cachedSmiles ?? null,
      exportToMolBlock: () => session.current?.export("mol")[0] ?? null,
      exportToMolBlocks: () => session.current?.export("blocks") ?? [],
      importFromKekuleJson: load,
      importFromSmiles: load,
      createEmptyMolecule: () => load(""),
    };
  }, []);
  function choose(next: Tool) {
    const s = session.current;
    if (!s) return;
    setTarget(null);
    setTextEdit(null);
    setGroup(null);
    setFormula(null);
    setError("");
    try {
      activate(s, next);
      setTool(next);
    } catch (err) {
      report(err);
    }
  }
  const s = ready ? session.current : null;
  function inspect(hit: any) {
    if (!s) return false;
    const label = s.formulaAt(hit);
    if (hit instanceof s.K.TextBlock)
      setTextEdit({ target: hit, coord: hit.getCoord2D() });
    else if (isPlaceholder(s.K, hit)) setGroup(hit);
    else if (label) setFormula(label);
    else if (
      hit instanceof s.K.Atom ||
      (hit instanceof s.K.Bond && hit.getConnectedObjCount() === 2)
    )
      setTarget(hit);
    else return false;
    setError("");
    return true;
  }
  const placement =
    !advanced &&
    (tool.symbol || tool.group === "formula" || tool.group === "richText");
  return (
    <div
      className={"hq-root " + (props.className ?? "")}
      data-native={advanced || undefined}
      data-theme={theme}
      onKeyDown={(ev) => {
        if (ev.key === "Escape" && (opening || placement)) {
          ev.stopPropagation();
          ev.preventDefault();
          setOpening(false);
          choose(normal);
        }
      }}
    >
      {s && (
        <Tools
          session={s}
          setTheme={setTheme}
          inspect={inspect}
          tool={tool}
          choose={choose}
          advanced={advanced}
          toggle={() => {
            choose(normal);
            setAdvanced(!advanced);
          }}
          open={() => {
            setError("");
            setSource("");
            setOpening(true);
          }}
          report={report}
        />
      )}
      <div
        ref={host}
        className="hq-host"
        tabIndex={-1}
        aria-label="化学结构画布"
        data-placement={placement || undefined}
        onDoubleClickCapture={(ev) => {
          if (
            !s ||
            advanced ||
            tool.group !== "manipulate" ||
            !(ev.target as Element).closest(".K-Chem-Editor-Client")
          )
            return;
          const { hit } = s.point(ev.clientX, ev.clientY);
          if (!inspect(hit)) return;
          ev.stopPropagation();
          ev.preventDefault();
        }}
        onPointerDownCapture={(ev) => {
          if (
            !placement ||
            !s ||
            ev.button !== 0 ||
            !(ev.target as Element).closest(".K-Chem-Editor-Client")
          )
            return;
          ev.stopPropagation();
          ev.preventDefault();
          host.current?.focus({ preventScroll: true });
          try {
            const { coord, hit } = s.point(ev.clientX, ev.clientY);
            if (tool.symbol) s.placeAtom(tool.symbol, coord, hit, tool.list);
            else if (tool.group === "richText")
              setTextEdit({
                coord,
                target: hit instanceof s.K.TextBlock ? hit : undefined,
              });
            else setFormula(s.formulaAt(hit) ?? { coord });
          } catch (err) {
            report(err);
          }
        }}
        onPointerUpCapture={(ev) => {
          if (placement) ev.stopPropagation();
          // A click on the canvas can leave focus on body, especially when
          // there is a second viewer. Keep shortcuts local to the last
          // canvas without stealing focus from native inputs or dialogs.
          else if (
            !advanced &&
            ev.button === 0 &&
            document.activeElement === document.body
          )
            host.current?.focus({ preventScroll: true });
        }}
      />
      {!ready && !error && (
        <div className="hq-loading">
          {props.loadingText ?? "正在加载化学编辑器…"}
        </div>
      )}
      {placement && !formula && !textEdit && (
        <div className="hq-hint">
          {tool.symbol
            ? "点击原子替换，点击空白处放置 " + tool.symbol
            : tool.group === "richText"
              ? "点击画布添加文字，点击已有文字修改"
              : "点击空白处放置，点击已有简式修改"}{" "}
          · Esc 取消
        </div>
      )}
      {textEdit && s && (
        <Suspense
          fallback={<div className="hq-loading">正在加载文字工具…</div>}
        >
          <TextPanel session={s} {...textEdit} close={() => choose(normal)} />
        </Suspense>
      )}
      {group && s && (
        <RGroups
          current={group.getAbbr()}
          close={() => setGroup(null)}
          pick={(symbol) => {
            try {
              s.placeAtom(symbol, group.getAbsCoord2D(), group);
              setGroup(null);
            } catch (err) {
              report(err);
            }
          }}
        />
      )}
      {target && s && (
        <Properties session={s} target={target} close={() => setTarget(null)} />
      )}
      {formula && s && (
        <Dialog
          title={formula.target ? "修改结构简式" : "输入结构简式"}
          icon="atoms"
          close={() => choose(normal)}
        >
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              try {
                s.placeFormula(
                  String(new FormData(ev.currentTarget).get("formula")),
                  formula.coord,
                  formula.target,
                );
                choose(normal);
              } catch (err) {
                report(err);
              }
            }}
          >
            <label>
              输入分子式或结构简式
              <input
                name="formula"
                defaultValue={formula.text}
                onFocus={(ev) => ev.currentTarget.select()}
                data-focus
                required
                placeholder="CH3CH2OH、AlCl3"
                maxLength={160}
              />
            </label>
            <footer>
              <button type="button" onClick={() => choose(normal)}>
                取消
              </button>
              <button className="hq-primary">
                {formula.target ? "应用" : "放置"}
              </button>
            </footer>
            {error && (
              <p className="hq-inline-error" role="alert">
                {error}
              </p>
            )}
          </form>
        </Dialog>
      )}
      {opening && (
        <Dialog
          title="打开化学结构"
          icon="open"
          close={() => {
            if (!pending) setOpening(false);
          }}
        >
          <form
            onSubmit={async (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              if (!source.trim() || pending) return;
              setPending(true);
              try {
                await load(source, true);
                setOpening(false);
                choose(normal);
              } catch (err) {
                report(err);
              } finally {
                setPending(false);
              }
            }}
          >
            <label>
              导入 KCJ、MOL、RXN 或 SMILES
              <textarea
                data-focus
                required
                value={source}
                onChange={(ev) => setSource(ev.target.value)}
                placeholder="粘贴结构数据，或选择本地文件"
              />
            </label>
            <input
              type="file"
              accept=".kcj,.json,.mol,.rxn,.smi,.txt"
              onChange={(ev) => {
                const file = ev.target.files?.[0];
                if (file) void file.text().then(setSource).catch(report);
              }}
            />
            <footer>
              <button
                type="button"
                disabled={pending}
                onClick={() => setOpening(false)}
              >
                取消
              </button>
              <button
                className="hq-primary"
                disabled={pending || !source.trim()}
              >
                导入
              </button>
            </footer>
            {error && (
              <p className="hq-inline-error" role="alert">
                {error}
              </p>
            )}
          </form>
        </Dialog>
      )}
      {error && !opening && !formula && (
        <div className="hq-alert" role="alert">
          {error}
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setError("")}
          >
            {icons.close}
          </button>
        </div>
      )}
    </div>
  );
});
Composer.displayName = "Composer";
