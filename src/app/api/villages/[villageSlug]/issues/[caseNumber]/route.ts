import { MediaOwnerType } from "@prisma/client";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { getCurrentUser, isVillageAdminFor } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ villageSlug: string; caseNumber: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageSlug, caseNumber } = await context.params;
    const currentUser = await getCurrentUser();

    const village = await prisma.village.findFirst({
      where: { slug: villageSlug, isActive: true, deletedAt: null },
      select: { id: true, slug: true, city: true, district: true, name: true },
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
        caseNumber: true,
        reporterId: true,
        category: true,
        title: true,
        description: true,
        locationText: true,
        latitude: true,
        longitude: true,
        isPublic: true,
        status: true,
        upvoteCount: true,
        commentCount: true,
        resolvedAt: true,
        createdAt: true,
        updatedAt: true,
        reporter: {
          select: {
            displayName: true,
            realName: true,
            phone: true,
          },
        },
        media: {
          where: {
            ownerType: MediaOwnerType.ISSUE_REPORT,
            deletedAt: null,
          },
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            ownerType: true,
            width: true,
            height: true,
            sortOrder: true,
            createdAt: true,
          },
        },
        statusLogs: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            replyContent: true,
            internalNote: true,
            createdAt: true,
            actor: {
              select: {
                displayName: true,
              },
            },
            media: {
              where: { deletedAt: null },
              orderBy: { sortOrder: "asc" },
              select: {
                id: true,
                ownerType: true,
                width: true,
                height: true,
                sortOrder: true,
              },
            },
          },
        },
        comments: {
          where: { deletedAt: null },
          orderBy: { createdAt: "asc" },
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
        },
      },
    });

    if (!issue) {
      throw new ApiError("ISSUE_NOT_FOUND", "找不到此案件", 404);
    }

    const isReporter = Boolean(currentUser && currentUser.id === issue.reporterId);
    const isAdmin = isVillageAdminFor(currentUser, village.id);

    // 資安硬性規定：不公開案件若非本人、該里管理者或總管，一律回傳 404 防枚舉
    if (!issue.isPublic && !isReporter && !isAdmin) {
      throw new ApiError("ISSUE_NOT_FOUND", "找不到此案件", 404);
    }

    let hasUpvoted = false;
    if (currentUser) {
      const existingUpvote = await prisma.issueUpvote.findUnique({
        where: {
          issueId_userId: {
            issueId: issue.id,
            userId: currentUser.id,
          },
        },
        select: { id: true },
      });
      hasUpvoted = Boolean(existingUpvote);
    }

    const canSeeReporterPii = isReporter || isAdmin;

    const safeReporter = canSeeReporterPii
      ? {
          displayName: issue.reporter.displayName || "熱心里民",
          realName: issue.reporter.realName,
          phone: issue.reporter.phone,
        }
      : {
          displayName: issue.reporter.displayName || "熱心里民",
        };

    const safeStatusLogs = issue.statusLogs.map((log) => ({
      id: log.id,
      fromStatus: log.fromStatus,
      toStatus: log.toStatus,
      replyContent: log.replyContent,
      ...(isAdmin ? { internalNote: log.internalNote } : {}),
      createdAt: log.createdAt,
      actorDisplayName: log.actor.displayName || "管理員",
      media: log.media.map((m) => ({
        id: m.id,
        url: `/api/media/${m.id}`,
        ownerType: m.ownerType,
        width: m.width,
        height: m.height,
        sortOrder: m.sortOrder,
      })),
    }));

    const safeMedia = issue.media.map((m) => ({
      id: m.id,
      url: `/api/media/${m.id}`,
      ownerType: m.ownerType,
      width: m.width,
      height: m.height,
      sortOrder: m.sortOrder,
      createdAt: m.createdAt,
    }));

    const safeComments = issue.comments.map((c) => ({
      id: c.id,
      content: c.content,
      isAdminReply: c.isAdminReply,
      createdAt: c.createdAt,
      authorDisplayName: c.author.displayName || "熱心里民",
    }));

    return ok(
      {
        issue: {
          id: issue.id,
          villageId: issue.villageId,
          village,
          caseNumber: issue.caseNumber,
          category: issue.category,
          title: issue.title,
          description: issue.description,
          locationText: issue.locationText,
          latitude: issue.latitude,
          longitude: issue.longitude,
          isPublic: issue.isPublic,
          status: issue.status,
          upvoteCount: issue.upvoteCount,
          commentCount: issue.commentCount,
          resolvedAt: issue.resolvedAt,
          createdAt: issue.createdAt,
          updatedAt: issue.updatedAt,
          reporter: safeReporter,
          isReporter,
          canManage: isAdmin,
        },
        media: safeMedia,
        statusLogs: safeStatusLogs,
        comments: safeComments,
        hasUpvoted,
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
