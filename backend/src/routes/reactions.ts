import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { requireUser } from "../../lib/guard";
import { ReviewStatus } from "../../generated/prisma/client";
import {
  assertReactionDoc,
  docToText,
  ensureReactionDoc,
  type ReactionDoc,
} from "../../lib/reaction-doc";
import {
  conditionEntriesFromSections,
  conditionEntriesToRows,
  conditionRowsToEntries,
  normalizeConditionEntries,
  type ConditionEntry,
} from "../../lib/reaction-conditions";

const router = Router();

type TagInput = { name: string };

function buildTags(raw: unknown): TagInput[] {
  if (typeof raw !== "string") return [];
  const seen = new Set<string>();
  const tags: TagInput[] = [];
  for (const part of raw.split(",")) {
    const name = part.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    tags.push({ name });
  }
  return tags;
}

function tagConnectOrCreate(tags: TagInput[]) {
  return tags.map((tag) => ({
    where: { name: tag.name },
    create: { name: tag.name },
  }));
}

type MoleculeInput = {
  smarts?: unknown;
  name?: unknown;
  role?: string;
};

function moleculeCreate(molecule: MoleculeInput, role: string) {
  return {
    smarts: typeof molecule.smarts === "string" ? molecule.smarts : "",
    name: typeof molecule.name === "string" ? molecule.name : "",
    role,
  };
}

function patternCreate(pattern: any) {
  return {
    name: typeof pattern?.name === "string" ? pattern.name : "",
    molecules: {
      create: [
        ...(Array.isArray(pattern?.patternReactants) ? pattern.patternReactants : []).map(
          (m: MoleculeInput) => moleculeCreate(m, "反应物"),
        ),
        ...(Array.isArray(pattern?.patternRegents) ? pattern.patternRegents : []).map(
          (m: MoleculeInput) => moleculeCreate(m, "反应试剂"),
        ),
        ...(Array.isArray(pattern?.patternProducts) ? pattern.patternProducts : []).map(
          (m: MoleculeInput) => moleculeCreate(m, "产物"),
        ),
      ],
    },
  };
}

function legacySectionCreate(section: any) {
  return {
    sectionType: typeof section?.sectionType === "string" ? section.sectionType : "其它",
    temperature: section?.temperature === "-" ? null : section?.temperature || null,
    pressure: section?.pressure === "-" ? null : section?.pressure || null,
    duration: section?.duration === "-" ? null : section?.duration || null,
    concentration: section?.concentration === "-" ? null : section?.concentration || null,
    solvent: section?.solvent === "-" ? null : section?.solvent || null,
    microwave: section?.microwave === "-" ? null : section?.microwave || null,
    acidityBasicity: section?.acidityBasicity === "-" ? null : section?.acidityBasicity || null,
    hydro: section?.hydro === "-" ? null : section?.hydro || null,
    reactions: {
      create: (Array.isArray(section?.reactions) ? section.reactions : [])
        .map((r: any) => ({ value: typeof r?.value === "string" ? r.value : "" }))
        .filter((r: { value: string }) => r.value.length > 0),
    },
    descriptions: {
      create: (Array.isArray(section?.descriptions) ? section.descriptions : [])
        .map((d: any) => ({
          description: typeof d?.description === "string" ? d.description : "",
          refPageNo: typeof d?.refPageNo === "string" ? d.refPageNo : "",
        }))
        .filter((d: { description: string }) => d.description.trim().length > 0),
    },
  };
}

function resolveConditions(data: any): ConditionEntry[] {
  if (data?.meta?.conditions !== undefined) {
    return normalizeConditionEntries(data.meta.conditions, data.reactionSections);
  }
  if (data?.conditions !== undefined) {
    return normalizeConditionEntries(data.conditions, data.reactionSections);
  }
  return conditionEntriesFromSections(data?.reactionSections);
}

/**
 * 新前端只传 content（v3 单文档）；旧客户端仍可能传 reactionSections 或 v2 文档。
 * 两种都接受，但数据库里以 content + contentText 为准。
 */
function resolveContent(data: any): { content: ReactionDoc; contentText: string; hasContent: boolean } {
  const hasContent = data?.content !== undefined && data?.content !== null;
  const content = ensureReactionDoc(data?.content, data?.reactionSections);

  assertReactionDoc(content);

  // contentText 永远由服务端从文档重新计算，避免客户端缓存/伪造导致搜索索引不一致。
  const contentText = docToText(content);

  return { content, contentText, hasContent };
}

