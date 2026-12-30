import {
  BusinessCategory,
  BusinessStatus,
  MediaOwnerType,
} from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { getCurrentUser, isVillageAdminFor, requireUser } from "@/lib/auth";
import { MAX_BUSINESS_IMAGES } from "@/lib/constants";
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

const updateBusinessSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  category: z.nativeEnum(BusinessCategory).optional(),
  description: z.string().trim().min(5).max(5000).optional(),
  address: z.string().trim().min(2).max(255).optional(),
  phone: z.string().trim().max(32).optional().nullable(),
  lineOfficialUrl: optionalHttpUrlSchema,
  websiteUrl: optionalHttpUrlSchema,
  businessHours: z.string().trim().max(255).optional().nullable(),
  residentOffer: z.string().trim().max(255).optional().nullable(),
  mediaIds: z
    .array(z.string().trim().min(1).max(64))
    .max(MAX_BUSINESS_IMAGES, `單一商家最多只能附掛 ${MAX_BUSINESS_IMAGES} 張照片`)
    .optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ villageSlug: string; businessId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageSlug, businessId } = await context.params;
    const currentUser = await getCurrentUser();

    const village = await prisma.village.findFirst({
      where: { slug: villageSlug, isActive: true, deletedAt: null },
      select: { id: true, slug: true, city: true, district: true, name: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const business = await prisma.business.findFirst({
      where: {
        id: businessId,
        villageId: village.id,
        deletedAt: null,
      },
      select: {
        id: true,
        villageId: true,
        ownerId: true,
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
        rejectionReason: true,
        reviewedAt: true,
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
    });

    if (!business) {
      throw new ApiError("BUSINESS_NOT_FOUND", "找不到此商家資訊", 404);
    }

    const isOwner = Boolean(currentUser && currentUser.id === business.ownerId);
    const isAdmin = isVillageAdminFor(currentUser, village.id);

    // 非 APPROVED 商家僅本人、該里管理者或總管可見
    if (business.status !== BusinessStatus.APPROVED && !isOwner && !isAdmin) {
      throw new ApiError("BUSINESS_NOT_FOUND", "找不到此商家資訊", 404);
    }

    return ok(
      {
        business: {
          id: business.id,
          villageId: business.villageId,
          village,
          name: business.name,
          category: business.category,
          description: business.description,
          address: business.address,
          phone: business.phone,
          lineOfficialUrl: business.lineOfficialUrl,
          websiteUrl: business.websiteUrl,
          businessHours: business.businessHours,
          residentOffer: business.residentOffer,
          status: business.status,
          ...(isOwner || isAdmin
            ? {
                rejectionReason: business.rejectionReason,
                reviewedAt: business.reviewedAt,
              }
            : {}),
          isOwner,
          canManage: isAdmin,
          media: business.media.map((m) => ({
            id: m.id,
            url: `/api/media/${m.id}`,
            ownerType: m.ownerType,
            width: m.width,
            height: m.height,
            sortOrder: m.sortOrder,
          })),
          createdAt: business.createdAt,
          updatedAt: business.updatedAt,
        },
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ villageSlug: string; businessId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug, businessId } = await context.params;

    const village = await prisma.village.findFirst({
      where: { slug: villageSlug, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const existing = await prisma.business.findFirst({
      where: {
        id: businessId,
        villageId: village.id,
        deletedAt: null,
      },
      select: {
        id: true,
        ownerId: true,
        status: true,
      },
    });

    if (!existing) {
      throw new ApiError("BUSINESS_NOT_FOUND", "找不到此商家資訊", 404);
    }

    if (existing.ownerId !== user.id) {
      throw new ApiError("FORBIDDEN", "僅限商家建立者本人編輯此資料", 403);
    }

    if (existing.status === BusinessStatus.ARCHIVED) {
      throw new ApiError(
        "BUSINESS_ARCHIVED",
        "此商家已下架，如需重新上架請聯繫里辦公室",
        400
      );
    }

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = updateBusinessSchema.parse(body);

    const uniqueMediaIds = parsed.mediaIds
      ? Array.from(new Set(parsed.mediaIds))
      : undefined;

    // 若原本為 REJECTED，編輯重送後自動重設為 PENDING_REVIEW 重新審核
    const nextStatus =
      existing.status === BusinessStatus.REJECTED
        ? BusinessStatus.PENDING_REVIEW
        : existing.status;

    const updated = await prisma.$transaction(async (tx) => {
      if (uniqueMediaIds !== undefined) {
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
              OR: [{ businessId: null }, { businessId: existing.id }],
              issueId: null,
              deletedAt: null,
            },
            select: { id: true },
          });

          if (validAssets.length !== uniqueMediaIds.length) {
            throw new ApiError(
              "INVALID_MEDIA_IDS",
              "部分附掛照片無效或不屬於此商家",
              400
            );
          }
        }

        // 解除不在新清單中的舊媒體關聯（軟刪除）
        await tx.mediaAsset.updateMany({
          where: {
            businessId: existing.id,
            id: { notIn: uniqueMediaIds },
            deletedAt: null,
          },
          data: { deletedAt: new Date() },
        });

        for (let i = 0; i < uniqueMediaIds.length; i += 1) {
          await tx.mediaAsset.update({
            where: { id: uniqueMediaIds[i] },
            data: { businessId: existing.id, sortOrder: i },
          });
        }
      }

      const saved = await tx.business.update({
        where: { id: existing.id },
        data: {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.category !== undefined
            ? { category: parsed.category }
            : {}),
          ...(parsed.description !== undefined
            ? { description: parsed.description }
            : {}),
          ...(parsed.address !== undefined ? { address: parsed.address } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone || null } : {}),
          ...(parsed.lineOfficialUrl !== undefined
            ? { lineOfficialUrl: parsed.lineOfficialUrl || null }
            : {}),
          ...(parsed.websiteUrl !== undefined
            ? { websiteUrl: parsed.websiteUrl || null }
            : {}),
          ...(parsed.businessHours !== undefined
            ? { businessHours: parsed.businessHours || null }
            : {}),
          ...(parsed.residentOffer !== undefined
            ? { residentOffer: parsed.residentOffer || null }
            : {}),
          status: nextStatus,
          ...(existing.status === BusinessStatus.REJECTED
            ? { rejectionReason: null }
            : {}),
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
          updatedAt: true,
        },
      });

      await writeAuditLog(
        {
          villageId: village.id,
          actorId: user.id,
          action: "BUSINESS_UPDATED",
          targetType: "Business",
          targetId: saved.id,
          metadata: {
            previousStatus: existing.status,
            nextStatus,
            updatedFields: Object.keys(parsed),
          },
          ipAddress: extractClientIp(request),
          requestId,
        },
        tx
      );

      return saved;
    });

    return ok({ business: updated }, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
