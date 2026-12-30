import { BusinessStatus } from "@prisma/client";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { ApiError, getRequestId, handleApiError } from "@/lib/api-response";
import { getCurrentUser, isVillageAdminFor } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStorageProvider } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ mediaId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { mediaId } = await context.params;
    const currentUser = await getCurrentUser();

    const asset = await prisma.mediaAsset.findFirst({
      where: {
        id: mediaId,
        deletedAt: null,
      },
      select: {
        id: true,
        villageId: true,
        uploaderId: true,
        storageKey: true,
        mimeType: true,
        sizeBytes: true,
        issue: {
          select: {
            id: true,
            villageId: true,
            reporterId: true,
            isPublic: true,
            deletedAt: true,
          },
        },
        business: {
          select: {
            id: true,
            villageId: true,
            ownerId: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!asset) {
      throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
    }

    let isPrivate = false;

    if (asset.issue) {
      if (asset.issue.deletedAt) {
        throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
      }
      if (!asset.issue.isPublic) {
        isPrivate = true;
        const canAccess =
          currentUser &&
          (currentUser.id === asset.issue.reporterId ||
            isVillageAdminFor(currentUser, asset.issue.villageId));
        if (!canAccess) {
          throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
        }
      }
    } else if (asset.business) {
      if (asset.business.deletedAt) {
        throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
      }
      if (asset.business.status !== BusinessStatus.APPROVED) {
        isPrivate = true;
        const canAccess =
          currentUser &&
          (currentUser.id === asset.business.ownerId ||
            isVillageAdminFor(currentUser, asset.business.villageId));
        if (!canAccess) {
          throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
        }
      }
    } else {
      // 尚未關聯至公開案件或已上架商家的草稿圖片，僅上傳者本人與該里管理者可見
      isPrivate = true;
      const canAccess =
        currentUser &&
        (currentUser.id === asset.uploaderId ||
          isVillageAdminFor(currentUser, asset.villageId));
      if (!canAccess) {
        throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
      }
    }

    const storage = getStorageProvider();
    let objectResult;
    try {
      objectResult = await storage.getObjectStream(asset.storageKey);
    } catch {
      throw new ApiError("MEDIA_NOT_FOUND", "找不到此媒體檔案", 404);
    }

    const webStream = Readable.toWeb(
      objectResult.stream as Readable
    ) as ReadableStream;

    const headers = new Headers();
    headers.set("Content-Type", asset.mimeType || objectResult.contentType);
    if (objectResult.contentLength !== undefined) {
      headers.set("Content-Length", String(objectResult.contentLength));
    }
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Request-Id", requestId);
    headers.set(
      "Cache-Control",
      isPrivate ? "private, no-store" : "private, max-age=3600"
    );

    return new NextResponse(webStream, {
      status: 200,
      headers,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
