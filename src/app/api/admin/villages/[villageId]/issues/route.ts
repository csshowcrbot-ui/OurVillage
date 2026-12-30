import {
  IssueCategory,
  IssueStatus,
  MediaOwnerType,
  Prisma,
} from "@prisma/client";
import { z } from "zod";
import {
  buildPaginationMeta,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { requireVillageAdmin } from "@/lib/auth";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z.nativeEnum(IssueStatus).optional(),
  category: z.nativeEnum(IssueCategory).optional(),
  isPublic: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId } = await context.params;
    await requireVillageAdmin(villageId);

    const url = new URL(request.url);
    const parsed = querySchema.parse({
      status: url.searchParams.get("status") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      isPublic: url.searchParams.get("isPublic") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });

    const where: Prisma.IssueWhereInput = {
      villageId,
      deletedAt: null,
      ...(parsed.status ? { status: parsed.status } : {}),
      ...(parsed.category ? { category: parsed.category } : {}),
      ...(parsed.isPublic !== undefined ? { isPublic: parsed.isPublic } : {}),
      ...(parsed.q
        ? {
            OR: [
              { title: { contains: parsed.q, mode: "insensitive" } },
              { description: { contains: parsed.q, mode: "insensitive" } },
              { locationText: { contains: parsed.q, mode: "insensitive" } },
              { caseNumber: { contains: parsed.q, mode: "insensitive" } },
              {
                reporter: {
                  OR: [
                    { displayName: { contains: parsed.q, mode: "insensitive" } },
                    { realName: { contains: parsed.q, mode: "insensitive" } },
                    { phone: { contains: parsed.q, mode: "insensitive" } },
                  ],
                },
              },
            ],
          }
        : {}),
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
          villageId: true,
          caseNumber: true,
          category: true,
          status: true,
          title: true,
          description: true,
          locationText: true,
          isPublic: true,
          upvoteCount: true,
          commentCount: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          reporter: {
            select: {
              id: true,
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
            take: 1,
            select: { id: true },
          },
          statusLogs: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              toStatus: true,
              replyContent: true,
              internalNote: true,
              createdAt: true,
            },
          },
        },
      }),
    ]);

    const items = issues.map((issue) => ({
      id: issue.id,
      villageId: issue.villageId,
      caseNumber: issue.caseNumber,
      category: issue.category,
      status: issue.status,
      title: issue.title,
      description: issue.description,
      locationText: issue.locationText,
      isPublic: issue.isPublic,
      upvoteCount: issue.upvoteCount,
      commentCount: issue.commentCount,
      resolvedAt: issue.resolvedAt,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      reporter: issue.reporter,
      thumbnailUrl: issue.media[0] ? `/api/media/${issue.media[0].id}` : null,
      latestStatusLog: issue.statusLogs[0] ?? null,
    }));

    return ok(items, {
      pagination: buildPaginationMeta(parsed.page, parsed.pageSize, total),
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
