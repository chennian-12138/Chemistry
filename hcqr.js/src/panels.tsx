import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { icons, type IconName } from "./ketcher/icons.js";
import type { Session } from "./session.js";
import { Viewer } from "./viewer.js";
import type { Tool } from "./controllers.js";

export function Dialog({
  title,
  icon,
  children,
  close,
  wide = false,
}: {
  title: string;
  icon: IconName;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector<HTMLElement>("[data-focus]")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="hq-panel"
      data-wide={wide || undefined}
      ref={dialog}
      aria-label={title}
      onClose={(ev) => ev.stopPropagation()}
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
      onKeyDown={(ev) => {
        ev.stopPropagation();
        if (ev.key === "Escape" && !ev.nativeEvent.isComposing) {
          ev.preventDefault();
          close();
        }
      }}
      onPointerDown={(ev) => {
        if (ev.target !== ev.currentTarget) return;
        const r = ev.currentTarget.getBoundingClientRect();
        if (
          ev.clientX < r.left ||
          ev.clientX > r.right ||
          ev.clientY < r.top ||
          ev.clientY > r.bottom
        )
          close();
      }}
    >
      <header>
        {icons[icon]}
        <strong>{title}</strong>
        <button type="button" aria-label="关闭" onClick={close}>
          {icons.close}
        </button>
      </header>
      <div className="hq-dialog-body">{children}</div>
    </dialog>
  );
}

function family(n: number) {
  if (n >= 57 && n <= 71) return "lanthanide";
  if (n >= 89 && n <= 103) return "actinide";
  if ([2, 10, 18, 36, 54, 86].includes(n)) return "noble";
  if ([3, 11, 19, 37, 55, 87].includes(n)) return "alkali";
  if ([4, 12, 20, 38, 56, 88].includes(n)) return "alkaline";
  if ([9, 17, 35, 53, 85].includes(n)) return "halogen";
  if ([5, 14, 32, 33, 51, 52, 84].includes(n)) return "metalloid";
  if ([1, 6, 7, 8, 15, 16, 34].includes(n)) return "nonmetal";
  if ([13, 31, 49, 50, 81, 82, 83].includes(n)) return "metal";
  return "transition";
}
export function Periodic({
  s,
  pick,
  close,
}: {
  s: Session;
  pick: (tool: Tool) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const all: {
    symbol: string;
    name: string;
    period: number;
    group?: number;
    atomicNumber: number;
  }[] = [];
  for (let i = 1; i <= 118; i++) {
    const el = s.K.ChemicalElementsDataUtil.getElementInfo(i);
    if (el) all.push(el);
  }
  const term = query.trim().toLowerCase();
  const matches = (el: (typeof all)[number]) =>
    !term ||
    el.symbol.toLowerCase().startsWith(term) ||
    el.name.toLowerCase().startsWith(term) ||
    String(el.atomicNumber) === term;
  function submit(symbols: string[]) {
    if (!symbols.length) return;
    if (mode === 0) pick({ group: "element", symbol: symbols[0] });
    else
      pick({
        group: "element",
        symbol: (mode === 2 ? "!" : "") + "[" + symbols.join(",") + "]",
        list: { exclude: mode === 2, symbols },
      });
  }
  function add(symbol: string) {
    if (mode === 0) submit([symbol]);
    else
      setChosen(
        chosen.includes(symbol)
          ? chosen.filter((x) => x !== symbol)
          : [...chosen, symbol],
      );
  }
  return (
    <Dialog title="元素周期表" icon="period-table" close={close}>
      <div className="hq-periodic">
        <input
          type="search"
          data-focus
          aria-label="查找元素"
          placeholder="元素符号、英文名称或原子序数"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key !== "Enter" || ev.nativeEvent.isComposing) return;
            ev.preventDefault();
            const el =
              all.find((x) => x.symbol.toLowerCase() === term) ??
              all.find(matches);
            if (term && el) {
              add(el.symbol);
              setQuery("");
            } else submit(chosen);
          }}
        />
        <div className="hq-elements">
          {Array.from({ length: 18 }, (_, i) => (
            <small key={i} style={{ gridColumn: i + 2, gridRow: 1 }}>
              {i + 1}
            </small>
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <small key={20 + i} style={{ gridColumn: 1, gridRow: i + 2 }}>
              {i + 1}
            </small>
          ))}
          {all.map((el) => {
            const n = el.atomicNumber;
            const extra = (n >= 57 && n <= 71) || (n >= 89 && n <= 103);
            return (
              <button
                type="button"
                key={n}
                title={el.name}
                aria-label={el.symbol + " " + el.name}
                data-family={family(n)}
                aria-pressed={chosen.includes(el.symbol)}
                disabled={!matches(el)}
                style={{
                  gridRow: extra ? (n < 89 ? 9 : 10) : el.period + 1,
                  gridColumn: extra
                    ? n - (n < 89 ? 53 : 85)
                    : (el.group ?? 1) + 1,
                }}
                onClick={() => add(el.symbol)}
              >
                <small>{n}</small>
                {el.symbol}
              </button>
            );
          })}
        </div>
        <footer>
          {["单元素", "列表", "排除列表"].map((item, i) => (
            <label key={i}>
              <input
                type="radio"
                checked={mode === i}
                onChange={() => {
                  setMode(i);
                  setChosen([]);
                }}
              />
              {item}
            </label>
          ))}
          <span className="hq-space" />
          <button type="button" onClick={close}>
            取消
          </button>
          {mode !== 0 && (
            <button
              type="button"
              className="hq-primary"
              disabled={!chosen.length}
              onClick={() => submit(chosen)}
            >
              添加 ({chosen.length})
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  );
}

