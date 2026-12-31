import { LinePushDeliveryStatus } from "@prisma/client";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, getRequestId, handleApiError, ok } from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireVillageAdmin } from "@/lib/auth";
import { DEFAULT_MONTHLY_PUSH_QUOTA } from "@/lib/constants";
import { buildLineConfigAad, encryptSecret } from "@/lib/crypto";
import { getAppBaseUrl } from "@/lib/line/flex";
import {
  getCurrentTaipeiMonthKey,
  getCurrentTaipeiMonthStart,
} from "@/lib/line/push";
import { prisma } from "@/lib/prisma";

const lineConfigPutSchema = z.object({
  channelId: z.string().trim().max(64).optional(),
  oaBasicId: z.string().trim().max(64).nullable().optional(),
  oaDisplayName: z.string().trim().max(120).nullable().optional(),
  oaAddFriendUrl: z
    .string()
    .trim()
    .max(255)
    .refine(
      (val) => val === "" || val.startsWith("https://"),
      "加好友連結必須以 https:// 開頭"
    )
    .nullable()
    .optional(),
  channelSecret: z.string().trim().max(256).optional(),
  channelAccessToken: z.string().trim().max(512).optional(),
  isWebhookActive: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  pushNotificationsEnabled: z.boolean().optional(),
  groupPushEnabled: z.boolean().optional(),
  clearNotifyGroup: z.boolean().optional(),
  monthlyPushQuota: z.number().int().min(0).max(100000).optional(),
});

interface LineConfigRow {
  id: string;
  channelId: string;
  oaBasicId: string | null;
  oaDisplayName: string | null;
  oaAddFriendUrl: string | null;
  channelSecretEnc: string;
  channelAccessTokenEnc: string;
  tokenLast4: string | null;
  isWebhookActive: boolean;
  pushEnabled: boolean;
  notifyGroupId: string | null;
  notifyGroupName: string | null;
  groupPushEnabled: boolean;
  monthlyPushQuota: number;
  lastVerifiedAt: Date | null;
  updatedAt: Date;
}

