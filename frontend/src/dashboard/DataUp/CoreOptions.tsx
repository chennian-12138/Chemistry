"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { elements, matchesElement, type Core, type MapHint, type NeighborRule } from "@/lib/smarts-core";

const bondNames: Record<string, string> = {
  "~": "任意键",
  "-": "单键",
  "=": "双键",
  "#": "三键",
  ":": "芳香键",
};

function CoreDrawing({
  core,
  active,
  select,
  pick,
}: {
  core: Core;
  active: number;
  select: (id: number) => void;
  pick?: (symbol: string, bond: string) => void;
}) {
  const x = core.atoms.map((a) => a.x);
  const y = core.atoms.map((a) => a.y);
  const bounds = [
    Math.min(...x) - 0.6,
    Math.min(...y) - 0.55,
    Math.max(...x) - Math.min(...x) + 1.2,
    Math.max(...y) - Math.min(...y) + 1.1,
  ];
  const atoms = new Map(core.atoms.map((atom) => [atom.id, atom]));
  const sites = new Map(core.sites.map((site) => [site.id, site]));
  return (
    <svg className="h-44 w-full sm:h-52" viewBox={bounds.join(" ")} aria-label="核心与外围原子">
      {core.bonds.map(({ a, b, bond }, i) => {
        const start = atoms.get(a);
        const end = atoms.get(b);
        if (!start || !end) return null;
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const offsets =
          bond === "#" ? [-0.09, 0, 0.09] : bond === "=" || bond === ":" ? [-0.05, 0.05] : [0];
        return (
          <g key={i} stroke={sites.has(a) && sites.has(b) ? "#0f766e" : "#94a3b8"} strokeWidth={0.032}>
            {offsets.map((offset) => (
              <line
                key={offset}
                x1={start.x}
                y1={start.y}
                x2={end.x}
                y2={end.y}
                transform={`translate(${offset * -Math.sin(angle)} ${offset * Math.cos(angle)})`}
                strokeDasharray={bond === ":" && offset > 0 ? "0.08 0.05" : undefined}
              />
            ))}
          </g>
        );
      })}
      {core.atoms.map(({ id, element, x, y }) => {
        const site = sites.get(id);
        const edge = core.bonds.find(
          (e) => (e.a === active && e.b === id) || (e.b === active && e.a === id),
        );
        const chosen =
          !site &&
          edge &&
          sites
            .get(active)
            ?.rules.find(
              (r) => (r.bond === "~" || r.bond === edge.bond) && matchesElement(r.element, element),
            );
        const action = site
          ? () => select(id)
          : pick && edge && /^[A-Z][a-z]?$/.test(element)
            ? () => pick(element, edge.bond)
            : undefined;
        const selected = id === active;
        const label = site ? `${element}:${site.map || "?"}` : element;
        return (
          <g
            key={id}
            transform={`translate(${x} ${y})`}
            onClick={action}
            role={action ? "button" : undefined}
            tabIndex={action ? 0 : undefined}
            onKeyDown={(e) => {
              if (action && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                action();
              }
            }}
            aria-label={site ? `选择核心 ${label}` : action ? `选择外围 ${element}` : undefined}
            className={action ? "cursor-pointer hover:opacity-75" : ""}
          >
            <rect
              x={site ? -0.36 : -0.2}
              y={-0.2}
              width={site ? 0.72 : 0.4}
              height={0.4}
              rx={0.13}
              strokeWidth={0.02}
              stroke={site ? "#0f766e" : action ? "#64748b" : "#e2e8f0"}
              fill={
                selected
                  ? "#0f766e"
                  : site
                    ? "#ccfbf1"
                    : chosen
                      ? chosen.exclude
                        ? "#fecaca"
                        : "#bbf7d0"
                      : "#ffffff"
              }
            />
            <text
              y={0.01}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={label.length > 4 ? 0.14 : 0.19}
              fontWeight={600}
              fill={selected ? "white" : site ? "#115e59" : "#475569"}
            >
              {label}
            </text>
            {chosen && (
              <text
                x={0.15}
                y={-0.13}
                fontSize={0.24}
                fontWeight={700}
                fill={chosen.exclude ? "#b91c1c" : "#15803d"}
              >
                {chosen.exclude ? "−" : "+"}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export default function CoreOptions({
  core,
  onChange,
  product,
  opposite,
}: {
  core: Core;
  onChange: (next: Core) => void;
  product: boolean;
  opposite: MapHint[];
}) {
  const [active, setActive] = useState(
    core.sites.find((s) => s.element !== "H")?.id ?? core.sites[0].id,
  );
  const [exclude, setExclude] = useState(false);
  const [bond, setBond] = useState("~");
  const site = core.sites.find((s) => s.id === active)!;
  const editable = !product && site.element !== "H";

  function toggle(element: string, bond: string, remove = false) {
    const existing = site.rules.find((r) => r.element === element && r.bond === bond);
    const rules: NeighborRule[] = site.rules.filter((r) => r !== existing);
    if (!remove && existing?.exclude !== exclude) rules.push({ element, bond, exclude });
    onChange({ ...core, sites: core.sites.map((s) => (s === site ? { ...s, rules } : s)) });
  }

  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <div className="rounded-lg border bg-slate-50 p-2">
          <CoreDrawing
            core={core}
            active={active}
            select={setActive}
            pick={editable ? toggle : undefined}
          />
          <p className="text-center text-xs text-slate-600">
            {product
              ? "点击绿色核心原子核对编号"
              : "点击绿色原子切换位点，点击相邻灰色原子按图中键型选取元素"}
          </p>
        </div>
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
          {core.sites.map((s) => (
            <Button
              type="button"
              key={s.id}
              size="sm"
              variant={s === site ? "default" : "outline"}
              onClick={() => setActive(s.id)}
              aria-pressed={s === site}
            >
              {s.element}:{s.map || "?"}
              {s.rules.length > 0 && ` · ${s.rules.length} 条`}
            </Button>
          ))}
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        <label className="flex items-center gap-3 text-sm font-medium">
          {site.element} 映射号
          <Input
            inputMode="numeric"
            value={site.map}
            className="w-24"
            onChange={(e) => {
              const map = e.target.value;
              if (/^\d*$/.test(map))
                onChange({ ...core, sites: core.sites.map((s) => (s === site ? { ...s, map } : s)) });
            }}
          />
          <span className="text-xs font-normal text-muted-foreground">
            核心共 {core.sites.length} 个原子
          </span>
        </label>
        {!!opposite.length && (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {product ? "反应物和试剂" : "产物"}已有编号。同元素按顺序建议，请核对对应关系。点击可换号。
            </p>
            <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
              {opposite.map((hint, i) => (
                <Button
                  key={i}
                  type="button"
                  size="xs"
                  variant={hint.map === site.map ? "default" : "outline"}
                  disabled={hint.element !== site.element}
                  onClick={() =>
                    onChange({
                      ...core,
                      sites: core.sites.map((s) => {
                        if (s === site) return { ...s, map: hint.map };
                        if (s.map === hint.map && s.element === site.element)
                          return { ...s, map: site.map };
                        return s;
                      }),
                    })
                  }
                >
                  {hint.element}:{hint.map}
                </Button>
              ))}
            </div>
          </div>
        )}
        {editable ? (
          <>
            <div className="flex items-center gap-1.5 border-t pt-3">
              <Button
                type="button"
                size="sm"
                aria-pressed={!exclude}
                variant={!exclude ? "default" : "outline"}
                className={!exclude ? "bg-teal-700 hover:bg-teal-800" : ""}
                onClick={() => setExclude(false)}
              >
                正选
              </Button>
              <Button
                type="button"
                size="sm"
                aria-pressed={exclude}
                variant={exclude ? "destructive" : "outline"}
                onClick={() => setExclude(true)}
              >
                反选
              </Button>
              <select
                aria-label="外围键型"
                className="ml-auto h-8 rounded-md border bg-background px-2 text-sm"
                value={bond}
                onChange={(e) => setBond(e.target.value)}
              >
                {Object.entries(bondNames).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-muted-foreground">
              正选要求出现，反选禁止出现。仅检查直连的外围原子，其余连接不限。
            </p>
            {site.rules.filter((r) => !r.exclude).length > 1 && (
              <label className="flex items-center gap-2 text-sm">
                多个正选条件
                <select
                  className="h-8 rounded-md border bg-background px-2"
                  value={site.anyPositive ? "any" : "all"}
                  onChange={(e) =>
                    onChange({
                      ...core,
                      sites: core.sites.map((s) =>
                        s === site ? { ...s, anyPositive: e.target.value === "any" } : s,
                      ),
                    })
                  }
                >
                  <option value="all">全部满足</option>
                  <option value="any">满足任一</option>
                </select>
              </label>
            )}
            <div className="flex flex-wrap gap-1.5">
              {elements.map((element) => {
                const picked = site.rules.find((r) => r.element === element && r.bond === bond);
                return (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    key={element}
                    disabled={element === "H" && !["~", "-"].includes(bond)}
                    className={
                      picked
                        ? picked.exclude
                          ? "border-red-300 bg-red-50 text-red-700"
                          : "border-teal-300 bg-teal-50 text-teal-800"
                        : ""
                    }
                    onClick={() => toggle(element, bond)}
                  >
                    {element}
                  </Button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {site.rules.length ? (
                site.rules.map((r) => (
                  <button
                    key={r.bond + r.element}
                    type="button"
                    onClick={() => toggle(r.element, r.bond, true)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs ${r.exclude ? "bg-red-50 text-red-700" : "bg-teal-50 text-teal-800"}`}
                  >
                    {r.exclude ? "排除" : "要求"} {bondNames[r.bond]} {r.element}{" "}
                    <X className="size-3" />
                  </button>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">当前位点的外围不限</p>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {product
              ? "产物需要具体原子和键。请在反应物侧设置外围匹配条件。"
              : "已映射的氢参与核心反应。请选择与它相连的重原子设置外围条件。"}
          </p>
        )}
      </div>
    </div>
  );
}
