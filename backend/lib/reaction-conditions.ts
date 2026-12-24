// 反应条件 v4：按需添加的条件条目。
//
// 一条条件就是一行：内置 key（温度/光照/...）或自定义（key=custom + label）。
// 数据库对应 reaction_condition 子表；旧版 reaction.temperature 等固定列不再读写，
// 只在 schema 里保留一个版本，方便回滚/清理。
//
// 约定：
// - 没添加 = 未记录；“无 / 无水 / 避光” 才是明确值；
// - 微波这类 flag 条件用 value = "" 表示，不强迫用户填值；
// - 内置 key 只允许 CONDITION_KEYS 中的值，自定义统一 key=custom，避免出现
//   temp / Temperature / 温度 这种重复 key。

import { localizeEnum, type Locale } from "./i18n";

export const CONDITION_KEYS = [
  "temperature",
  "pressure",
  "duration",
  "concentration",
  "solvent",
  "microwave",
  "light",
  "acidityBasicity",
  "hydro",
] as const;

export type ConditionKey = (typeof CONDITION_KEYS)[number];

export type ConditionInput = "select" | "flag";

export type ConditionDef = {
  label: string;
  input: ConditionInput;
  options: readonly string[];
};

export const CONDITION_DEFS: Record<ConditionKey, ConditionDef> = {
  temperature: {
    label: "温度",
    input: "select",
    options: ["高温", "加热", "室温", "低温"],
  },
  pressure: {
    label: "压力",
    input: "select",
    options: ["高压", "低压"],
  },
  duration: {
    label: "时间",
    input: "select",
    options: ["短时间反应", "长时间反应"],
  },
  concentration: {
    label: "浓度",
    input: "select",
    options: ["高浓度", "低浓度", "痕量"],
  },
  solvent: {
    label: "溶剂类型",
    input: "select",
    options: ["无", "非极性溶剂", "极性质子溶剂", "极性非质子溶剂"],
  },
  microwave: {
    label: "微波",
    input: "flag",
    options: [],
  },
  light: {
    label: "光照",
    input: "select",
    options: ["光照", "避光", "紫外光", "可见光"],
  },
  acidityBasicity: {
    label: "酸碱性",
    input: "select",
    options: [
      "强酸",
      "酸",
      "弱酸",
      "中性",
      "弱碱性",
      "碱性",
      "强碱性",
      "Lewis酸",
      "Lewis碱",
    ],
  },
  hydro: {
    label: "水含量",
    input: "select",
    options: ["水", "无水"],
  },
};

export type BuiltinConditionEntry = {
  key: ConditionKey;
  value: string;
};

export type CustomConditionEntry = {
  key: "custom";
  label: string;
  value: string;
};

export type ConditionEntry = BuiltinConditionEntry | CustomConditionEntry;

export const CUSTOM_CONDITION_KEY = "custom" as const;

export const MAX_CONDITIONS = 32;
export const MAX_CONDITION_LABEL = 50;
export const MAX_CONDITION_VALUE = 200;

export function isConditionKey(value: unknown): value is ConditionKey {
  return (
    typeof value === "string" &&
    (CONDITION_KEYS as readonly string[]).includes(value)
  );
}

export function createConditionEntry(
  key: ConditionKey | typeof CUSTOM_CONDITION_KEY,
): ConditionEntry {
  if (key === CUSTOM_CONDITION_KEY) {
    return { key: CUSTOM_CONDITION_KEY, label: "", value: "" };
  }
  return { key, value: "" };
}

function clean(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function builtinValue(key: ConditionKey, value: unknown): string {
  if (CONDITION_DEFS[key].input === "flag") return "";
  const cleaned = clean(value, MAX_CONDITION_VALUE);
  // v4 不再使用 "-" 表示未填写；老客户端如果还传 "-" 一律当空值。
  return cleaned === "-" ? "" : cleaned;
}

function pushEntry(entries: ConditionEntry[], entry: ConditionEntry): void {
  if (entries.length >= MAX_CONDITIONS) return;

  if (entry.key === CUSTOM_CONDITION_KEY) {
    const label = clean(entry.label, MAX_CONDITION_LABEL);
    if (!label) return;
    entries.push({
      key: CUSTOM_CONDITION_KEY,
      label,
      value: clean(entry.value, MAX_CONDITION_VALUE),
    });
    return;
  }

  const value = builtinValue(entry.key, entry.value);
  if (CONDITION_DEFS[entry.key].input !== "flag" && !value) return;
  entries.push({ key: entry.key, value });
}

function parseArray(value: unknown[]): ConditionEntry[] {
  const entries: ConditionEntry[] = [];
  const seen = new Set<string>();

  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const key = record.key;

    if (key === CUSTOM_CONDITION_KEY) {
      const label = clean(record.label, MAX_CONDITION_LABEL);
      if (!label) continue;
      const dedupe = "custom:" + label;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      pushEntry(entries, {
        key: CUSTOM_CONDITION_KEY,
        label,
        value: clean(record.value, MAX_CONDITION_VALUE),
      });
      continue;
    }

    if (!isConditionKey(key) || seen.has(key)) continue;
    seen.add(key);
    pushEntry(entries, { key, value: builtinValue(key, record.value) });
  }

  return entries;
}