type Entry = { name: string; group: string; mol: string };
// Thumbnails are read-only native viewers. Limit their number even for large groups.
export function Library({
  pick,
  close,
}: {
  pick: (tool: Tool) => void;
  close: () => void;
}) {
  const [data, setData] = useState<Entry[]>([]);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    void import("./ketcher/library.js").then(
      (mod) => setData(mod.library),
      () => setFailed(true),
    );
  }, []);
  const rows = data.filter(
    (item) =>
      (!group || item.group === group) &&
      item.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const count = 8;
  const slice = rows.slice(count * page, count * (page + 1));
  return (
    <Dialog title="结构模板库" icon="template-lib" close={close} wide>
      <div className="hq-filter">
        <select
          aria-label="模板分类"
          value={group}
          onChange={(ev) => {
            setGroup(ev.target.value);
            setPage(0);
          }}
        >
          <option value="">所有分类</option>
          {Array.from(new Set(data.map((t) => t.group)))
            .sort()
            .map((g) => (
              <option key={g}>{g}</option>
            ))}
        </select>
        <input
          type="search"
          data-focus
          placeholder="输入英文名称搜索"
          aria-label="搜索模板"
          value={search}
          onChange={(ev) => {
            setSearch(ev.target.value);
            setPage(0);
          }}
          onKeyDown={(ev) => {
            if (
              ev.key === "Enter" &&
              !ev.nativeEvent.isComposing &&
              slice.length === 1
            )
              pick({ group: "template", template: slice[0].mol });
          }}
        />
      </div>
      {!rows.length ? (
        <p>
          {failed
            ? "加载模板失败，请重新打开"
            : data.length
              ? "没有匹配的模板"
              : "正在载入…"}
        </p>
      ) : (
        <div className="hq-templates">
          {slice.map((entry, i) => (
            <button
              type="button"
              key={i}
              title={entry.name + " · " + entry.group}
              onClick={() => pick({ group: "template", template: entry.mol })}
            >
              <div className="hq-preview" aria-hidden="true">
                <Viewer value={entry.mol} enableToolbar={false} />
              </div>
              <span>{entry.name}</span>
              {!group && search.trim() && <small>{entry.group}</small>}
            </button>
          ))}
        </div>
      )}
      <footer>
        <span>共 {rows.length} 个模板</span>
        <span className="hq-space" />
        <button
          type="button"
          disabled={!page}
          onClick={() => setPage(page - 1)}
        >
          上一页
        </button>
        {page + 1} / {Math.max(1, Math.ceil(rows.length / count))}
        <button
          type="button"
          disabled={count * (page + 1) >= rows.length}
          onClick={() => setPage(page + 1)}
        >
          下一页
        </button>
      </footer>
    </Dialog>
  );
}

export function RGroups({
  current,
  pick,
  close,
}: {
  current?: string;
  pick: (symbol: string) => void;
  close: () => void;
}) {
  return (
    <Dialog title="R 基" icon="rgroup-label" close={close}>
      <div className="hq-rgroups">
        {Array.from({ length: 32 }, (_, i) => "R" + (i + 1)).map((tag) => (
          <button
            type="button"
            key={tag}
            aria-pressed={current === tag}
            data-focus={tag === (current ?? "R1") || undefined}
            onClick={() => pick(tag)}
          >
            {tag}
          </button>
        ))}
      </div>
      <footer>
        <button type="button" onClick={() => pick("*")}>
          任意原子 *
        </button>
        <button type="button" onClick={close}>
          取消
        </button>
      </footer>
    </Dialog>
  );
}
