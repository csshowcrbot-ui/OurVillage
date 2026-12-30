import type { Prisma } from "@prisma/client";

/**
 * 取得台灣時區（UTC+8）的 YYYYMMDD 字串，確保案號日期與在地日期一致。
 */
export function formatTaiwanDateYYYYMMDD(date: Date = new Date()): string {
  const taiwanMs = date.getTime() + 8 * 60 * 60 * 1000;
  const tw = new Date(taiwanMs);
  const yyyy = tw.getUTCFullYear();
  const mm = String(tw.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(tw.getUTCDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

/**
 * 於 Prisma 交易內安全產生全站唯一案號：`{casePrefix}-{YYYYMMDD}-{NNN}`。
 * 透過 PostgreSQL Transaction Advisory Lock 避免同里同日併發撞號。
 */
export async function generateCaseNumber(
  tx: Prisma.TransactionClient,
  villageId: string,
  casePrefix: string,
  now: Date = new Date()
): Promise<string> {
  const normalizedPrefix = casePrefix.trim().toUpperCase();
  const datePart = formatTaiwanDateYYYYMMDD(now);
  const prefixWithDate = `${normalizedPrefix}-${datePart}-`;
  const lockKey = `case_number:${villageId}:${datePart}`;

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

  const latestIssue = await tx.issue.findFirst({
    where: {
      villageId,
      caseNumber: { startsWith: prefixWithDate },
    },
    orderBy: { caseNumber: "desc" },
    select: { caseNumber: true },
  });

  let nextSequence = 1;
  if (latestIssue?.caseNumber) {
    const suffix = latestIssue.caseNumber.slice(prefixWithDate.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isInteger(parsed) && parsed >= 1) {
      nextSequence = parsed + 1;
    }
  }

  return `${prefixWithDate}${String(nextSequence).padStart(3, "0")}`;
}
