import {
  BusinessCategory,
  BusinessStatus,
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
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import {
  DEFAULT_PAGE_SIZE,
  MAX_BUSINESS_IMAGES,
  MAX_PAGE_SIZE,
} from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .max(255)
  .refine(
    (val) =>
      val === "" ||
      val.startsWith("https://") ||
      val.startsWith("http://"),
    "網址必須以 http:// 或 https:// 開頭"
  )
  .optional()
  .nullable();

const listQuerySchema = z.object({
  category: z.nativeEnum(BusinessCategory).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

const createBusinessSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "請輸入商家或工作室名稱")
    .max(120, "名稱不可超過 120 個字元"),
  category: z.nativeEnum(BusinessCategory),
  description: z
    .string()
    .trim()
    .min(5, "請輸入至少 5 個字元的介紹說明")
    .max(5000, "介紹不可超過 5000 個字元"),
  address: z
    .string()
    .trim()
    .min(2, "請輸入營業地址")
    .max(255, "地址不可超過 255 個字元"),
  phone: z.string().trim().max(32).optional().nullable(),
  lineOfficialUrl: optionalHttpUrlSchema,
  websiteUrl: optionalHttpUrlSchema,
  businessHours: z.string().trim().max(255).optional().nullable(),
  residentOffer: z.string().trim().max(255).optional().nullable(),
  mediaIds: z
    .array(z.string().trim().min(1).max(64))
    .max(MAX_BUSINESS_IMAGES, `單一商家最多只能上傳 ${MAX_BUSINESS_IMAGES} 張照片`)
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
      q: url.searchParams.get("q") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });

    const where: Prisma.BusinessWhereInput = {
      villageId: village.id,
      status: BusinessStatus.APPROVED,
      deletedAt: null,
      ...(parsed.category ? { category: parsed.category } : {}),
      ...(parsed.q
        ? {
            OR: [
              { name: { contains: parsed.q, mode: "insensitive" } },
              { description: { contains: parsed.q, mode: "insensitive" } },
              { address: { contains: parsed.q, mode: "insensitive" } },
              { residentOffer: { contains: parsed.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, businesses] = await Promise.all([
      prisma.business.count({ where }),
      prisma.business.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
        select: {
          id: true,
          name: true,
          category: true,
          description: true,
          address: true,
          phone: true,
          lineOfficialUrl: true,
          websiteUrl: true,
          businessHours: true,
          residentOffer: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          media: {
            where: { deletedAt: null },
            orderBy: [{ ownerType: "asc" }, { sortOrder: "asc" }],
            select: {
              id: true,
              ownerType: true,
              width: true,
              height: true,
              sortOrder: true,
            },
          },
        },
      }),
    ]);

    const items = businesses.map((biz) => {
      const cover =
        biz.media.find((m) => m.ownerType === MediaOwnerType.BUSINESS_COVER) ??
        biz.media[0];
      return {
        id: biz.id,
        name: biz.name,
        category: biz.category,
        description: biz.description,
        address: biz.address,
        phone: biz.phone,
        lineOfficialUrl: biz.lineOfficialUrl,
        websiteUrl: biz.websiteUrl,
        businessHours: biz.businessHours,
        residentOffer: biz.residentOffer,
        status: biz.status,
        coverUrl: cover ? `/api/media/${cover.id}` : null,
        media: biz.media.map((m) => ({
          id: m.id,
          url: `/api/media/${m.id}`,
          ownerType: m.ownerType,
          width: m.width,
          height: m.height,
          sortOrder: m.sortOrder,
        })),
        createdAt: biz.createdAt,
        updatedAt: biz.updatedAt,
      };
    });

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
      select: { id: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });

    const parsed = createBusinessSchema.parse(body);
    const uniqueMediaIds = parsed.mediaIds
      ? Array.from(new Set(parsed.mediaIds))
      : [];

    const business = await prisma.$transaction(async (tx) => {
      if (uniqueMediaIds.length > 0) {
        const validAssets = await tx.mediaAsset.findMany({
          where: {
            id: { in: uniqueMediaIds },
            uploaderId: user.id,
            villageId: village.id,
            ownerType: {
              in: [
                MediaOwnerType.BUSINESS_COVER,
                MediaOwnerType.BUSINESS_GALLERY,
              ],
            },
            businessId: null,
            issueId: null,
            deletedAt: null,
          },
          select: { id: true },
        });

        if (validAssets.length !== uniqueMediaIds.length) {
          throw new ApiError(
            "INVALID_MEDIA_IDS",
            "部分附掛照片無效、不屬於此里別或已被使用",
            400
          );
        }
      }

      // 強制伺服器端初始狀態為 PENDING_REVIEW，忽略任何前端傳入的 status
      const created = await tx.business.create({
        data: {
          villageId: village.id,
          ownerId: user.id,
          name: parsed.name,
          category: parsed.category,
          description: parsed.description,
          address: parsed.address,
          phone: parsed.phone || null,
          lineOfficialUrl: parsed.lineOfficialUrl || null,
          websiteUrl: parsed.websiteUrl || null,
          businessHours: parsed.businessHours || null,
          residentOffer: parsed.residentOffer || null,
          status: BusinessStatus.PENDING_REVIEW,
        },
        select: {
          id: true,
          villageId: true,
          name: true,
          category: true,
          description: true,
          address: true,
          phone: true,
          lineOfficialUrl: true,
          websiteUrl: true,
          businessHours: true,
          residentOffer: true,
          status: true,
          createdAt: true,
        },
      });

      for (let i = 0; i < uniqueMediaIds.length; i += 1) {
        await tx.mediaAsset.update({
          where: { id: uniqueMediaIds[i] },
          data: {
            businessId: created.id,
            sortOrder: i,
          },
        });
      }

      await writeAuditLog(
        {
          villageId: village.id,
          actorId: user.id,
          action: "BUSINESS_SUBMITTED",
          targetType: "Business",
          targetId: created.id,
          metadata: { category: created.category, name: created.name },
          ipAddress: extractClientIp(request),
          requestId,
        },
        tx
      );

      return created;
    });

    return ok({ business }, { status: 201, requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
