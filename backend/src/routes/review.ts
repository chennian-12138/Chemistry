import { Router, type Request, type Response } from "express";
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma";
import { auth } from "../../lib/auth";
import { requireAdmin } from "../../lib/guard";
import { ensureReactionDoc } from "../../lib/reaction-doc";
import { conditionRowsToEntries } from "../../lib/reaction-conditions";

import { reactionStatusCounts } from "../services/statistics";

const router = Router();

/**
 * 将数据库中保存的 reaction pattern 恢复成 DataUp 的可编辑表单结构。
 *
 * 说明：上传提交前系统已经强制完成 SMARTS 校验和反应预测校验，因此凡是能够进入
 * PENDING/REJECTED 状态的数据，都意味着提交当时的校验已通过。数据库为了精简没有
 * 保存这些临时校验位，这里在“打回修改”场景下统一恢复为已校验，避免用户仅仅因为
 * 被打回就需要把同一份已通过的数据再校验一遍。若用户在表单中实际修改了 SMARTS，
 * 前端 SMARTSModuleData 的 onChange 会自动把对应 validated / reactionPredictValidated
 * 置为 false，仍会要求重新校验。
 */
function entryConditions(entry: any) {
  return conditionRowsToEntries(entry?.conditions);
}

function toEditableSmartsPattern(pattern: any) {
  const molecule = (m: any) => ({
    smarts: m.smarts,
    name: m.name,
    role: m.role,
    validated: true,
  });

  return {
    name: pattern.name,
    patternReactants: pattern.molecules
      .filter((m: any) => m.role === "反应物")
      .map(molecule),
    patternRegents: pattern.molecules
      .filter((m: any) => m.role === "反应试剂")
      .map(molecule),
    patternProducts: pattern.molecules
      .filter((m: any) => m.role === "产物")
      .map(molecule),
    reactionPredictValidated: true,
  };
}

// 获取拒绝词条
router.get("/rejected", async (req, res) => {
  try {
    const session = await auth.api.getSession({
      headers: new Headers(req.headers as any),
    });
    const userId = session?.user?.id;

    if (!userId) {
      return res.status(401).json({ error: "请先登录" });
    }

    // 查询用户角色
    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    // SUPERADMIN 可以看到所有被拒词条，普通用户只能看自己的
    const whereClause =
      currentUser?.role === "SUPERADMIN"
        ? { status: "REJECTED" as const }
        : { status: "REJECTED" as const, authorId: userId };

    const entries = await prisma.reaction.findMany({
      where: whereClause,
      include: {
        author: {
          select: {
            name: true,
            email: true,
          },
        },
        reviews: {
          where: {
            status: "REJECTED",
          },
          orderBy: {
            createdAt: "desc",
          },
          take: 1,
        },
        patterns: {
          include: {
            molecules: true, // 分子角色（反应物/试剂/产物）
          },
        },
        tags: true,
        sections: {
          include: {
            reactions: true, // 反应式（Kekule JSON）
            descriptions: true, // 描述文本
          },
        },
        conditions: { orderBy: { position: "asc" } },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    // 格式化成前端需要的结构
    const formatted = entries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      reviewed: entry.status !== "PENDING", // 是否已审核
      uploadedBy: entry.author?.name || entry.author?.email || "未知",
      rejectReason: entry.reviews?.[0]?.comment || "未知原因",
      // 完整数据，格式化成 DataupSchema
      fullData: {
        meta: {
          name: entry.name,
          mechanismType: entry.mechanismType,
          form: entry.form,
          tags: entry.tags.map((t: any) => t.name).join(", "),
          conditions: entryConditions(entry),
        },
        // v3 正文（整篇文档）；v2 / 旧数据在这里组装，前端只认 content。
        content: ensureReactionDoc(entry.content, entry.sections),
        schemaVersion: 3,
        // 把 patterns 转换成 smartsPatterns 格式（并恢复已校验状态）
        smartsPatterns: entry.patterns.map(toEditableSmartsPattern),
        // 描述小节
        reactionSections: entry.sections.map((section: any) => ({
          sectionType: section.sectionType,
          temperature: section.temperature || "-",
          pressure: section.pressure || "-",
          duration: section.duration || "-",
          concentration: section.concentration || "-",
          solvent: section.solvent || "-",
          microwave: section.microwave || "-",
          acidityBasicity: section.acidityBasicity || "-",
          hydro: section.hydro || "-",
          reactions: section.reactions.map((r: any) => ({ value: r.value })),
          descriptions: section.descriptions.map((d: any) => ({
            description: d.description,
            refPageNo: d.refPageNo || "",
          })),
        })),
      },
    }));

    res.json(formatted);
  } catch (error) {
    console.error("获取待审核词条失败:", error);
    res.status(500).json({ error: "获取失败" });
  }
});

// 审核列表
router.get("/list", async (req, res) => {
  try {
    const userId = await requireAdmin(req, res);
    if (!userId) return;

    const entries = await prisma.reaction.findMany({
      select: {
        id: true, name: true, status: true, createdAt: true, updatedAt: true,
        mechanismType: true, form: true,
        author: { select: { name: true, email: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });

    // 简化返回，只给列表需要的数据
    const list = entries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      uploadedBy: entry.author?.name || entry.author?.email || "未知",
      status: entry.status,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      mechanismType: entry.mechanismType,
      form: entry.form,
    }));

    res.json(list);
  } catch (error) {
    console.error("获取审核列表失败:", error);
    res.status(500).json({ error: "获取失败" });
  }
});

