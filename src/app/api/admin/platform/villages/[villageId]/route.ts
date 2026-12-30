import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const updateVillageSchema = z.object({
  city: z.string().trim().min(1).max(32).optional(),
  district: z.string().trim().min(1).max(32).optional(),
  name: z.string().trim().min(1).max(32).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  officeAddress: z.string().trim().max(255).optional().nullable(),
  officePhone: z.string().trim().max(32).optional().nullable(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const superAdmin = await requireSuperAdmin();
    const { villageId } = await context.params;

    const existing = await prisma.village.findFirst({
      where: { id: villageId, deletedAt: null },
      select: { id: true, isActive: true, slug: true },
    });

    if (!existing) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別", 404);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = updateVillageSchema.parse(body);

    const village = await prisma.$transaction(async (tx) => {
      const updated = await tx.village.update({
        where: { id: existing.id },
        data: {
          ...(parsed.city !== undefined ? { city: parsed.city } : {}),
          ...(parsed.district !== undefined
            ? { district: parsed.district }
            : {}),
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.description !== undefined
            ? { description: parsed.description || null }
            : {}),
          ...(parsed.officeAddress !== undefined
            ? { officeAddress: parsed.officeAddress || null }
            : {}),
          ...(parsed.officePhone !== undefined
            ? { officePhone: parsed.officePhone || null }
            : {}),
          ...(parsed.isActive !== undefined
            ? { isActive: parsed.isActive }
            : {}),
        },
        select: {
          id: true,
          slug: true,
          city: true,
          district: true,
          name: true,
          casePrefix: true,
          description: true,
          officeAddress: true,
          officePhone: true,
          isActive: true,
          updatedAt: true,
        },
      });

      await writeAuditLog(
        {
          villageId: updated.id,
          actorId: superAdmin.id,
          action: "VILLAGE_UPDATED",
          targetType: "Village",
          targetId: updated.id,
          metadata: {
            updatedFields: Object.keys(parsed),
            previousActive: existing.isActive,
            nextActive: updated.isActive,
          },
          ipAddress: extractClientIp(request),
          requestId,
        },
        tx
      );

      return updated;
    });

    return ok({ village }, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
