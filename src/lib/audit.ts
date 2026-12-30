import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

const SENSITIVE_KEY_PATTERN =
  /(secret|password|token|authorization|cookie|key|phone|realname)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) {
    return value ?? null;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = "[REDACTED]";
      } else {
        result[key] = sanitizeValue(val, depth + 1);
      }
    }
    return result;
  }
  return value;
}

export interface WriteAuditLogInput {
  villageId?: string | null;
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  requestId?: string | null;
}

export function extractClientIp(request?: Request): string | null {
  if (!request) return null;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim().slice(0, 64) || null;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp ? realIp.slice(0, 64) : null;
}

/**
 * 寫入系統稽核軌跡（AuditLog），自動遮罩敏感欄位以避免密鑰或個資誤入日誌。
 */
export async function writeAuditLog(
  input: WriteAuditLogInput,
  tx?: Prisma.TransactionClient
): Promise<void> {
  const client = tx ?? prisma;
  const safeMetadata = input.metadata
    ? (sanitizeValue(input.metadata) as Prisma.InputJsonValue)
    : undefined;

  await client.auditLog.create({
    data: {
      villageId: input.villageId ?? null,
      actorId: input.actorId ?? null,
      action: input.action.slice(0, 80),
      targetType: input.targetType.slice(0, 40),
      targetId: input.targetId.slice(0, 64),
      metadata: safeMetadata,
      ipAddress: input.ipAddress?.slice(0, 64) ?? null,
      requestId: input.requestId?.slice(0, 64) ?? null,
    },
  });
}
