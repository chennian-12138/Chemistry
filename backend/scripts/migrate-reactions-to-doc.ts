/**
 * v3 迁移：把 reaction_section / v2 文档升级成 v3 单文档（标题控制结构），
 * 并把旧小节条件合并到 reaction 表的 8 个条件字段。
 *
 * 用法（backend 目录下）：
 *   NODE_ENV=development npx tsx scripts/migrate-reactions-to-doc.ts            # 预览
 *   NODE_ENV=development npx tsx scripts/migrate-reactions-to-doc.ts --apply    # 写入
 *   ... --reaction <id>         # 只处理一条
 *   ... --force                 # 从旧 sections 强制重建（仅本地迭代用）
 *
 * 旧的 sections 不会被删除，读取端在 content 缺失时仍可 fallback。
 */
import "../lib/env";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { prisma } from "../lib/prisma";
import {
  CONDITION_FIELDS,
  assertReactionDoc,
  conditionsFromSections,
  docToText,
  isReactionDoc,
  isV2Doc,
  legacySectionsToDoc,
  normalizeConditions,
  v2ToV3Doc,
  type ReactionConditions,
  type ReactionDoc,
} from "../lib/reaction-doc";

const APPLY = process.argv.includes("--apply");
/** 强制从旧 sections 重建（会覆盖 v3 手工编辑；仅本地迭代用） */
const FORCE = process.argv.includes("--force");
const REACTION_ARG = process.argv.indexOf("--reaction");
const ONLY_REACTION =
  REACTION_ARG >= 0 ? (process.argv[REACTION_ARG + 1] ?? null) : null;

type SectionRow = {
  id: string;
  sectionType: string;
  temperature: string | null;
  pressure: string | null;
  duration: string | null;
  concentration: string | null;
  solvent: string | null;
  microwave: string | null;
  acidityBasicity: string | null;
  hydro: string | null;
  reactions: { id: string; value: string }[];
  descriptions: { id: string; description: string; refPageNo: string | null }[];
};

type ReactionRow = {
  id: string;
  name: string;
  content: unknown;
  schemaVersion: number;
  temperature: string | null;
  pressure: string | null;
  duration: string | null;
  concentration: string | null;
  solvent: string | null;
  microwave: string | null;
  acidityBasicity: string | null;
  hydro: string | null;
  sections: SectionRow[];
};

function conflictReport(sections: SectionRow[]): Record<string, string[]> {
  const conflicts: Record<string, string[]> = {};
  for (const field of CONDITION_FIELDS) {
    const values = new Set<string>();
    for (const section of sections) {
      const value = section[field];
      if (typeof value === "string" && value.trim() && value.trim() !== "-") {
        values.add(value.trim());
      }
    }
    if (values.size > 1) conflicts[field] = [...values];
  }
  return conflicts;
}

function existingConditions(reaction: ReactionRow): ReactionConditions {
  return normalizeConditions({
    temperature: reaction.temperature,
    pressure: reaction.pressure,
    duration: reaction.duration,
    concentration: reaction.concentration,
    solvent: reaction.solvent,
    microwave: reaction.microwave,
    acidityBasicity: reaction.acidityBasicity,
    hydro: reaction.hydro,
  });
}

function conditionColumns(conditions: ReactionConditions) {
  return {
    temperature: conditions.temperature === "-" ? null : conditions.temperature,
    pressure: conditions.pressure === "-" ? null : conditions.pressure,
    duration: conditions.duration === "-" ? null : conditions.duration,
    concentration: conditions.concentration === "-" ? null : conditions.concentration,
    solvent: conditions.solvent === "-" ? null : conditions.solvent,
    microwave: conditions.microwave === "-" ? null : conditions.microwave,
    acidityBasicity:
      conditions.acidityBasicity === "-" ? null : conditions.acidityBasicity,
    hydro: conditions.hydro === "-" ? null : conditions.hydro,
  };
}

function countSchemes(doc: ReactionDoc): number {
  let count = 0;
  const walk = (nodes: ReactionDoc["content"] | undefined): void => {
    for (const node of nodes ?? []) {
      if (node.type === "reactionScheme") count += 1;
      walk(node.content);
    }
  };
  walk(doc.content);
  return count;
}

function legacySchemeCount(reaction: ReactionRow): number {
  return reaction.sections.reduce(
    (sum, section) => sum + section.reactions.filter((item) => item.value.trim()).length,
    0,
  );
}

