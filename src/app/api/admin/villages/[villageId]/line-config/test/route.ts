import type { NextRequest } from "next/server";
import { fail, getRequestId, handleApiError, ok } from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireVillageAdmin } from "@/lib/auth";
import { buildLineConfigAad, decryptSecret } from "@/lib/crypto";
import { getLineBotInfo } from "@/lib/line/client";
import { prisma } from "@/lib/prisma";

export async function POST(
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

    const config = await prisma.villageLineConfig.findUnique({
      where: { villageId },
      select: {
        id: true,
        oaBasicId: true,
        channelAccessTokenEnc: true,
      },
    });

    if (!config || !config.channelAccessTokenEnc) {
      return fail(
        "LINE_CONFIG_MISSING",
        "尚未設定 LINE Channel Access Token，請先儲存設定後再測試連線",
        { status: 400, requestId }
      );
    }

    const accessToken = decryptSecret(
      config.channelAccessTokenEnc,
      buildLineConfigAad(villageId)
    );

    const botInfoResult = await getLineBotInfo(accessToken);

    if (!botInfoResult.ok || !botInfoResult.data) {
      return fail(
        "LINE_CONNECTION_FAILED",
        "無法連線至 LINE Messaging API，請確認 Channel Access Token 是否正確或已過期",
        {
          status: 400,
          details: {
            ok: false,
            reason: botInfoResult.ok ? "EMPTY_RESPONSE" : botInfoResult.errorCode,
          },
          requestId,
        }
      );
    }

    const now = new Date();
    const resolvedBasicId =
      botInfoResult.data.basicId ?? config.oaBasicId ?? null;

    await prisma.villageLineConfig.update({
      where: { id: config.id },
      data: {
        lastVerifiedAt: now,
        oaDisplayName: botInfoResult.data.displayName,
        ...(config.oaBasicId ? {} : { oaBasicId: resolvedBasicId }),
      },
    });

    await writeAuditLog({
      villageId,
      actorId: admin.id,
      action: "LINE_CONFIG_VERIFIED",
      targetType: "VillageLineConfig",
      targetId: config.id,
      metadata: {
        oaDisplayName: botInfoResult.data.displayName,
        oaBasicId: resolvedBasicId,
      },
      ipAddress: extractClientIp(request),
      requestId,
    });

    return ok(
      {
        ok: true,
        oaDisplayName: botInfoResult.data.displayName,
        oaBasicId: resolvedBasicId,
        lastVerifiedAt: now.toISOString(),
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