function parseLegacyObject(value: Record<string, unknown>): ConditionEntry[] {
  const entries: ConditionEntry[] = [];
  const seen = new Set<string>();

  for (const key of CONDITION_KEYS) {
    const raw = value[key];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "-") continue;
    if (seen.has(key)) continue;
    seen.add(key);
    pushEntry(entries, { key, value: builtinValue(key, trimmed) });
  }

  // 兼容 { custom: [{ label, value }] } 的中间形态。
  const custom = value.custom;
  if (Array.isArray(custom)) {
    for (const item of custom) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const label = clean(record.label, MAX_CONDITION_LABEL);
      if (!label) continue;
      const dedupe = "custom:" + label;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      pushEntry(entries, {
        key: CUSTOM_CONDITION_KEY,
        label,
        value: clean(record.value, MAX_CONDITION_VALUE),
      });
    }
  }

  return entries;
}

function parseConditionValue(value: unknown): ConditionEntry[] {
  if (Array.isArray(value)) return parseArray(value);
  if (value && typeof value === "object") {
    return parseLegacyObject(value as Record<string, unknown>);
  }
  return [];
}

/**
 * 把任意来源的条件归一化成条目数组。
 *
 * - 新数据：ConditionEntry[]
 * - 旧数据：{ temperature: "室温", ..., custom: [...] }
 * - value 为 null/undefined 时才回退到旧 reactionSections；空数组表示“明确没有条件”。
 */
export function normalizeConditionEntries(
  value: unknown,
  legacySections?: unknown,
): ConditionEntry[] {
  const entries = parseConditionValue(value);
  if (entries.length > 0) return entries;

  // undefined/null：旧数据没有条件字段；空对象：旧版本可能只写了全 "-"，
  // 这两种情况都允许从旧 reactionSections 回退。空数组 [] 表示明确清空，不回退。
  if (value === undefined || value === null) {
    return conditionEntriesFromSections(legacySections);
  }
  if (!Array.isArray(value) && value && typeof value === "object") {
    const fallback = conditionEntriesFromSections(legacySections);
    if (fallback.length > 0) return fallback;
  }
  return entries;
}

/** 旧 reactionSections 的兼容读取：每个内置字段取第一个非 "-" 值。 */
export function conditionEntriesFromSections(sections: unknown): ConditionEntry[] {
  if (!Array.isArray(sections)) return [];

  const entries: ConditionEntry[] = [];

  // 按 CONDITION_KEYS 的固定顺序取每个字段的第一个非 "-" 值，
  // 避免旧小节顺序决定新条目的展示顺序。
  for (const key of CONDITION_KEYS) {
    for (const section of sections) {
      if (!section || typeof section !== "object") continue;
      const record = section as Record<string, unknown>;
      const raw = record[key];
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      if (!trimmed || trimmed === "-") continue;
      pushEntry(entries, { key, value: builtinValue(key, trimmed) });
      break;
    }
  }

  return entries;
}

export type ConditionRow = {
  key: string;
  label: string | null;
  value: string | null;
  position?: number;
};

export type ConditionRowCreate = {
  key: string;
  label: string | null;
  value: string | null;
  position: number;
};

export function conditionEntriesToRows(
  entries: ConditionEntry[],
): ConditionRowCreate[] {
  return entries.map((entry, position) => ({
    key: entry.key,
    label: entry.key === CUSTOM_CONDITION_KEY ? entry.label : null,
    value: entry.value.trim() ? entry.value.trim() : null,
    position,
  }));
}

export function conditionRowsToEntries(
  rows: readonly ConditionRow[] | null | undefined,
): ConditionEntry[] {
  if (!rows || rows.length === 0) return [];

  const sorted = [...rows].sort(
    (a, b) => (a.position ?? 0) - (b.position ?? 0),
  );
  const entries: ConditionEntry[] = [];

  for (const row of sorted) {
    if (row.key === CUSTOM_CONDITION_KEY) {
      pushEntry(entries, {
        key: CUSTOM_CONDITION_KEY,
        label: clean(row.label, MAX_CONDITION_LABEL),
        value: clean(row.value, MAX_CONDITION_VALUE),
      });
      continue;
    }

    if (!isConditionKey(row.key)) continue;
    pushEntry(entries, {
      key: row.key,
      value: builtinValue(row.key, row.value),
    });
  }

  return entries;
}

export function localizeConditionEntries(
  entries: ConditionEntry[],
  locale: Locale,
): ConditionEntry[] {
  if (locale === "zh") return entries;
  return entries.map((entry) => {
    if (entry.key === CUSTOM_CONDITION_KEY) return entry;
    return {
      key: entry.key,
      value: entry.value
        ? (localizeEnum(entry.value, locale) ?? entry.value)
        : entry.value,
    };
  });
}

/** 纯文本投影；后续做条件搜索/RAG 时可以直接用。 */
export function conditionEntriesToText(entries: ConditionEntry[]): string {
  return entries
    .map((entry) => {
      const label =
        entry.key === CUSTOM_CONDITION_KEY
          ? entry.label
          : CONDITION_DEFS[entry.key].label;
      return entry.value ? `${label} ${entry.value}` : label;
    })
    .join("；");
}
