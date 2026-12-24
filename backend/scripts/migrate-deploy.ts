/**
 * 生产入口 deploy/migrate-db.sh。预检在只读快照内完成，正式迁移在同一连接中
 * 锁表、执行 SQL、转换文档并核对结果。直接用 pg，避免旧库缺列时 Prisma 无法读表。
 */
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import {
  CONDITION_FIELDS, assertReactionDoc, docToText, isV2Doc,
  legacySectionsToDoc, v2ToV3Doc, type ConditionField, type ReactionDoc,
} from "../lib/reaction-doc";
import {
  conditionEntriesToRows, normalizeConditionEntries, MAX_CONDITION_VALUE,
} from "../lib/reaction-conditions";

const apply = process.argv[2] === "--apply";
const reportPath = process.argv[3];
const migrationId = "reaction-conditions-v4";
const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
const scriptDir = fileURLToPath(new URL(".", import.meta.url));

type Fixed = Partial<Record<ConditionField, string | null>>;
type Section = Fixed & {
  sectionType: string;
  reactions: { id: string; value: string }[];
  descriptions: { description: string; refPageNo: string | null }[];
};
type Reaction = Fixed & {
  id: string;
  name: string;
  sections: Section[];
  content?: ReactionDoc | null;
  contentText?: string | null;
  schemaVersion?: number;
};
const counts = {
  reactions: 0, legacy: 0, v2: 0, v3: 0, updated: 0, sections: 0,
  schemes: 0, blankSchemes: 0, conditionsAdded: 0, draftsUpdated: 0,
};
const conflicts: { id: string; name: string; field: string; values: string[]; chosen: string }[] = [];

function convert(content: ReactionDoc | null | undefined, sections: Section[]) {
  const legacy = content == null;
  const v2 = !legacy && isV2Doc(content);
  if (v2 && (content.type !== "doc" || content.content.some((n) => n.type !== "reactionSection"))) {
    throw new Error("v2 混有小节外节点，需先人工检查");
  }
  const doc = legacy ? legacySectionsToDoc(sections) : v2 ? v2ToV3Doc(content) : content;
  assertReactionDoc(doc);
  const schemes = (nodes: ReactionDoc["content"]): string[] => nodes.flatMap((node) =>
    node.type === "reactionScheme" ? [String(node.attrs?.kekule)] : schemes(node.content ?? []),
  );
  const actual = schemes(doc.content);
  const source = legacy
    ? sections.flatMap((s) => s.reactions.map((r) => r.value).filter((v) => v.trim()))
    : schemes(content.content);
  actual.sort();
  if (source.length !== actual.length || source.sort().some((value, i) => value !== actual[i])) {
    throw new Error("反应式内容或数量发生变化");
  }
  return { doc, schemeCount: actual.length, kind: legacy ? "legacy" : v2 ? "v2" : "v3" } as const;
}

// 与旧系统规则一致，固定列优先，其次按小节 ID 取首个有效值。冲突值留在报告和原表。
function oldConditions(row: Reaction) {
  const chosen: Fixed = {};
  for (const field of CONDITION_FIELDS) {
    const values = [...new Set([row, ...row.sections].map((s) => s[field]?.trim())
      .filter((s): s is string => !!s && s !== "-"))];
    const first = values[0];
    if (!first) continue;
    if (first.length > MAX_CONDITION_VALUE || (field === "microwave" && first !== "微波")) {
      throw new Error("无法无损转换条件 " + field);
    }
    chosen[field] = first;
    if (values.length > 1) conflicts.push({ id: row.id, name: row.name, field, values, chosen: first });
  }
  return conditionEntriesToRows(normalizeConditionEntries(chosen));
}

