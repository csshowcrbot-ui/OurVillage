import type { NextRequest } from "next/server";
import { fail, getRequestId, handleApiError, ok } from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireVillageAdmin } from "@/lib/auth";
import { createVillageGroupBindToken } from "@/lib/line/binding";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId } = await context.params;
    const admin = await requireVillageAdmin(villageId);

    const village = await prisma.village.findFirst({
      where: { id: villageId, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此里別", {
        status: 404,
        requestId,
      });
    }

    const result = await createVillageGroupBindToken(villageId);

    await writeAuditLog({
      villageId,
      actorId: admin.id,
      action: "LINE_GROUP_BIND_TOKEN_CREATED",
      targetType: "VillageLineConfig",
      targetId: result.configId,
      metadata: {
        expiresAt: result.expiresAt.toISOString(),
      },
      ipAddress: extractClientIp(request),
      requestId,
    });

    return ok(
      {
        bindCode: result.bindCode,
        commandText: result.commandText,
        expiresAt: result.expiresAt.toISOString(),
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
