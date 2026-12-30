import { MediaOwnerType } from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { isVillageAdminFor, requireUser } from "@/lib/auth";
import {
  MAX_BUSINESS_IMAGES,
  MAX_ISSUE_IMAGES,
  MAX_RESOLUTION_IMAGES,
} from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  generateStorageKey,
  getStorageProvider,
  processAndSanitizeImage,
} from "@/lib/storage";

const ownerTypeSchema = z.nativeEnum(MediaOwnerType);

export async function POST(request: Request) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();

    const formData = await request.formData().catch(() => {
      throw new ApiError("INVALID_MULTIPART", "請以 multipart/form-data 格式上傳圖片", 400);
    });

    const fileEntry = formData.get("file");
    const ownerTypeRaw = formData.get("ownerType");
    const villageIdRaw = formData.get("villageId");
    const issueIdRaw = formData.get("issueId");
    const businessIdRaw = formData.get("businessId");

    if (!(fileEntry instanceof File)) {
      throw new ApiError("MISSING_FILE", "請選擇要上傳的圖片檔案", 400);
    }

    if (typeof villageIdRaw !== "string" || !villageIdRaw.trim()) {
      throw new ApiError("MISSING_VILLAGE_ID", "缺少里別識別碼", 400);
    }

    const villageId = villageIdRaw.trim();
    const ownerType = ownerTypeSchema.parse(
      typeof ownerTypeRaw === "string" ? ownerTypeRaw.trim() : ""
    );

    const village = await prisma.village.findFirst({
      where: { id: villageId, isActive: true, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    // 管理者完工照僅限該里管理員或平台總管上傳
    if (
      ownerType === MediaOwnerType.ISSUE_RESOLUTION &&
      !isVillageAdminFor(user, village.id)
    ) {
      throw new ApiError(
        "FORBIDDEN_TENANT_ACCESS",
        "僅限該里管理員上傳處理完工照片",
        403
      );
    }

    const issueId =
      typeof issueIdRaw === "string" && issueIdRaw.trim()
        ? issueIdRaw.trim()
        : null;
    const businessId =
      typeof businessIdRaw === "string" && businessIdRaw.trim()
        ? businessIdRaw.trim()
        : null;

    // 若上傳時直接指定關聯案件或商家，驗證權限與單案/單商家張數上限
    if (issueId) {
      const issue = await prisma.issue.findFirst({
        where: { id: issueId, villageId: village.id, deletedAt: null },
        select: { id: true, reporterId: true },
      });
      if (!issue) {
        throw new ApiError("ISSUE_NOT_FOUND", "找不到指定的案件", 404);
      }
      if (
        ownerType === MediaOwnerType.ISSUE_REPORT &&
        issue.reporterId !== user.id &&
        !isVillageAdminFor(user, village.id)
      ) {
        throw new ApiError("FORBIDDEN", "您沒有權限為此案件上傳圖片", 403);
      }

      const existingCount = await prisma.mediaAsset.count({
        where: {
          issueId: issue.id,
          ownerType,
          deletedAt: null,
        },
      });
      const limit =
        ownerType === MediaOwnerType.ISSUE_RESOLUTION
          ? MAX_RESOLUTION_IMAGES
          : MAX_ISSUE_IMAGES;
      if (existingCount >= limit) {
        throw new ApiError(
          "MEDIA_LIMIT_EXCEEDED",
          `已達圖片張數上限（最多 ${limit} 張）`,
          400
        );
      }
    }

    if (businessId) {
      const business = await prisma.business.findFirst({
        where: { id: businessId, villageId: village.id, deletedAt: null },
        select: { id: true, ownerId: true },
      });
      if (!business) {
        throw new ApiError("BUSINESS_NOT_FOUND", "找不到指定的商家", 404);
      }
      if (
        business.ownerId !== user.id &&
        !isVillageAdminFor(user, village.id)
      ) {
        throw new ApiError("FORBIDDEN", "您沒有權限為此商家上傳圖片", 403);
      }

      const existingCount = await prisma.mediaAsset.count({
        where: {
          businessId: business.id,
          deletedAt: null,
        },
      });
      if (existingCount >= MAX_BUSINESS_IMAGES) {
        throw new ApiError(
          "MEDIA_LIMIT_EXCEEDED",
          `單一商家最多只能上傳 ${MAX_BUSINESS_IMAGES} 張照片`,
          400
        );
      }
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const inputBuffer = Buffer.from(arrayBuffer);

    // 驗證 Magic Bytes、大小上限並轉為 WebP（同時剝除 EXIF/GPS）
    const processed = await processAndSanitizeImage(inputBuffer);
    const storageKey = generateStorageKey(village.id, ownerType);
    const storage = getStorageProvider();

    await storage.putObject({
      storageKey,
      buffer: processed.buffer,
      contentType: processed.mimeType,
    });

    const sanitizedOriginalName = (fileEntry.name || "upload.webp")
      .replace(/[^\w.\-\u4e00-\u9fff ]+/g, "_")
      .slice(0, 255);

    const asset = await prisma.mediaAsset.create({
      data: {
        villageId: village.id,
        uploaderId: user.id,
        ownerType,
        issueId,
        businessId,
        storageProvider: storage.providerType,
        storageKey,
        originalFilename: sanitizedOriginalName,
        mimeType: processed.mimeType,
        sizeBytes: processed.sizeBytes,
        width: processed.width,
        height: processed.height,
      },
      select: {
        id: true,
        ownerType: true,
        mimeType: true,
        width: true,
        height: true,
        sizeBytes: true,
      },
    });

    return ok(
      {
        mediaId: asset.id,
        id: asset.id,
        url: `/api/media/${asset.id}`,
        ownerType: asset.ownerType,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        sizeBytes: asset.sizeBytes,
      },
      { status: 201, requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
