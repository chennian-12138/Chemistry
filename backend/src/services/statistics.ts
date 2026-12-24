import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../lib/prisma";

export const FEATURE_TYPES = ["AI_CHAT", "RETRO_SYNTHESIS", "REACTDIC", "PAPER"] as const;

// Construct the first of each month directly. Subtracting months from the
// 31st can roll over, and ISO strings change the date east of UTC.
export function monthWindow(now = new Date()) {
  const first = now.getMonth() - 5;
  const year = now.getFullYear();
  return {
    start: new Date(year, first, 1),
    end: new Date(year, first + 6, 1),
    months: Array.from({ length: 6 }, (_, i) => {
      const date = new Date(year, first + i, 1);
      const n = date.getMonth() + 1;
      return { month: `${date.getFullYear()}-${String(n).padStart(2, "0")}`, name: `${n}月` };
    }),
  };
}

// The Prisma DateTime columns are UTC timestamps without a timezone. Convert
// only in GROUP BY, leaving range predicates on the original columns.
function monthBucket() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return Prisma.sql`to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${zone}, 'YYYY-MM')`;
}

export async function dashboardTrend(now = new Date()) {
  const { start, end, months } = monthWindow(now);
  const window = Prisma.sql`"createdAt" >= ${start} AND "createdAt" < ${end}`;
  const bucket = monthBucket();
  const counts = await prisma.$queryRaw<{ month: string; metric: string; count: number }[]>`
    SELECT ${bucket} AS month, 'users' AS metric, count(*)::int AS count
      FROM "user" WHERE ${window} GROUP BY 1
    UNION ALL
    SELECT ${bucket}, 'reactions', count(*)::int
      FROM reaction WHERE ${window} AND status = 'APPROVED' GROUP BY 1
    UNION ALL
    SELECT ${bucket}, 'clicks', count(*)::int
      FROM browsing_history WHERE ${window} GROUP BY 1
  `;
  const values = new Map(counts.map((row) => [row.month + row.metric, row.count]));
  return months.map(({ month, name }) => ({
    month, name,
    users: values.get(month + "users") ?? 0,
    reactions: values.get(month + "reactions") ?? 0,
    clicks: values.get(month + "clicks") ?? 0,
  }));
}

export async function featureTrend(userId?: string, now = new Date()) {
  const { start, end, months } = monthWindow(now);
  const scope = userId === undefined ? Prisma.empty : Prisma.sql`AND "userId" = ${userId}`;
  const counts = await prisma.$queryRaw<{ month: string; type: string; count: number }[]>`
    SELECT ${monthBucket()} AS month, type, count(*)::int AS count
    FROM browsing_history
    WHERE "createdAt" >= ${start} AND "createdAt" < ${end} ${scope}
    GROUP BY 1, type
  `;
  const values = new Map(counts.map((row) => [row.month + row.type, row.count]));
  return months.map(({ name, month }) => {
    const row: Record<string, string | number> = { name };
    for (const type of FEATURE_TYPES) row[type] = values.get(month + type) ?? 0;
    return row;
  });
}

export async function reactionStatusCounts() {
  const counts = await prisma.reaction.groupBy({ by: ["status"], _count: true });
  const byStatus = new Map(counts.map((row) => [row.status, row._count]));
  const pending = byStatus.get("PENDING") ?? 0;
  const approved = byStatus.get("APPROVED") ?? 0;
  const rejected = byStatus.get("REJECTED") ?? 0;
  return { pending, approved, rejected, total: pending + approved + rejected };
}
