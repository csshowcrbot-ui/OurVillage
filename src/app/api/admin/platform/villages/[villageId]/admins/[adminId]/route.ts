import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ villageId: string; adminId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const superAdmin = await requireSuperAdmin();
    const { villageId, adminId } = await context.params;

    const existing = await prisma.villageAdmin.findFirst({
      where: {
        villageId,
        isActive: true,
        OR: [{ id: adminId }, { userId: adminId }],
      },
      select: {
        id: true,
        userId: true,
        adminRole: true,
        title: true,
      },
    });

    if (!existing) {
      throw new ApiError("VILLAGE_ADMIN_NOT_FOUND", "找不到此里管理員指派紀錄", 404);
    }

    await prisma.$transaction(async (tx) => {
      await tx.villageAdmin.update({
        where: { id: existing.id },
        data: { isActive: false },
      });

      await writeAuditLog(
        {
          villageId,
          actorId: superAdmin.id,
          action: "VILLAGE_ADMIN_REMOVED",
          targetType: "VillageAdmin",
          targetId: existing.id,
          metadata: {
            removedUserId: existing.userId,
            adminRole: existing.adminRole,
          },
          ipAddress: extractClientIp(request),
          requestId,
        },
        tx
      );
    });

    return ok({ ok: true, id: existing.id }, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
