import {
  IssueCategory,
  IssueStatus,
  MediaOwnerType,
  Prisma,
} from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  buildPaginationMeta,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { requireUser } from "@/lib/auth";
import { generateCaseNumber } from "@/lib/case-number";
import {
  DEFAULT_PAGE_SIZE,
  MAX_ISSUE_IMAGES,
  MAX_PAGE_SIZE,
} from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  category: z.nativeEnum(IssueCategory).optional(),
  status: z.nativeEnum(IssueStatus).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["latest", "upvotes"]).default("latest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

const createIssueSchema = z.object({
  category: z.nativeEnum(IssueCategory),
  title: z
    .string()
    .trim()
    .min(2, "請輸入至少 2 個字元的標題")
    .max(120, "標題不可超過 120 個字元"),
  description: z
    .string()
    .trim()
    .min(5, "請輸入至少 5 個字元的問題說明")
    .max(5000, "說明不可超過 5000 個字元"),
  locationText: z
    .string()
    .trim()
    .min(2, "請填寫發生地點")
    .max(255, "地點說明不可超過 255 個字元"),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  isPublic: z.boolean().default(true),
  realName: z.string().trim().max(64).optional().nullable(),
  phone: z.string().trim().max(32).optional().nullable(),
  mediaIds: z
    .array(z.string().trim().min(1).max(64))
    .max(MAX_ISSUE_IMAGES, `單筆案件最多只能附掛 ${MAX_ISSUE_IMAGES} 張照片`)
    .optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageSlug } = await context.params;
    const village = await prisma.village.findFirst({
      where: { slug: villageSlug, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const url = new URL(request.url);
    const parsed = listQuerySchema.parse({
      category: url.searchParams.get("category") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      sort: url.searchParams.get("sort") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });

    const where: Prisma.IssueWhereInput = {
      villageId: village.id,
      isPublic: true,
      deletedAt: null,
      ...(parsed.category ? { category: parsed.category } : {}),
      ...(parsed.status ? { status: parsed.status } : {}),
      ...(parsed.q
        ? {
            OR: [
              { title: { contains: parsed.q, mode: "insensitive" } },
              { description: { contains: parsed.q, mode: "insensitive" } },
              { locationText: { contains: parsed.q, mode: "insensitive" } },
              { caseNumber: { contains: parsed.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const orderBy: Prisma.IssueOrderByWithRelationInput[] =
      parsed.sort === "upvotes"
        ? [{ upvoteCount: "desc" }, { createdAt: "desc" }]
        : [{ createdAt: "desc" }];

    const [total, issues] = await Promise.all([
      prisma.issue.count({ where }),
      prisma.issue.findMany({
        where,
        orderBy,
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
        select: {
          id: true,
          caseNumber: true,
          category: true,
          status: true,
          title: true,
          locationText: true,
          upvoteCount: true,
          commentCount: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          // 僅選取公開暱稱，嚴禁選取 realName / phone / email
          reporter: {
            select: {
              displayName: true,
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
      upvoteCount: issue.upvoteCount,
      commentCount: issue.commentCount,
      resolvedAt: issue.resolvedAt,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      reporterDisplayName: issue.reporter.displayName || "熱心里民",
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

export async function POST(
  request: Request,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug } = await context.params;

    const village = await prisma.village.findFirst({
      where: { slug: villageSlug, isActive: true, deletedAt: null },
      select: { id: true, casePrefix: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });

    const parsed = createIssueSchema.parse(body);
    const uniqueMediaIds = parsed.mediaIds
      ? Array.from(new Set(parsed.mediaIds))
      : [];

    const created = await prisma.$transaction(async (tx) => {
      if (parsed.realName !== undefined || parsed.phone !== undefined) {
        await tx.user.update({
          where: { id: user.id },
          data: {
            ...(parsed.realName !== undefined
              ? { realName: parsed.realName || null }
              : {}),
            ...(parsed.phone !== undefined
              ? { phone: parsed.phone || null }
              : {}),
          },
        });
      }

      if (uniqueMediaIds.length > 0) {
        const validAssets = await tx.mediaAsset.findMany({
          where: {
            id: { in: uniqueMediaIds },
            uploaderId: user.id,
            villageId: village.id,
            ownerType: MediaOwnerType.ISSUE_REPORT,
            issueId: null,
            businessId: null,
            deletedAt: null,
          },
          select: { id: true },
        });

        if (validAssets.length !== uniqueMediaIds.length) {
          throw new ApiError(
            "INVALID_MEDIA_IDS",
            "部分附掛照片無效、不屬於此里別或已被其他案件使用",
            400
          );
        }
      }

      const caseNumber = await generateCaseNumber(
        tx,
        village.id,
        village.casePrefix
      );

      const issue = await tx.issue.create({
        data: {
          villageId: village.id,
          caseNumber,
          reporterId: user.id,
          category: parsed.category,
          title: parsed.title,
          description: parsed.description,
          locationText: parsed.locationText,
          latitude: parsed.latitude ?? null,
          longitude: parsed.longitude ?? null,
          isPublic: parsed.isPublic,
          status: IssueStatus.PENDING,
        },
        select: {
          id: true,
          villageId: true,
          caseNumber: true,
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
          createdAt: true,
        },
      });

      await tx.issueStatusLog.create({
        data: {
          villageId: village.id,
          issueId: issue.id,
          actorId: user.id,
          fromStatus: null,
          toStatus: IssueStatus.PENDING,
          replyContent: null,
          internalNote: null,
        },
      });

      for (let i = 0; i < uniqueMediaIds.length; i += 1) {
        await tx.mediaAsset.update({
          where: { id: uniqueMediaIds[i] },
          data: {
            issueId: issue.id,
            sortOrder: i,
          },
        });
      }

      return issue;
    });

    return ok(created, { status: 201, requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
