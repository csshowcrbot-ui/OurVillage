import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { isVillageAdminFor, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const createCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "留言內容不可為空")
    .max(1000, "留言內容不可超過 1000 個字元"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ villageSlug: string; caseNumber: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug, caseNumber } = await context.params;

    const village = await prisma.village.findFirst({
      where: { slug: villageSlug, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const issue = await prisma.issue.findFirst({
      where: {
        villageId: village.id,
        caseNumber,
        deletedAt: null,
      },
      select: {
        id: true,
        villageId: true,
        reporterId: true,
        isPublic: true,
      },
    });

    if (!issue) {
      throw new ApiError("ISSUE_NOT_FOUND", "找不到此案件", 404);
    }

    const isAdmin = isVillageAdminFor(user, village.id);
    const isReporter = issue.reporterId === user.id;

    // 不公開案件僅限報案人或該里管理者（含總管）留言，其他人回 404 防枚舉
    if (!issue.isPublic && !isReporter && !isAdmin) {
      throw new ApiError("ISSUE_NOT_FOUND", "找不到此案件", 404);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = createCommentSchema.parse(body);

    const comment = await prisma.$transaction(async (tx) => {
      const created = await tx.issueComment.create({
        data: {
          villageId: village.id,
          issueId: issue.id,
          authorId: user.id,
          content: parsed.content,
          isAdminReply: isAdmin,
        },
        select: {
          id: true,
          content: true,
          isAdminReply: true,
          createdAt: true,
          author: {
            select: {
              displayName: true,
            },
          },
        },
      });

      await tx.issue.update({
        where: { id: issue.id },
        data: { commentCount: { increment: 1 } },
      });

      return created;
    });

    return ok(
      {
        comment: {
          id: comment.id,
          content: comment.content,
          isAdminReply: comment.isAdminReply,
          createdAt: comment.createdAt,
          authorDisplayName: comment.author.displayName || "熱心里民",
        },
      },
      { status: 201, requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
