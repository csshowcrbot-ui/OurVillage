import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { isVillageAdminFor, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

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

    if (!issue.isPublic && !isReporter && !isAdmin) {
      throw new ApiError("ISSUE_NOT_FOUND", "找不到此案件", 404);
    }

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.issueUpvote.findUnique({
        where: {
          issueId_userId: {
            issueId: issue.id,
            userId: user.id,
          },
        },
        select: { id: true },
      });

      if (existing) {
        await tx.issueUpvote.delete({
          where: { id: existing.id },
        });
        const count = await tx.issueUpvote.count({
          where: { issueId: issue.id },
        });
        await tx.issue.update({
          where: { id: issue.id },
          data: { upvoteCount: count },
        });
        return { upvoted: false, upvoteCount: count };
      } else {
        await tx.issueUpvote.create({
          data: {
            villageId: village.id,
            issueId: issue.id,
            userId: user.id,
          },
        });
        const count = await tx.issueUpvote.count({
          where: { issueId: issue.id },
        });
        await tx.issue.update({
          where: { id: issue.id },
          data: { upvoteCount: count },
        });
        return { upvoted: true, upvoteCount: count };
      }
    });

    return ok(result, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