// 审核统计（管理员看板：状态分布 / 近期审核量 / 平均处理时长）
router.get("/stats", async (req, res) => {
  try {
    const userId = await requireAdmin(req, res);
    if (!userId) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(today);
      day.setDate(day.getDate() + i - 6);
      return day;
    });
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const [status, daily, reviews] = await Promise.all([
      reactionStatusCounts(),
      // Prisma stores UTC timestamps. Group in the same zone as the date labels.
      prisma.$queryRaw<{ day: string; count: number }[]>`
        SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${zone}, 'FMMM/FMDD') AS day,
               count(*)::int AS count
        FROM "review"
        WHERE "createdAt" >= ${days[0]} AND "createdAt" < ${tomorrow}
        GROUP BY 1
      `,
      prisma.review.findMany({
        select: {
          id: true, status: true, comment: true, createdAt: true,
          reaction: { select: { name: true } },
          reviewer: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);
    const byDay = new Map(daily.map((row) => [row.day, row.count]));
    const since7d = days.map((day) => {
      const name = `${day.getMonth() + 1}/${day.getDate()}`;
      return { name, count: byDay.get(name) ?? 0 };
    });

    res.json({
      success: true,
      data: {
        status,
        recentReviews: reviews.map((r) => ({
          id: r.id,
          status: r.status,
          comment: r.comment,
          createdAt: r.createdAt,
          reactionName: r.reaction?.name ?? "未知",
          reviewerName: r.reviewer?.name ?? r.reviewer?.email ?? "未知",
        })),
        last7d: since7d,
      },
    });
  } catch (error) {
    console.error("获取审核统计失败:", error);
    res.status(500).json({ error: "获取失败" });
  }
});

// Optionally match the version the reviewer saw in the same write that changes it.
function reviewTarget(req: Request, res: Response) {
  const { version } = req.query;
  const id = req.params.id as string;
  if (version === undefined) return { id };
  if (typeof version !== "string" || !Number.isFinite(Date.parse(version))) {
    res.status(400).json({ success: false, error: "无效的词条版本。" });
    return null;
  }
  return { id, updatedAt: new Date(version) };
}

function reviewFailure(res: Response, error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return res.status(409).json({ success: false, error: "该词条已被修改或删除，请刷新后重新核对。" });
  }
  console.error("审核操作失败", error);
  return res.status(500).json({ success: false, error: "操作失败，请重试。" });
}

// 删除词条
router.delete("/:id", async (req, res) => {
  try {
    const userId = await requireAdmin(req, res);
    if (!userId) return;

    const where = reviewTarget(req, res);
    if (!where) return;
    await prisma.reaction.delete({ where: { ...where, status: "PENDING" }, select: { id: true } });
    res.json({ message: "词条删除成功" });
  } catch (error) {
    return reviewFailure(res, error);
  }
});

// 获取单个词条详情（审核页用）
router.get("/:id", async (req, res) => {
  try {
    const userId = await requireAdmin(req, res);
    if (!userId) return;

    const entry = await prisma.reaction.findUnique({
      where: { id: req.params.id },
      include: {
        author: { select: { name: true, email: true } },
        tags: true,
        patterns: { include: { molecules: true } },
        sections: {
          include: {
            reactions: true,
            descriptions: true,
          },
        },
        conditions: { orderBy: { position: "asc" } },
      },
    });

    if (!entry) {
      return res.status(404).json({ error: "词条不存在" });
    }

    // 格式化成前端需要的结构
    const formatted = {
      id: entry.id,
      name: entry.name,
      status: entry.status,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      uploadedBy: entry.author?.name || entry.author?.email || "未知",
      fullData: {
        meta: {
          name: entry.name,
          mechanismType: entry.mechanismType,
          form: entry.form,
          tags: entry.tags.map((t: any) => t.name).join(", "),
          conditions: entryConditions(entry),
        },
        content: ensureReactionDoc(entry.content, entry.sections),
        schemaVersion: 3,
        smartsPatterns: entry.patterns.map(toEditableSmartsPattern),
        reactionSections: entry.sections.map((section: any) => ({
          sectionType: section.sectionType,
          temperature: section.temperature || "-",
          pressure: section.pressure || "-",
          duration: section.duration || "-",
          concentration: section.concentration || "-",
          solvent: section.solvent || "-",
          microwave: section.microwave || "-",
          acidityBasicity: section.acidityBasicity || "-",
          hydro: section.hydro || "-",
          reactions: section.reactions.map((r: any) => ({ value: r.value })),
          descriptions: section.descriptions.map((d: any) => ({
            description: d.description,
            refPageNo: d.refPageNo || "",
          })),
        })),
      },
    };

    res.json(formatted);
  } catch (error) {
    console.error("获取词条详情失败:", error);
    res.status(500).json({ error: "获取失败" });
  }
});

async function decide(req: Request, res: Response, status: "APPROVED" | "REJECTED") {
  try {
    const reviewerId = await requireAdmin(req, res);
    if (!reviewerId) return;
    const where = reviewTarget(req, res);
    if (!where) return;
    const reason = req.body?.reason;
    const comment = status === "REJECTED" && typeof reason === "string" ? reason.trim() : null;
    if (status === "REJECTED" && !comment) {
      return res.status(400).json({ success: false, error: "请填写拒绝原因。" });
    }
    const [updated] = await prisma.$transaction([
      prisma.reaction.update({ where, data: { status }, select: { updatedAt: true } }),
      prisma.review.create({
        data: { reactionId: where.id, reviewerId, status, comment },
        select: { id: true },
      }),
    ]);
    res.json({ success: true, updatedAt: updated.updatedAt });
  } catch (error) {
    return reviewFailure(res, error);
  }
}

router.post("/:id/approve", (req, res) => decide(req, res, "APPROVED"));
router.post("/:id/reject", (req, res) => decide(req, res, "REJECTED"));

export default router;