async function main(): Promise<void> {
  const reactions = (await prisma.reaction.findMany({
    ...(ONLY_REACTION ? { where: { id: ONLY_REACTION } } : {}),
    include: {
      sections: {
        include: {
          reactions: { orderBy: { id: "asc" } },
          descriptions: { orderBy: { id: "asc" } },
        },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { id: "asc" },
  })) as unknown as ReactionRow[];

  if (reactions.length === 0) {
    console.log("没有找到反应。");
    return;
  }

  console.log("=== 反应正文 v3 迁移 ===");
  console.log("模式:", APPLY ? "写入" : "预览");
  console.log("反应数:", reactions.length);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const reportPath = "/tmp/reaction_doc_v3_migration_" + stamp + ".json";
  const backupPath = "/tmp/reactions_before_doc_v3_" + stamp + ".json";

  const rows = reactions.map((reaction) => {
    let doc: ReactionDoc;
    let source: "v3" | "v2" | "legacy";
    let error: string | null = null;

    if (FORCE && reaction.sections.length > 0) {
      doc = legacySectionsToDoc(reaction.sections);
      source = "legacy";
    } else if (reaction.content) {
      if (isV2Doc(reaction.content)) {
        doc = v2ToV3Doc(reaction.content as ReactionDoc);
        source = "v2";
      } else if (isReactionDoc(reaction.content)) {
        doc = reaction.content;
        source = "v3";
      } else {
        doc = legacySectionsToDoc(reaction.sections);
        source = "legacy";
        error = "已有 content 不是合法 v3 文档，改用旧 sections 组装";
      }
    } else {
      doc = legacySectionsToDoc(reaction.sections);
      source = "legacy";
    }

    const conditions = reaction.sections.length > 0
      ? conditionsFromSections(reaction.sections)
      : existingConditions(reaction);
    const conflicts = conflictReport(reaction.sections);
    const contentText = docToText(doc);

    let validationError: string | null = null;
    try {
      assertReactionDoc(doc);
    } catch (err) {
      validationError = err instanceof Error ? err.message : String(err);
    }

    return {
      id: reaction.id,
      name: reaction.name,
      doc,
      source,
      error,
      conditions,
      conflicts,
      contentText,
      sectionCount: reaction.sections.length,
      schemeCount: countSchemes(doc),
      legacySchemeCount: legacySchemeCount(reaction),
      validationError,
    };
  });

  const invalid = rows.filter((row) => row.validationError);
  const conflictRows = rows.filter((row) => Object.keys(row.conflicts).length > 0);
  const sourceCount = rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.source] = (acc[row.source] ?? 0) + 1;
    return acc;
  }, {});

  console.log("来源:", JSON.stringify(sourceCount));
  console.log("小节总数:", rows.reduce((sum, row) => sum + row.sectionCount, 0));
  console.log("反应式总数:", rows.reduce((sum, row) => sum + row.schemeCount, 0));
  console.log("旧反应式总数:", rows.reduce((sum, row) => sum + row.legacySchemeCount, 0));
  console.log("校验失败:", invalid.length);
  for (const row of invalid) console.log("  ✗", row.name, row.validationError);
  console.log("条件冲突:", conflictRows.length);
  for (const row of conflictRows) {
    console.log("  ⚠", row.name, JSON.stringify(row.conflicts));
  }

  console.log("\n--- 抽样 ---");
  for (const row of rows.slice(0, 3)) {
    console.log("·", row.name, "[" + row.source + "]");
    console.log("  标题:", row.doc.content.filter((node) => node.type === "heading").map((node) => node.content?.[0]?.text).join(" / ") || "(无)");
    console.log("  反应式:", row.schemeCount, "段; 文本:", row.contentText.slice(0, 120));
  }

  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        mode: APPLY ? "apply" : "dry-run",
        total: rows.length,
        sourceCount,
        invalid: invalid.map((row) => ({ id: row.id, name: row.name, error: row.validationError })),
        conflicts: conflictRows.map((row) => ({
          id: row.id,
          name: row.name,
          conflicts: row.conflicts,
          chosen: row.conditions,
        })),
        rows: rows.map((row) => ({ ...row, doc: undefined })),
      },
      null,
      2,
    ),
  );
  console.log("\n报告:", reportPath);

  if (!APPLY) {
    console.log("预览模式：未写入数据库。确认后加 --apply。");
    return;
  }

  fs.writeFileSync(backupPath, JSON.stringify(reactions, null, 2));
  console.log("备份:", backupPath);

  let updated = 0;
  for (const row of rows) {
    if (row.validationError) {
      console.warn("⚠️ 文档校验失败，跳过:", row.name, row.validationError);
      continue;
    }
    if (row.schemeCount !== row.legacySchemeCount && row.source !== "v3") {
      console.warn(
        "⚠️ 反应式数量不一致，跳过:",
        row.name,
        row.schemeCount,
        "!=",
        row.legacySchemeCount,
      );
      continue;
    }

    await prisma.reaction.update({
      where: { id: row.id },
      data: {
        content: row.doc as any,
        contentText: row.contentText,
        schemaVersion: 3,
        ...conditionColumns(row.conditions),
      },
    });
    updated += 1;
  }

  console.log("已写入:", updated);
  const remaining = await prisma.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count
    FROM reaction
    WHERE content IS NULL OR "schemaVersion" < 3
  `;
  console.log("仍不是 v3 的反应:", remaining[0]?.count ?? 0);
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  main()
    .catch((error) => {
      console.error("迁移失败:", error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
