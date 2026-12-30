import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const updateMeSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "顯示暱稱不可為空")
    .max(64, "顯示暱稱不可超過 64 個字元")
    .optional(),
  realName: z.string().trim().max(64).nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  homeVillageId: z.string().trim().min(1).max(64).nullable().optional(),
});

async function loadUserProfile(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, isActive: true, deletedAt: null },
    select: {
      id: true,
      role: true,
      email: true,
      displayName: true,
      realName: true,
      phone: true,
      avatarUrl: true,
      homeVillageId: true,
      homeVillage: {
        select: {
          id: true,
          slug: true,
          city: true,
          district: true,
          name: true,
          casePrefix: true,
          isActive: true,
        },
      },
      adminAssignments: {
        where: {
          isActive: true,
          village: { deletedAt: null },
        },
        select: {
          id: true,
          villageId: true,
          adminRole: true,
          title: true,
          village: {
            select: {
              id: true,
              slug: true,
              city: true,
              district: true,
              name: true,
              isActive: true,
            },
          },
        },
      },
      lineBindings: {
        where: { isSubscribed: true },
        select: {
          villageId: true,
          isSubscribed: true,
          boundAt: true,
          village: {
            select: {
              id: true,
              slug: true,
              name: true,
            },
          },
        },
      },
      createdAt: true,
      lastLoginAt: true,
    },
  });

  if (!user) {
    throw new ApiError("UNAUTHORIZED", "找不到使用者帳號或帳號已停用", 401);
  }

  return {
    user: {
      id: user.id,
      role: user.role,
      email: user.email,
      displayName: user.displayName,
      realName: user.realName,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      homeVillageId: user.homeVillageId,
      homeVillage: user.homeVillage,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    },
    managedVillages: user.adminAssignments.map((a) => ({
      id: a.id,
      villageId: a.villageId,
      adminRole: a.adminRole,
      title: a.title,
      village: a.village,
    })),
    lineBindings: user.lineBindings,
  };
}

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  try {
    const currentUser = await requireUser();
    const profile = await loadUserProfile(currentUser.id);
    return ok(profile, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function PATCH(request: Request) {
  const requestId = getRequestId(request);

  try {
    const currentUser = await requireUser();

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });

    const parsed = updateMeSchema.parse(body);

    if (parsed.homeVillageId !== undefined && parsed.homeVillageId !== null) {
      const village = await prisma.village.findFirst({
        where: {
          id: parsed.homeVillageId,
          isActive: true,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (!village) {
        throw new ApiError("VILLAGE_NOT_FOUND", "選擇的里別不存在或尚未啟用", 400);
      }
    }

    await prisma.user.update({
      where: { id: currentUser.id },
      data: {
        ...(parsed.displayName !== undefined
          ? { displayName: parsed.displayName }
          : {}),
        ...(parsed.realName !== undefined
          ? { realName: parsed.realName || null }
          : {}),
        ...(parsed.phone !== undefined ? { phone: parsed.phone || null } : {}),
        ...(parsed.homeVillageId !== undefined
          ? { homeVillageId: parsed.homeVillageId }
          : {}),
      },
    });

    const profile = await loadUserProfile(currentUser.id);
    return ok(profile, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
