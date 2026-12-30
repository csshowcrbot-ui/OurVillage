import { BusinessStatus } from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireVillageAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const reviewSchema = z.object({
  action: z.enum(["APPROVE", "REJECT", "ARCHIVE"]),
  reviewNote: z.string().trim().max(1000).optional().nullable(),
  rejectionReason: z.string().trim().max(1000).optional().nullable(),
});

const ACTION_TO_STATUS: Record<"APPROVE" | "REJECT" | "ARCHIVE", BusinessStatus> =
  {
    APPROVE: BusinessStatus.APPROVED,
    REJECT: BusinessStatus.REJECTED,
    ARCHIVE: BusinessStatus.ARCHIVED,
  };

async function handleBusinessReview(
  request: Request,
  context: { params: Promise<{ villageId: string; businessId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId, businessId } = await context.params;
    const admin = await requireVillageAdmin(villageId);

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = reviewSchema.parse(body);

    const note = parsed.reviewNote ?? parsed.rejectionReason ?? null;

    if (parsed.action === "REJECT" && (!note || note.length === 0)) {
      throw new ApiError(
        "REJECTION_REASON_REQUIRED",
        "退回商家申請時必須填寫退回原因",
        400
      );
    }

    const existing = await prisma.business.findFirst({
      where: {
        id: businessId,
        villageId,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        status: true,
      },
    });

    if (!existing) {
      throw new ApiError("BUSINESS_NOT_FOUND", "找不到此商家資訊", 404);
    }

    const nextStatus = ACTION_TO_STATUS[parsed.action];

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.business.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          reviewedById: admin.id,
          reviewedAt: new Date(),
          rejectionReason: parsed.action === "APPROVE" ? null : note,
        },
        select: {
          id: true,
          villageId: true,
          name: true,
          status: true,
          reviewedById: true,
          reviewedAt: true,
          rejectionReason: true,
          updatedAt: true,
        },
      });

      await writeAuditLog(
        {
          villageId,
          actorId: admin.id,
          action: `BUSINESS_${parsed.action}`,
          targetType: "Business",
          targetId: existing.id,
          metadata: {
            businessName: existing.name,
            previousStatus: existing.status,
            nextStatus,
            hasNote: Boolean(note),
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

export async function POST(
  request: Request,
  context: { params: Promise<{ villageId: string; businessId: string }> }
) {
  return handleBusinessReview(request, context);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ villageId: string; businessId: string }> }
) {
  return handleBusinessReview(request, context);
}