// 创建反应（需要登录）
router.post("/", async (req, res) => {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;

    const data = req.body;
    if (!data?.meta || typeof data.meta.name !== "string" || !data.meta.name.trim()) {
      return res.status(400).json({ error: "反应名称不能为空" });
    }
    if (!Array.isArray(data.smartsPatterns)) {
      return res.status(400).json({ error: "缺少 SMARTS 反应模式" });
    }

    let resolved: ReturnType<typeof resolveContent>;
    try {
      resolved = resolveContent(data);
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || "反应正文格式不正确" });
    }

    const tags = buildTags(data.meta.tags);
    const conditionRows = conditionEntriesToRows(resolveConditions(data));

    const reaction = await prisma.reaction.create({
      data: {
        name: data.meta.name.trim(),
        mechanismType: data.meta.mechanismType || "其他",
        form: data.meta.form || "其他",
        tags: { connectOrCreate: tagConnectOrCreate(tags) },
        status: "PENDING",
        authorId: userId,
        content: resolved.content as any,
        contentText: resolved.contentText,
        schemaVersion: 3,
        ...(conditionRows.length > 0
          ? { conditions: { create: conditionRows } }
          : {}),

        patterns: {
          create: data.smartsPatterns.map((pattern: any) => patternCreate(pattern)),
        },

        // 兼容旧客户端：没有文档时仍然写旧 sections
        ...(resolved.hasContent
          ? {}
          : {
              sections: {
                create: (Array.isArray(data.reactionSections) ? data.reactionSections : []).map(
                  (section: any) => legacySectionCreate(section),
                ),
              },
            }),
      },
      include: { tags: true },
    });

    res.json({
      success: true,
      data: { ...reaction, tags: reaction.tags.map((tag: any) => tag.name) },
    });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

// 查询当前用户的反应
router.get("/", async (req, res) => {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;

    const { status } = req.query;

    const reactions = await prisma.reaction.findMany({
      where: {
        authorId: userId,
        ...(status ? { status: status as ReviewStatus } : {}),
      },
      include: {
        author: { select: { name: true, email: true } },
        tags: true,
        patterns: { include: { molecules: true } },
        sections: {
          include: { reactions: true, descriptions: true },
        },
        conditions: { orderBy: { position: "asc" } },
      },
    });

    const formattedData = reactions.map((reaction) => ({
      ...reaction,
      tags: reaction.tags.map((tag: any) => tag.name),
      conditions: conditionRowsToEntries(reaction.conditions),
    }));

    res.json({ data: formattedData });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 更新已有反应（用于被拒绝后修改）
router.put("/:id", async (req, res) => {
  try {
    const userId = await requireUser(req, res);
    if (!userId) return;

    const { id } = req.params;
    const data = req.body;

    if (!data?.meta || typeof data.meta.name !== "string" || !data.meta.name.trim()) {
      return res.status(400).json({ error: "反应名称不能为空" });
    }
    if (!Array.isArray(data.smartsPatterns)) {
      return res.status(400).json({ error: "缺少 SMARTS 反应模式" });
    }

    const existing = await prisma.reaction.findUnique({
      where: { id },
      select: { authorId: true },
    });
    if (!existing) {
      return res.status(404).json({ error: "词条不存在" });
    }
    if (existing.authorId !== userId) {
      return res.status(403).json({ error: "无权限" });
    }

    let resolved: ReturnType<typeof resolveContent>;
    try {
      resolved = resolveContent(data);
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || "反应正文格式不正确" });
    }

    const tags = buildTags(data.meta.tags);
    const conditionRows = conditionEntriesToRows(resolveConditions(data));

    const reaction = await prisma.$transaction(async (tx) => {
      // 旧的 patterns / sections / 条件全部替换；content + conditions 是唯一来源。
      await tx.moleculeRole.deleteMany({
        where: { pattern: { reactionId: id } },
      });
      await tx.reactionPattern.deleteMany({ where: { reactionId: id } });
      await tx.reactionSection.deleteMany({ where: { reactionId: id } });
      await tx.reactionCondition.deleteMany({ where: { reactionId: id } });

      return tx.reaction.update({
        where: { id },
        data: {
          name: data.meta.name.trim(),
          mechanismType: data.meta.mechanismType || "其他",
          form: data.meta.form || "其他",
          tags: {
            set: [],
            connectOrCreate: tagConnectOrCreate(tags),
          },
          status: "PENDING",
          content: resolved.content as any,
          contentText: resolved.contentText,
          schemaVersion: 3,
          ...(conditionRows.length > 0
            ? { conditions: { create: conditionRows } }
            : {}),

          patterns: {
            create: data.smartsPatterns.map((pattern: any) => patternCreate(pattern)),
          },

          // 旧客户端没有文档时，继续写旧 sections；
          // 新客户端只写 content，下面的 sections 为空。
          ...(resolved.hasContent
            ? {}
            : {
                sections: {
                  create: (Array.isArray(data.reactionSections) ? data.reactionSections : []).map(
                    (section: any) => legacySectionCreate(section),
                  ),
                },
              }),
        },
        include: { tags: true },
      });
    });

    res.json({
      success: true,
      data: { ...reaction, tags: reaction.tags.map((tag: any) => tag.name) },
    });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