async function migrateReactions(backfilled: boolean, existing: Set<string>) {
  let after = "";
  for (;;) {
    const { rows } = await db.query<Reaction>(`
      SELECT r.*, COALESCE((
        SELECT json_agg(json_build_object(
          'sectionType', s."sectionType",
          'temperature', s.temperature, 'pressure', s.pressure, 'duration', s.duration,
          'concentration', s.concentration, 'solvent', s.solvent, 'microwave', s.microwave,
          'acidityBasicity', s."acidityBasicity", 'hydro', s.hydro,
          'reactions', COALESCE((SELECT json_agg(x ORDER BY x.id)
            FROM section_reaction x WHERE x."sectionId" = s.id), '[]'),
          'descriptions', COALESCE((SELECT json_agg(d ORDER BY d.id)
            FROM section_description d WHERE d."sectionId" = s.id), '[]')
        ) ORDER BY s.id) FROM reaction_section s WHERE s."reactionId" = r.id
      ), '[]') AS sections
      FROM reaction r WHERE r.id > $1 ORDER BY r.id LIMIT 100
    `, [after]);
    if (!rows.length) break;

    for (const row of rows) {
      after = row.id;
      try {
        if ((row.schemaVersion ?? 1) > 3) throw new Error("正文版本高于 3，请检查部署版本");
        const { doc, schemeCount, kind } = convert(row.content, row.sections);
        counts.reactions++;
        counts[kind]++;
        counts.sections += row.sections.length;
        counts.schemes += schemeCount;
        counts.blankSchemes += row.sections.flatMap((s) => s.reactions).filter((r) => !r.value.trim()).length;

        if (kind !== "v3" || row.schemaVersion !== 3 || row.contentText == null) {
          counts.updated++;
          if (apply) {
            // 不触发 Prisma @updatedAt，保留审核时使用的版本时间戳。
            await db.query(`UPDATE reaction SET content = $2::jsonb, "contentText" = $3,
              "schemaVersion" = 3 WHERE id = $1`, [row.id, JSON.stringify(doc), docToText(doc)]);
          }
        }
        if (existing.has(row.id) || (backfilled && kind === "v3")) continue;
        const conditions = oldConditions(row);
        counts.conditionsAdded += conditions.length;
        if (!apply) continue;
        for (const c of conditions) {
          await db.query(`INSERT INTO reaction_condition (id, "reactionId", key, label, value, position)
            VALUES ($1, $2, $3, $4, $5, $6)`, [randomUUID(), row.id, c.key, c.label, c.value, c.position]);
        }
      } catch (error) {
        throw new Error("reaction " + row.id + " — " + String(error));
      }
    }
  }
}

// 仅补齐旧式云草稿。保留 reactionSections、reviewInfo 和全部未知字段，已编辑的新草稿原样保留。
async function migrateDrafts() {
  const { rows } = await db.query(`SELECT id, data FROM draft
    WHERE jsonb_typeof(data->'reactionSections') = 'array'
      AND jsonb_typeof(data->'meta') = 'object'
      AND NOT (data ? 'content') AND NOT ((data->'meta') ? 'conditions')`);
  for (const { id, data } of rows) {
    try {
      const { doc } = convert(null, data.reactionSections);
      const conditions = normalizeConditionEntries(null, data.reactionSections);
      counts.draftsUpdated++;
      if (apply) {
        await db.query(`UPDATE draft SET data = jsonb_set(
          data || jsonb_build_object('content', $2::jsonb, 'schemaVersion', 3),
          '{meta,conditions}', $3::jsonb) WHERE id = $1`,
          [id, JSON.stringify(doc), JSON.stringify(conditions)]);
      }
    } catch (error) {
      throw new Error("draft " + id + " — " + String(error));
    }
  }
}

