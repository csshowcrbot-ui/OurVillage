import crypto from "node:crypto";
import { ApiError } from "@/lib/api-response";
import { LINE_BIND_TOKEN_TTL_MINUTES } from "@/lib/constants";
import { sha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { getLineGroupSummary } from "./client";

// 32 個大寫英數字元，排除易混淆的 0/O/1/I，可用 bitmask (byte & 31) 均勻取樣無偏差
const BIND_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const BIND_CODE_LENGTH = 8;

export const BIND_CODE_REGEX = /^BIND-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/;
export const GROUP_BIND_CODE_REGEX =
  /^GRP-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/;

function generateRandomCodeSuffix(): string {
  const bytes = crypto.randomBytes(BIND_CODE_LENGTH);
  let suffix = "";
  for (let i = 0; i < BIND_CODE_LENGTH; i++) {
    suffix += BIND_CODE_ALPHABET[bytes[i] & 31];
  }
  return suffix;
}

export function generateBindCode(): string {
  return `BIND-${generateRandomCodeSuffix()}`;
}

export function generateGroupBindCode(): string {
  return `GRP-${generateRandomCodeSuffix()}`;
}

export function buildLineBindDeepLink(
  oaBasicId: string | null | undefined,
  bindCode: string
): string | null {
  if (!oaBasicId) return null;
  const trimmed = oaBasicId.trim();
  if (!trimmed) return null;
  const cleanId = trimmed.startsWith("@") ? trimmed.slice(1) : trimmed;
  if (!cleanId) return null;
  return `https://line.me/R/oaMessage/@${encodeURIComponent(cleanId)}/?${encodeURIComponent(bindCode)}`;
}

export interface CreateBindTokenResult {
  code: string;
  expiresAt: Date;
  deepLink: string | null;
  oaBasicId: string | null;
  oaAddFriendUrl: string | null;
}

/**
 * 產生 10 分鐘一次性綁定碼（BIND-XXXXXXXX），DB 僅存 SHA-256 tokenHash，並作廢同里同人尚未使用的舊碼。
 */
export async function createLineBindToken(params: {
  villageId: string;
  userId: string;
}): Promise<CreateBindTokenResult> {
  const lineConfig = await prisma.villageLineConfig.findUnique({
    where: { villageId: params.villageId },
    select: {
      isWebhookActive: true,
      oaBasicId: true,
      oaAddFriendUrl: true,
    },
  });

  if (!lineConfig || !lineConfig.isWebhookActive) {
    throw new ApiError(
      "LINE_OA_NOT_CONFIGURED",
      "此里尚未啟用 LINE 官方帳號整合服務",
      400
    );
  }

  const code = generateBindCode();
  const tokenHash = sha256Hex(code);
  const expiresAt = new Date(
    Date.now() + LINE_BIND_TOKEN_TTL_MINUTES * 60 * 1000
  );

  await prisma.$transaction(async (tx) => {
    // 重新產生綁定碼時，作廢同一使用者於同一里尚未使用的舊碼
    await tx.lineBindToken.deleteMany({
      where: {
        villageId: params.villageId,
        userId: params.userId,
        usedAt: null,
      },
    });

    await tx.lineBindToken.create({
      data: {
        villageId: params.villageId,
        userId: params.userId,
        tokenHash,
        expiresAt,
      },
    });
  });

  return {
    code,
    expiresAt,
    deepLink: buildLineBindDeepLink(lineConfig.oaBasicId, code),
    oaBasicId: lineConfig.oaBasicId,
    oaAddFriendUrl: lineConfig.oaAddFriendUrl,
  };
}

export type RedeemBindTokenResult =
  | {
      ok: true;
      userId: string;
      displayName: string;
    }
  | {
      ok: false;
      reason:
        | "INVALID_FORMAT"
        | "NOT_FOUND"
        | "VILLAGE_MISMATCH"
        | "ALREADY_USED"
        | "EXPIRED";
    };

/**
 * 驗證並一次性核銷綁定碼（Transaction 原子核銷，防重放與並發重複兌換）。
 */
export async function redeemLineBindToken(params: {
  villageId: string;
  oaLineUserId: string;
  rawCode: string;
}): Promise<RedeemBindTokenResult> {
  const normalized = params.rawCode.trim().toUpperCase();
  if (!BIND_CODE_REGEX.test(normalized)) {
    return { ok: false, reason: "INVALID_FORMAT" };
  }

  const tokenHash = sha256Hex(normalized);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const token = await tx.lineBindToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        villageId: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
        user: {
          select: {
            displayName: true,
            isActive: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!token || !token.user.isActive || token.user.deletedAt) {
      return { ok: false, reason: "NOT_FOUND" };
    }

    if (token.villageId !== params.villageId) {
      return { ok: false, reason: "VILLAGE_MISMATCH" };
    }

    if (token.usedAt !== null) {
      return { ok: false, reason: "ALREADY_USED" };
    }

    if (token.expiresAt <= now) {
      return { ok: false, reason: "EXPIRED" };
    }

    // 原子更新 usedAt，防止並發重放
    const consumed = await tx.lineBindToken.updateMany({
      where: {
        id: token.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (consumed.count !== 1) {
      return { ok: false, reason: "ALREADY_USED" };
    }

    // 若同一 LINE OA userId 曾綁定於本里其他網站帳號，先移除舊綁定以滿足 @@unique([villageId, oaLineUserId])
    await tx.villageLineBinding.deleteMany({
      where: {
        villageId: params.villageId,
        oaLineUserId: params.oaLineUserId,
        NOT: { userId: token.userId },
      },
    });

    await tx.villageLineBinding.upsert({
      where: {
        villageId_userId: {
          villageId: params.villageId,
          userId: token.userId,
        },
      },
      update: {
        oaLineUserId: params.oaLineUserId,
        isSubscribed: true,
        boundAt: now,
      },
      create: {
        villageId: params.villageId,
        userId: token.userId,
        oaLineUserId: params.oaLineUserId,
        isSubscribed: true,
        boundAt: now,
      },
    });

    return {
      ok: true,
      userId: token.userId,
      displayName: token.user.displayName,
    };
  });
}

export interface CreateGroupBindTokenResult {
  configId: string;
  bindCode: string;
  commandText: string;
  expiresAt: Date;
}

/**
 * 產生 10 分鐘一次性 LINE 群組綁定碼（GRP-XXXXXXXX），僅存 SHA-256 雜湊於 VillageLineConfig。
 */
export async function createVillageGroupBindToken(
  villageId: string
): Promise<CreateGroupBindTokenResult> {
  const lineConfig = await prisma.villageLineConfig.findUnique({
    where: { villageId },
    select: {
      id: true,
      isWebhookActive: true,
    },
  });

  if (!lineConfig || !lineConfig.isWebhookActive) {
    throw new ApiError(
      "LINE_OA_NOT_CONFIGURED",
      "此里尚未啟用 LINE 官方帳號整合服務，請先完成並啟用 Webhook 設定",
      400
    );
  }

  const bindCode = generateGroupBindCode();
  const tokenHash = sha256Hex(bindCode);
  const expiresAt = new Date(
    Date.now() + LINE_BIND_TOKEN_TTL_MINUTES * 60 * 1000
  );

  await prisma.villageLineConfig.update({
    where: { villageId },
    data: {
      groupBindTokenHash: tokenHash,
      groupBindTokenExpiresAt: expiresAt,
    },
  });

  return {
    configId: lineConfig.id,
    bindCode,
    commandText: `綁定群組 ${bindCode}`,
    expiresAt,
  };
}

export type RedeemGroupBindTokenResult =
  | {
      ok: true;
      groupId: string;
      groupName: string | null;
    }
  | {
      ok: false;
      reason: "INVALID_FORMAT" | "NOT_FOUND" | "EXPIRED" | "ALREADY_USED";
    };

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * 驗證並一次性核銷群組綁定碼（防重放）：
 * 成功後寫入 notifyGroupId / notifyGroupName、開啟 groupPushEnabled，並立即清空雜湊與過期時間。
 */
export async function redeemVillageGroupBindToken(params: {
  villageId: string;
  rawCode: string;
  groupId: string;
  accessToken: string;
}): Promise<RedeemGroupBindTokenResult> {
  const normalized = params.rawCode.trim().toUpperCase();
  if (!GROUP_BIND_CODE_REGEX.test(normalized)) {
    return { ok: false, reason: "INVALID_FORMAT" };
  }

  const tokenHash = sha256Hex(normalized);
  const now = new Date();

  const config = await prisma.villageLineConfig.findUnique({
    where: { villageId: params.villageId },
    select: {
      id: true,
      groupBindTokenHash: true,
      groupBindTokenExpiresAt: true,
    },
  });

  if (!config || !config.groupBindTokenHash) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  if (!timingSafeHexEqual(config.groupBindTokenHash, tokenHash)) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  if (
    !config.groupBindTokenExpiresAt ||
    config.groupBindTokenExpiresAt <= now
  ) {
    return { ok: false, reason: "EXPIRED" };
  }

  // 查詢群組名稱（失敗時溫和降級為 null）
  const summary = await getLineGroupSummary(params.accessToken, params.groupId);
  const resolvedGroupName =
    summary?.groupName && summary.groupName.trim().length > 0
      ? summary.groupName.trim().slice(0, 120)
      : null;

  // 原子條件更新並立即清空 tokenHash，防止並發重放
  const updated = await prisma.villageLineConfig.updateMany({
    where: {
      villageId: params.villageId,
      groupBindTokenHash: tokenHash,
      groupBindTokenExpiresAt: { gt: now },
    },
    data: {
      notifyGroupId: params.groupId,
      notifyGroupName: resolvedGroupName,
      groupPushEnabled: true,
      groupBindTokenHash: null,
      groupBindTokenExpiresAt: null,
    },
  });

  if (updated.count !== 1) {
    return { ok: false, reason: "ALREADY_USED" };
  }

  return {
    ok: true,
    groupId: params.groupId,
    groupName: resolvedGroupName,
  };
}
