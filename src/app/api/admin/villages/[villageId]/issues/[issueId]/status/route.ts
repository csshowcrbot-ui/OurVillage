import { IssueStatus, MediaOwnerType } from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireVillageAdmin } from "@/lib/auth";
import { MAX_RESOLUTION_IMAGES } from "@/lib/constants";
import { dispatchIssueUpdatePush } from "@/lib/line/push";
import { prisma } from "@/lib/prisma";

const updateStatusSchema = z.object({
  status: z.nativeEnum(IssueStatus),
  replyContent: z.string().trim().max(5000).optional().nullable(),
  internalNote: z.string().trim().max(5000).optional().nullable(),
  mediaIds: z
    .array(z.string().trim().min(1).max(64))
    .max(
      MAX_RESOLUTION_IMAGES,
      `單次回覆最多只能附掛 ${MAX_RESOLUTION_IMAGES} 張完工照`
    )
    .optional(),
  notifyReporter: z.boolean().optional().default(true),
});

async function handleStatusUpdate(
  request: Request,
  context: { params: Promise<{ villageId: string; issueId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId, issueId } = await context.params;
    const admin = await requireVillageAdmin(villageId);

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = updateStatusSchema.parse(body);

    const existingIssue = await prisma.issue.findFirst({
      where: {
        id: issueId,
        villageId,
        deletedAt: null,
      },
      select: {
        id: true,
        villageId: true,
        caseNumber: true,
        title: true,
        isPublic: true,
        status: true,
        reporterId: true,
        resolvedAt: true,
        village: {
          select: {
            id: true,
            slug: true,
            name: true,
          },
        },
      },
    });

    if (!existingIssue) {
      throw new ApiError("ISSUE_NOT_FOUND", "找不到此案件", 404);
    }

    const uniqueMediaIds = parsed.mediaIds
      ? Array.from(new Set(parsed.mediaIds))
      : [];

    const { updatedIssue, statusLog } = await prisma.$transaction(
      async (tx) => {
        if (uniqueMediaIds.length > 0) {
          const validAssets = await tx.mediaAsset.findMany({
            where: {
              id: { in: uniqueMediaIds },
              villageId,
              ownerType: MediaOwnerType.ISSUE_RESOLUTION,
              statusLogId: null,
              deletedAt: null,
            },
            select: { id: true },
          });

          if (validAssets.length !== uniqueMediaIds.length) {
            throw new ApiError(
              "INVALID_MEDIA_IDS",
              "部分完工照片無效、不屬於此里別或已被使用",
              400
            );
          }
        }

        const nextResolvedAt =
          parsed.status === IssueStatus.RESOLVED
            ? existingIssue.resolvedAt ?? new Date()
            : null;

        const savedIssue = await tx.issue.update({
          where: { id: existingIssue.id },
          data: {
            status: parsed.status,
            resolvedAt: nextResolvedAt,
          },
          select: {
            id: true,
            villageId: true,
            caseNumber: true,
            title: true,
            status: true,
            isPublic: true,
            resolvedAt: true,
            updatedAt: true,
          },
        });

        const createdLog = await tx.issueStatusLog.create({
          data: {
            villageId,
            issueId: existingIssue.id,
            actorId: admin.id,
            fromStatus: existingIssue.status,
            toStatus: parsed.status,
            replyContent: parsed.replyContent || null,
            internalNote: parsed.internalNote || null,
          },
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            replyContent: true,
            internalNote: true,
            createdAt: true,
          },
        });

        for (let i = 0; i < uniqueMediaIds.length; i += 1) {
          await tx.mediaAsset.update({
            where: { id: uniqueMediaIds[i] },
            data: {
              issueId: existingIssue.id,
              statusLogId: createdLog.id,
              sortOrder: i,
            },
          });
        }

        await writeAuditLog(
          {
            villageId,
            actorId: admin.id,
            action: "ISSUE_STATUS_UPDATED",
            targetType: "Issue",
            targetId: existingIssue.id,
            metadata: {
              caseNumber: existingIssue.caseNumber,
              fromStatus: existingIssue.status,
              toStatus: parsed.status,
              hasReply: Boolean(parsed.replyContent),
              resolutionMediaCount: uniqueMediaIds.length,
            },
            ipAddress: extractClientIp(request),
            requestId,
          },
          tx
        );

        return { updatedIssue: savedIssue, statusLog: createdLog };
      }
    );

    // 非阻塞觸發 LINE Push 推播：任何失敗絕不影響已提交的案件狀態更新
    let pushResult: { sentCount: number; skippedReason?: string } | null = null;
    if (parsed.notifyReporter) {
      try {
        pushResult = await dispatchIssueUpdatePush({
          villageId: existingIssue.village.id,
          villageSlug: existingIssue.village.slug,
          villageName: existingIssue.village.name,
          issueId: existingIssue.id,
          caseNumber: existingIssue.caseNumber,
          title: existingIssue.title,
          isPublic: existingIssue.isPublic,
          fromStatus: existingIssue.status,
          toStatus: parsed.status,
          replyContent: parsed.replyContent || null,
          reporterId: existingIssue.reporterId,
        });
      } catch (pushError) {
        console.error("[LINE_PUSH_DISPATCH_ERROR]", {
          requestId,
          villageId,
          issueId,
          pushError,
        });
        pushResult = { sentCount: 0, skippedReason: "DISPATCH_ERROR" };
      }
    } else {
      pushResult = { sentCount: 0, skippedReason: "NOTIFY_DISABLED_BY_ADMIN" };
    }

    return ok(
      {
        issue: updatedIssue,
        statusLog: {
          ...statusLog,
          media: uniqueMediaIds.map((id) => ({ id, url: `/api/media/${id}` })),
        },
        pushResult,
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ villageId: string; issueId: string }> }
) {
  return handleStatusUpdate(request, context);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ villageId: string; issueId: string }> }
) {
  return handleStatusUpdate(request, context);
}
