import crypto from "node:crypto";
import { type IssueStatus, LinePushDeliveryStatus } from "@prisma/client";
import { buildLineConfigAad, decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { pushLineMessage } from "./client";
import { buildIssueUpdatePushFlexMessage } from "./flex";

export interface IssuePushPayload {
  villageId: string;
  villageSlug: string;
  villageName: string;
  issueId: string;
  caseNumber: string;
  title: string;
  isPublic: boolean;
  fromStatus: IssueStatus | null;
  toStatus: IssueStatus;
  replyContent: string | null;
  reporterId: string;
}

const PUSH_EVENT_TYPE = "ISSUE_STATUS_CHANGED";

export function getCurrentTaipeiMonthKey(now = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
  });
  const parts = formatter.formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

export function getCurrentTaipeiMonthStart(now = new Date()): Date {
  const monthKey = getCurrentTaipeiMonthKey(now);
  return new Date(`${monthKey}-01T00:00:00+08:00`);
}

async function safeRecordPushLog(params: {
  villageId: string;
  userId: string;
  issueId: string;
  status: LinePushDeliveryStatus;
  idempotencyKey: string;
  errorCode?: string | null;
}): Promise<void> {
  try {
    await prisma.linePushLog.create({
      data: {
        villageId: params.villageId,
        userId: params.userId,
        issueId: params.issueId,
        eventType: PUSH_EVENT_TYPE,
        status: params.status,
        errorCode: params.errorCode?.slice(0, 64) ?? null,
        idempotencyKey: params.idempotencyKey,
      },
    });
  } catch (error) {
    console.error("[LINE_PUSH_LOG_WRITE_FAILED]", {
      villageId: params.villageId,
      issueId: params.issueId,
      status: params.status,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * 派發案件進度更新 LINE Push 通知（供 api-core 呼叫）。
 * 內建雙重開關檢查、本月額度控管、不公開案件零洩漏卡片與安全降級（絕不拋錯回滾呼叫端交易）。
 */
export async function dispatchIssueUpdatePush(
  payload: IssuePushPayload
): Promise<{ sentCount: number; skippedReason?: string }> {
  const idempotencyKey = crypto.randomUUID();

  try {
    const config = await prisma.villageLineConfig.findUnique({
      where: { villageId: payload.villageId },
      select: {
        isWebhookActive: true,
        pushEnabled: true,
        monthlyPushQuota: true,
        channelAccessTokenEnc: true,
      },
    });

    // 雙重開關：必須同時啟用該里 LINE 整合與 Push 推播
    if (!config || !config.isWebhookActive || !config.pushEnabled) {
      if (config) {
        await safeRecordPushLog({
          villageId: payload.villageId,
          userId: payload.reporterId,
          issueId: payload.issueId,
          status: LinePushDeliveryStatus.SKIPPED_DISABLED,
          idempotencyKey,
        });
      }
      return { sentCount: 0, skippedReason: "PUSH_DISABLED" };
    }

    // 檢查報案人是否已綁定該里 LINE 且維持訂閱狀態
    const binding = await prisma.villageLineBinding.findUnique({
      where: {
        villageId_userId: {
          villageId: payload.villageId,
          userId: payload.reporterId,
        },
      },
      select: {
        oaLineUserId: true,
        isSubscribed: true,
      },
    });

    if (!binding || !binding.isSubscribed) {
      return { sentCount: 0, skippedReason: "REPORTER_NOT_BOUND" };
    }

    // 檢查本月 LinePushLog 已發送數量是否低於 monthlyPushQuota
    const now = new Date();
    const currentMonth = getCurrentTaipeiMonthKey(now);
    const monthStart = getCurrentTaipeiMonthStart(now);

    const sentThisMonth = await prisma.linePushLog.count({
      where: {
        villageId: payload.villageId,
        status: LinePushDeliveryStatus.SENT,
        createdAt: { gte: monthStart },
      },
    });

    if (sentThisMonth >= config.monthlyPushQuota) {
      await safeRecordPushLog({
        villageId: payload.villageId,
        userId: payload.reporterId,
        issueId: payload.issueId,
        status: LinePushDeliveryStatus.SKIPPED_QUOTA_EXCEEDED,
        idempotencyKey,
      });
      return { sentCount: 0, skippedReason: "QUOTA_EXCEEDED" };
    }

    // 解密該里 Channel Access Token（AAD = village:{villageId}:line-config）
    const accessToken = decryptSecret(
      config.channelAccessTokenEnc,
      buildLineConfigAad(payload.villageId)
    );

    const flexMessage = buildIssueUpdatePushFlexMessage({
      villageSlug: payload.villageSlug,
      villageName: payload.villageName,
      caseNumber: payload.caseNumber,
      title: payload.title,
      isPublic: payload.isPublic,
      fromStatus: payload.fromStatus,
      toStatus: payload.toStatus,
      replyContent: payload.replyContent,
    });

    const result = await pushLineMessage(
      accessToken,
      binding.oaLineUserId,
      [flexMessage],
      idempotencyKey
    );

    if (result.ok) {
      await safeRecordPushLog({
        villageId: payload.villageId,
        userId: payload.reporterId,
        issueId: payload.issueId,
        status: LinePushDeliveryStatus.SENT,
        idempotencyKey,
      });

      await prisma.villageLineConfig
        .update({
          where: { villageId: payload.villageId },
          data: {
            monthlyPushCount: sentThisMonth + 1,
            quotaResetMonth: currentMonth,
          },
        })
        .catch(() => {});

      return { sentCount: 1 };
    }

    await safeRecordPushLog({
      villageId: payload.villageId,
      userId: payload.reporterId,
      issueId: payload.issueId,
      status: LinePushDeliveryStatus.FAILED,
      errorCode: result.errorCode,
      idempotencyKey,
    });

    return {
      sentCount: 0,
      skippedReason: `LINE_PUSH_FAILED:${result.errorCode}`,
    };
  } catch (error) {
    console.error("[LINE_PUSH_DISPATCH_ERROR]", {
      villageId: payload.villageId,
      issueId: payload.issueId,
      error: error instanceof Error ? error.message : "unknown",
    });

    await safeRecordPushLog({
      villageId: payload.villageId,
      userId: payload.reporterId,
      issueId: payload.issueId,
      status: LinePushDeliveryStatus.FAILED,
      errorCode: "INTERNAL_ERROR",
      idempotencyKey,
    });

    return { sentCount: 0, skippedReason: "INTERNAL_ERROR" };
  }
}
