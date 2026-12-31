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
  targetGroupId?: string | null;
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
        targetGroupId: params.targetGroupId ?? null,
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
 * 內建雙重開關檢查、本月額度控管、不公開案件零洩漏卡片、指定 LINE 群組公開案件推播與安全降級（絕不拋錯回滾呼叫端交易）。
 */
export async function dispatchIssueUpdatePush(
  payload: IssuePushPayload
): Promise<{ sentCount: number; skippedReason?: string }> {
  const reporterIdempotencyKey = crypto.randomUUID();

  try {
    const config = await prisma.villageLineConfig.findUnique({
      where: { villageId: payload.villageId },
      select: {
        isWebhookActive: true,
        pushEnabled: true,
        groupPushEnabled: true,
        notifyGroupId: true,
        monthlyPushQuota: true,
        channelAccessTokenEnc: true,
      },
    });

    if (!config || !config.isWebhookActive) {
      if (config) {
        await safeRecordPushLog({
          villageId: payload.villageId,
          userId: payload.reporterId,
          issueId: payload.issueId,
          status: LinePushDeliveryStatus.SKIPPED_DISABLED,
          idempotencyKey: reporterIdempotencyKey,
        });
      }
      return { sentCount: 0, skippedReason: "PUSH_DISABLED" };
    }

    const shouldPushReporter = config.pushEnabled === true;
    // 硬性資安條件：不公開案件（payload.isPublic === false）絕對禁止推播到群組！
    const shouldPushGroup =
      payload.isPublic === true &&
      config.isWebhookActive === true &&
      config.groupPushEnabled === true &&
      Boolean(config.notifyGroupId);

    if (!shouldPushReporter && !shouldPushGroup) {
      await safeRecordPushLog({
        villageId: payload.villageId,
        userId: payload.reporterId,
        issueId: payload.issueId,
        status: LinePushDeliveryStatus.SKIPPED_DISABLED,
        idempotencyKey: reporterIdempotencyKey,
      });
      return { sentCount: 0, skippedReason: "PUSH_DISABLED" };
    }

    const now = new Date();
    const currentMonth = getCurrentTaipeiMonthKey(now);
    const monthStart = getCurrentTaipeiMonthStart(now);

    let runningSentCount = await prisma.linePushLog.count({
      where: {
        villageId: payload.villageId,
        status: LinePushDeliveryStatus.SENT,
        createdAt: { gte: monthStart },
      },
    });

    let accessToken: string | null = null;
    const getAccessToken = (): string => {
      if (!accessToken) {
        accessToken = decryptSecret(
          config.channelAccessTokenEnc,
          buildLineConfigAad(payload.villageId)
        );
      }
      return accessToken;
    };

    let sentCount = 0;
    let lastSkippedReason: string | undefined;

    // 1. 一對一通報人推播（既有行為）
    if (shouldPushReporter) {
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
        lastSkippedReason = "REPORTER_NOT_BOUND";
      } else if (runningSentCount >= config.monthlyPushQuota) {
        await safeRecordPushLog({
          villageId: payload.villageId,
          userId: payload.reporterId,
          issueId: payload.issueId,
          status: LinePushDeliveryStatus.SKIPPED_QUOTA_EXCEEDED,
          idempotencyKey: reporterIdempotencyKey,
        });
        lastSkippedReason = "QUOTA_EXCEEDED";
      } else {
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
          getAccessToken(),
          binding.oaLineUserId,
          [flexMessage],
          reporterIdempotencyKey
        );

        if (result.ok) {
          sentCount += 1;
          runningSentCount += 1;
          await safeRecordPushLog({
            villageId: payload.villageId,
            userId: payload.reporterId,
            issueId: payload.issueId,
            status: LinePushDeliveryStatus.SENT,
            idempotencyKey: reporterIdempotencyKey,
          });
        } else {
          await safeRecordPushLog({
            villageId: payload.villageId,
            userId: payload.reporterId,
            issueId: payload.issueId,
            status: LinePushDeliveryStatus.FAILED,
            errorCode: result.errorCode,
            idempotencyKey: reporterIdempotencyKey,
          });
          lastSkippedReason = `LINE_PUSH_FAILED:${result.errorCode}`;
        }
      }
    }

    // 2. 指定 LINE 群組推播（僅限公開案件 isPublic === true）
    if (shouldPushGroup && config.notifyGroupId) {
      const groupIdempotencyKey = crypto.randomUUID();
      if (runningSentCount >= config.monthlyPushQuota) {
        await safeRecordPushLog({
          villageId: payload.villageId,
          userId: payload.reporterId,
          issueId: payload.issueId,
          targetGroupId: config.notifyGroupId,
          status: LinePushDeliveryStatus.SKIPPED_QUOTA_EXCEEDED,
          idempotencyKey: groupIdempotencyKey,
        });
        if (sentCount === 0) {
          lastSkippedReason = "QUOTA_EXCEEDED";
        }
      } else {
        const groupFlexMessage = buildIssueUpdatePushFlexMessage({
          villageSlug: payload.villageSlug,
          villageName: payload.villageName,
          caseNumber: payload.caseNumber,
          title: payload.title,
          isPublic: true,
          fromStatus: payload.fromStatus,
          toStatus: payload.toStatus,
          replyContent: payload.replyContent,
        });

        const groupResult = await pushLineMessage(
          getAccessToken(),
          config.notifyGroupId,
          [groupFlexMessage],
          groupIdempotencyKey
        );

        if (groupResult.ok) {
          sentCount += 1;
          runningSentCount += 1;
          await safeRecordPushLog({
            villageId: payload.villageId,
            userId: payload.reporterId,
            issueId: payload.issueId,
            targetGroupId: config.notifyGroupId,
            status: LinePushDeliveryStatus.SENT,
            idempotencyKey: groupIdempotencyKey,
          });
        } else {
          await safeRecordPushLog({
            villageId: payload.villageId,
            userId: payload.reporterId,
            issueId: payload.issueId,
            targetGroupId: config.notifyGroupId,
            status: LinePushDeliveryStatus.FAILED,
            errorCode: groupResult.errorCode,
            idempotencyKey: groupIdempotencyKey,
          });
          if (sentCount === 0) {
            lastSkippedReason = `LINE_PUSH_FAILED:${groupResult.errorCode}`;
          }
        }
      }
    }

    if (sentCount > 0) {
      await prisma.villageLineConfig
        .update({
          where: { villageId: payload.villageId },
          data: {
            monthlyPushCount: runningSentCount,
            quotaResetMonth: currentMonth,
          },
        })
        .catch(() => {});

      return { sentCount };
    }

    return {
      sentCount: 0,
      skippedReason: lastSkippedReason,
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
      idempotencyKey: reporterIdempotencyKey,
    });

    return { sentCount: 0, skippedReason: "INTERNAL_ERROR" };
  }
}
