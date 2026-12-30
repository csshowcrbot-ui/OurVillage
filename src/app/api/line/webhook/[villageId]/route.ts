import { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { fail, getRequestId, handleApiError, ok } from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import {
  buildLineConfigAad,
  decryptSecret,
  verifyLineWebhookSignature,
} from "@/lib/crypto";
import {
  type LineWebhookRequestBody,
  processLineWebhookEvent,
} from "@/lib/line/webhook";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId } = await context.params;
    const rawBody = await request.text();
    const signature = request.headers.get("x-line-signature");

    const config = await prisma.villageLineConfig.findUnique({
      where: { villageId },
      select: {
        id: true,
        isWebhookActive: true,
        channelSecretEnc: true,
        channelAccessTokenEnc: true,
        village: {
          select: {
            id: true,
            slug: true,
            name: true,
            isActive: true,
            deletedAt: true,
          },
        },
      },
    });

    if (
      !config ||
      !config.isWebhookActive ||
      !config.village.isActive ||
      config.village.deletedAt
    ) {
      return fail("LINE_WEBHOOK_NOT_FOUND", "查無啟用中的里別 LINE Webhook 設定", {
        status: 404,
        requestId,
      });
    }

    const aad = buildLineConfigAad(villageId);
    const channelSecret = decryptSecret(config.channelSecretEnc, aad);

    const isValidSignature = verifyLineWebhookSignature(
      rawBody,
      signature,
      channelSecret
    );

    if (!isValidSignature) {
      await writeAuditLog({
        villageId,
        action: "LINE_WEBHOOK_SIGNATURE_INVALID",
        targetType: "VillageLineConfig",
        targetId: config.id,
        metadata: { hasSignatureHeader: Boolean(signature) },
        ipAddress: extractClientIp(request),
        requestId,
      }).catch(() => {});

      return fail("INVALID_LINE_SIGNATURE", "LINE Webhook 簽章驗證失敗", {
        status: 401,
        requestId,
      });
    }

    let body: LineWebhookRequestBody;
    try {
      body = (rawBody ? JSON.parse(rawBody) : {}) as LineWebhookRequestBody;
    } catch {
      return fail("INVALID_JSON", "無法解析 Webhook JSON 內容", {
        status: 400,
        requestId,
      });
    }

    const events = Array.isArray(body.events) ? body.events : [];
    if (events.length === 0) {
      // LINE Developers Console Webhook Verify 請求
      return ok({ ok: true, processed: 0 }, { requestId });
    }

    const channelAccessToken = decryptSecret(config.channelAccessTokenEnc, aad);
    let processedCount = 0;

    for (const event of events) {
      // 防重放去重：使用 LineWebhookEvent.webhookEventId @unique
      if (typeof event.webhookEventId === "string" && event.webhookEventId.trim()) {
        const eventId = event.webhookEventId.trim().slice(0, 64);
        try {
          await prisma.lineWebhookEvent.create({
            data: {
              villageId,
              webhookEventId: eventId,
            },
          });
        } catch (err) {
          if (
            err instanceof Prisma.PrismaClientKnownRequestError &&
            err.code === "P2002"
          ) {
            // 已處理過的事件或重送投遞，安全略過
            continue;
          }
          throw err;
        }
      }

      try {
        await processLineWebhookEvent({
          villageId,
          villageSlug: config.village.slug,
          villageName: config.village.name,
          channelAccessToken,
          event,
        });
        processedCount += 1;
      } catch (eventError) {
        console.error("[LINE_WEBHOOK_EVENT_ERROR]", {
          requestId,
          villageId,
          eventType: event.type,
          error: eventError instanceof Error ? eventError.message : "unknown",
        });
      }
    }

    return ok({ ok: true, processed: processedCount }, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