function buildLineConfigSummary(
  villageId: string,
  config: LineConfigRow | null,
  sentThisMonth: number
) {
  const webhookUrl = `${getAppBaseUrl()}/api/line/webhook/${villageId}`;

  return {
    isConfigured: Boolean(config),
    webhookUrl,
    channelId: config?.channelId ?? "",
    oaBasicId: config?.oaBasicId ?? null,
    oaDisplayName: config?.oaDisplayName ?? null,
    oaAddFriendUrl: config?.oaAddFriendUrl ?? null,
    hasChannelSecret: Boolean(config?.channelSecretEnc),
    hasChannelAccessToken: Boolean(config?.channelAccessTokenEnc),
    tokenLast4: config?.tokenLast4 ?? null,
    isWebhookActive: config?.isWebhookActive ?? false,
    pushEnabled: config?.pushEnabled ?? false,
    pushNotificationsEnabled: config?.pushEnabled ?? false,
    hasNotifyGroup: Boolean(config?.notifyGroupId),
    notifyGroupIdLast4: config?.notifyGroupId
      ? config.notifyGroupId.slice(-4)
      : null,
    notifyGroupName: config?.notifyGroupName ?? null,
    groupPushEnabled: config?.groupPushEnabled ?? false,
    monthlyPushCount: sentThisMonth,
    monthlyPushQuota: config?.monthlyPushQuota ?? DEFAULT_MONTHLY_PUSH_QUOTA,
    lastVerifiedAt: config?.lastVerifiedAt?.toISOString() ?? null,
    updatedAt: config?.updatedAt.toISOString() ?? null,
  };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId } = await context.params;
    await requireVillageAdmin(villageId);

    const village = await prisma.village.findFirst({
      where: { id: villageId, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此里別", {
        status: 404,
        requestId,
      });
    }

    const monthStart = getCurrentTaipeiMonthStart();
    const [config, sentThisMonth] = await Promise.all([
      prisma.villageLineConfig.findUnique({
        where: { villageId },
        select: {
          id: true,
          channelId: true,
          oaBasicId: true,
          oaDisplayName: true,
          oaAddFriendUrl: true,
          channelSecretEnc: true,
          channelAccessTokenEnc: true,
          tokenLast4: true,
          isWebhookActive: true,
          pushEnabled: true,
          notifyGroupId: true,
          notifyGroupName: true,
          groupPushEnabled: true,
          monthlyPushQuota: true,
          lastVerifiedAt: true,
          updatedAt: true,
        },
      }),
      prisma.linePushLog.count({
        where: {
          villageId,
          status: LinePushDeliveryStatus.SENT,
          createdAt: { gte: monthStart },
        },
      }),
    ]);

    return ok(buildLineConfigSummary(villageId, config, sentThisMonth), {
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId } = await context.params;
    const admin = await requireVillageAdmin(villageId);

    const village = await prisma.village.findFirst({
      where: { id: villageId, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此里別", {
        status: 404,
        requestId,
      });
    }

    const rawBody = await request.json();
    const parsed = lineConfigPutSchema.parse(rawBody);

    const existing = await prisma.villageLineConfig.findUnique({
      where: { villageId },
      select: {
        id: true,
        channelId: true,
        oaBasicId: true,
        oaDisplayName: true,
        oaAddFriendUrl: true,
        channelSecretEnc: true,
        channelAccessTokenEnc: true,
        tokenLast4: true,
        encryptionKeyVersion: true,
        isWebhookActive: true,
        pushEnabled: true,
        notifyGroupId: true,
        notifyGroupName: true,
        groupPushEnabled: true,
        monthlyPushQuota: true,
      },
    });

    const nextChannelId = parsed.channelId || existing?.channelId || "";
    const newSecretPlain = parsed.channelSecret || "";
    const newTokenPlain = parsed.channelAccessToken || "";

    if (!existing) {
      if (!nextChannelId || !newSecretPlain || !newTokenPlain) {
        return fail(
          "VALIDATION_ERROR",
          "首次設定 LINE 官方帳號時，Channel ID、Channel Secret 與 Channel Access Token 皆為必填",
          { status: 400, requestId }
        );
      }
    }

    const aad = buildLineConfigAad(villageId);
    let channelSecretEnc = existing?.channelSecretEnc ?? "";
    let channelAccessTokenEnc = existing?.channelAccessTokenEnc ?? "";
    let tokenLast4 = existing?.tokenLast4 ?? null;
    let encryptionKeyVersion = existing?.encryptionKeyVersion ?? 1;

    if (newSecretPlain) {
      const encryptedSecret = encryptSecret(newSecretPlain, aad);
      channelSecretEnc = encryptedSecret.ciphertext;
      encryptionKeyVersion = encryptedSecret.keyVersion;
    }

    if (newTokenPlain) {
      const encryptedToken = encryptSecret(newTokenPlain, aad);
      channelAccessTokenEnc = encryptedToken.ciphertext;
      encryptionKeyVersion = encryptedToken.keyVersion;
      tokenLast4 = newTokenPlain.slice(-4);
    }

    const nextIsWebhookActive =
      parsed.isWebhookActive ??
      parsed.isEnabled ??
      existing?.isWebhookActive ??
      true;

    const nextPushEnabled =
      parsed.pushEnabled ??
      parsed.pushNotificationsEnabled ??
      existing?.pushEnabled ??
      false;

    const shouldClearNotifyGroup = parsed.clearNotifyGroup === true;
    const nextGroupPushEnabled = shouldClearNotifyGroup
      ? false
      : (parsed.groupPushEnabled ?? existing?.groupPushEnabled ?? false);

    const nextMonthlyPushQuota =
      parsed.monthlyPushQuota ??
      existing?.monthlyPushQuota ??
      DEFAULT_MONTHLY_PUSH_QUOTA;

    const normalizeNullable = (
      incoming: string | null | undefined,
      fallback: string | null
    ): string | null => {
      if (incoming === undefined) return fallback;
      if (incoming === null || incoming === "") return null;
      return incoming;
    };

    const nextOaBasicId = normalizeNullable(
      parsed.oaBasicId,
      existing?.oaBasicId ?? null
    );
    const nextOaDisplayName = normalizeNullable(
      parsed.oaDisplayName,
      existing?.oaDisplayName ?? null
    );
    const nextOaAddFriendUrl = normalizeNullable(
      parsed.oaAddFriendUrl,
      existing?.oaAddFriendUrl ?? null
    );

    const saved = await prisma.villageLineConfig.upsert({
      where: { villageId },
      create: {
        villageId,
        channelId: nextChannelId,
        oaBasicId: nextOaBasicId,
        oaDisplayName: nextOaDisplayName,
        oaAddFriendUrl: nextOaAddFriendUrl,
        channelSecretEnc,
        channelAccessTokenEnc,
        tokenLast4,
        encryptionKeyVersion,
        isWebhookActive: nextIsWebhookActive,
        pushEnabled: nextPushEnabled,
        groupPushEnabled: nextGroupPushEnabled,
        monthlyPushQuota: nextMonthlyPushQuota,
        quotaResetMonth: getCurrentTaipeiMonthKey(),
        updatedById: admin.id,
      },
      update: {
        channelId: nextChannelId,
        oaBasicId: nextOaBasicId,
        oaDisplayName: nextOaDisplayName,
        oaAddFriendUrl: nextOaAddFriendUrl,
        channelSecretEnc,
        channelAccessTokenEnc,
        tokenLast4,
        encryptionKeyVersion,
        isWebhookActive: nextIsWebhookActive,
        pushEnabled: nextPushEnabled,
        groupPushEnabled: nextGroupPushEnabled,
        ...(shouldClearNotifyGroup
          ? {
              notifyGroupId: null,
              notifyGroupName: null,
              groupBindTokenHash: null,
              groupBindTokenExpiresAt: null,
            }
          : {}),
        monthlyPushQuota: nextMonthlyPushQuota,
        updatedById: admin.id,
      },
      select: {
        id: true,
        channelId: true,
        oaBasicId: true,
        oaDisplayName: true,
        oaAddFriendUrl: true,
        channelSecretEnc: true,
        channelAccessTokenEnc: true,
        tokenLast4: true,
        isWebhookActive: true,
        pushEnabled: true,
        notifyGroupId: true,
        notifyGroupName: true,
        groupPushEnabled: true,
        monthlyPushQuota: true,
        lastVerifiedAt: true,
        updatedAt: true,
      },
    });

    await writeAuditLog({
      villageId,
      actorId: admin.id,
      action: "LINE_CONFIG_UPDATED",
      targetType: "VillageLineConfig",
      targetId: saved.id,
      metadata: {
        rotatedChannelSecret: Boolean(newSecretPlain),
        rotatedChannelAccessToken: Boolean(newTokenPlain),
        isWebhookActive: saved.isWebhookActive,
        pushEnabled: saved.pushEnabled,
        groupPushEnabled: saved.groupPushEnabled,
        clearedNotifyGroup: shouldClearNotifyGroup,
        monthlyPushQuota: saved.monthlyPushQuota,
      },
      ipAddress: extractClientIp(request),
      requestId,
    });

    const monthStart = getCurrentTaipeiMonthStart();
    const sentThisMonth = await prisma.linePushLog.count({
      where: {
        villageId,
        status: LinePushDeliveryStatus.SENT,
        createdAt: { gte: monthStart },
      },
    });

    return ok(buildLineConfigSummary(villageId, saved, sentThisMonth), {
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
