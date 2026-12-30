import { IssueStatus, MediaOwnerType } from "@prisma/client";
import { z } from "zod";
import {
  buildPaginationMeta,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { requireUser } from "@/lib/auth";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
  status: z.nativeEnum(IssueStatus).optional(),
});

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const url = new URL(request.url);

    const parsed = querySchema.parse({
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });

    const where = {
      reporterId: user.id,
      deletedAt: null,
      ...(parsed.status ? { status: parsed.status } : {}),
    };

    const [total, issues] = await Promise.all([
      prisma.issue.count({ where }),
      prisma.issue.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
        select: {
          id: true,
          caseNumber: true,
          category: true,
          status: true,
          title: true,
          locationText: true,
          isPublic: true,
          upvoteCount: true,
          commentCount: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          village: {
            select: {
              id: true,
              slug: true,
              city: true,
              district: true,
              name: true,
            },
          },
          media: {
            where: {
              ownerType: MediaOwnerType.ISSUE_REPORT,
              deletedAt: null,
            },
            orderBy: { sortOrder: "asc" },
            take: 1,
            select: { id: true },
          },
        },
      }),
    ]);

    const items = issues.map((issue) => ({
      id: issue.id,
      caseNumber: issue.caseNumber,
      category: issue.category,
      status: issue.status,
      title: issue.title,
      locationText: issue.locationText,
      isPublic: issue.isPublic,
      upvoteCount: issue.upvoteCount,
      commentCount: issue.commentCount,
      resolvedAt: issue.resolvedAt,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      village: issue.village,
      thumbnailUrl: issue.media[0] ? `/api/media/${issue.media[0].id}` : null,
    }));

    return ok(items, {
      pagination: buildPaginationMeta(parsed.page, parsed.pageSize, total),
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
