import type { NextRequest } from "next/server";
import { z } from "zod";
import { fail, getRequestId, handleApiError, ok } from "@/lib/api-response";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const updateBindingSchema = z.object({
  isSubscribed: z.boolean(),
});

async function findActiveVillageBySlug(villageSlug: string) {
  return prisma.village.findFirst({
    where: {
      slug: villageSlug,
      isActive: true,
      deletedAt: null,
    },
    select: {
      id: true,
      slug: true,
      name: true,
    },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug } = await context.params;
    const village = await findActiveVillageBySlug(villageSlug);

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此合作里別", {
        status: 404,
        requestId,
      });
    }

    const [binding, lineConfig] = await Promise.all([
      prisma.villageLineBinding.findUnique({
        where: {
          villageId_userId: {
            villageId: village.id,
            userId: user.id,
          },
        },
        select: {
          isSubscribed: true,
          boundAt: true,
          updatedAt: true,
        },
      }),
      prisma.villageLineConfig.findUnique({
        where: { villageId: village.id },
        select: {
          isWebhookActive: true,
          pushEnabled: true,
          oaBasicId: true,
          oaDisplayName: true,
          oaAddFriendUrl: true,
        },
      }),
    ]);

    return ok(
      {
        isBound: Boolean(binding),
        isSubscribed: binding?.isSubscribed ?? false,
        boundAt: binding?.boundAt.toISOString() ?? null,
        updatedAt: binding?.updatedAt.toISOString() ?? null,
        lineOa: {
          isConfigured: Boolean(lineConfig?.isWebhookActive),
          oaBasicId: lineConfig?.oaBasicId ?? null,
          oaDisplayName: lineConfig?.oaDisplayName ?? null,
          oaAddFriendUrl: lineConfig?.oaAddFriendUrl ?? null,
          pushEnabled: Boolean(
            lineConfig?.isWebhookActive && lineConfig?.pushEnabled
          ),
        },
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug } = await context.params;
    const village = await findActiveVillageBySlug(villageSlug);

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此合作里別", {
        status: 404,
        requestId,
      });
    }

    const rawBody = await request.json();
    const parsed = updateBindingSchema.parse(rawBody);

    const existing = await prisma.villageLineBinding.findUnique({
      where: {
        villageId_userId: {
          villageId: village.id,
          userId: user.id,
        },
      },
      select: { id: true },
    });

    if (!existing) {
      return fail("LINE_BINDING_NOT_FOUND", "您尚未綁定此里的 LINE 官方帳號", {
        status: 404,
        requestId,
      });
    }

    const updated = await prisma.villageLineBinding.update({
      where: { id: existing.id },
      data: { isSubscribed: parsed.isSubscribed },
      select: {
        isSubscribed: true,
        boundAt: true,
        updatedAt: true,
      },
    });

    return ok(
      {
        isBound: true,
        isSubscribed: updated.isSubscribed,
        boundAt: updated.boundAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug } = await context.params;
    const village = await findActiveVillageBySlug(villageSlug);

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此合作里別", {
        status: 404,
        requestId,
      });
    }

    await prisma.villageLineBinding.deleteMany({
      where: {
        villageId: village.id,
        userId: user.id,
      },
    });

    return ok({ ok: true }, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