async function main() {
  if (!reportPath || (!apply && process.argv[2] !== "--check") || !process.env.DATABASE_URL) {
    throw new Error("请通过 deploy/migrate-db.sh 运行");
  }
  await db.connect();
  await db.query(apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await db.query("SET LOCAL search_path TO public; SET LOCAL lock_timeout TO '10s'");
  if (apply) {
    await db.query(`SELECT pg_advisory_xact_lock(hashtext('chemistry-deploy'));
      LOCK TABLE reaction, reaction_section, section_reaction, section_description, draft IN SHARE ROW EXCLUSIVE MODE`);
  }
  const { rows: [target] } = await db.query(`
    SELECT current_database() AS db, current_user AS role, current_setting('port') AS port,
      to_regclass('public.reaction_condition') IS NOT NULL AS conditions,
      to_regclass('public._chemistry_migrations') IS NOT NULL AS migrations,
      (SELECT count(*)::int FROM reaction) AS total,
      (SELECT count(*)::int FROM draft) AS drafts,
      (SELECT count(embedding)::int FROM rag_chunk) AS vectors`);
  console.log("数据库", target);
  const { rows: owners } = await db.query(`
    SELECT relname, pg_get_userbyid(relowner) AS owner FROM pg_class
    WHERE relnamespace = 'public'::regnamespace
      AND relname IN ('reaction','reaction_tag','reaction_pattern','molecule_role',
                      'section_description','rag_chunk','reaction_condition')
      AND NOT pg_has_role(relowner, 'USAGE')`);
  if (owners.length) throw new Error("当前角色没有表所有权，见 deploy/README.md " + JSON.stringify(owners));
  if (apply) {
    const patches = fs.readdirSync(scriptDir).filter((name) => /^apply-.*\.sql$/.test(name)).sort();
    for (const file of [...patches, "rag_pgvector.sql"]) {
      console.log("执行", file);
      await db.query(fs.readFileSync(scriptDir + file, "utf8"));
    }
    await db.query("LOCK TABLE reaction_condition IN SHARE ROW EXCLUSIVE MODE");
  }

  const backfilled = target.migrations && (await db.query(
    "SELECT 1 FROM _chemistry_migrations WHERE id = $1", [migrationId])).rowCount === 1;
  const prior = target.conditions ? (await db.query('SELECT "reactionId" FROM reaction_condition')).rows : [];
  await migrateReactions(backfilled, new Set(prior.map((r) => r.reactionId)));
  await migrateDrafts();

  if (counts.reactions !== target.total) throw new Error("反应总数不一致");
  if (apply) {
    await db.query('ALTER TABLE reaction ALTER COLUMN "schemaVersion" SET NOT NULL');
    const { rows: [check] } = await db.query(`SELECT
      (SELECT count(*)::int FROM reaction WHERE "schemaVersion" = 3
        AND content->>'type' = 'doc' AND "contentText" IS NOT NULL) AS docs,
      (SELECT count(*)::int FROM reaction_condition) AS conditions,
      (SELECT count(*)::int FROM draft) AS drafts,
      (SELECT count(embedding)::int FROM rag_chunk) AS vectors`);
    if (check.docs !== target.total || check.conditions !== prior.length + counts.conditionsAdded ||
        check.drafts !== target.drafts || check.vectors !== target.vectors) {
      throw new Error("迁移后核对失败 " + JSON.stringify(check));
    }
    await db.query("INSERT INTO _chemistry_migrations(id) VALUES ($1) ON CONFLICT DO NOTHING", [migrationId]);
  }
  console.log("迁移统计", counts);
  console.log("条件冲突", new Set(conflicts.map((c) => c.id)).size, "条反应，", conflicts.length, "个字段");
  fs.writeFileSync(reportPath, JSON.stringify({ apply, target, counts, conflicts }, null, 2), { mode: 0o600, flag: "wx" });
  await db.query(apply ? "COMMIT" : "ROLLBACK");
  console.log(apply ? "迁移已提交。" : "只读预检完成。", "报告", reportPath);
}

main().catch(async (error) => {
  console.error("迁移失败", error.message);
  process.exitCode = 1;
  await db.query("ROLLBACK").catch(() => {});
}).finally(() => db.end());
