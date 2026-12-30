import { GlobalRole, VillageAdminRole } from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { VILLAGE_ADMIN_ROLE_LABELS } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const assignAdminSchema = z.object({
  userId: z.string().trim().min(1).max(64).optional(),
  email: z
    .string()
    .trim()
    .email("請輸入有效的電子郵件地址")
    .max(255)
    .transform((v) => v.toLowerCase())
    .optional(),
  displayName: z.string().trim().min(1).max(64).optional(),
  realName: z.string().trim().max(64).optional().nullable(),
  phone: z.string().trim().max(32).optional().nullable(),
  password: z.string().min(8, "新帳號密碼至少需 8 個字元").max(128).optional(),
  tempPassword: z
    .string()
    .min(8, "新帳號臨時密碼至少需 8 個字元")
    .max(128)
    .optional(),
  adminRole: z
    .nativeEnum(VillageAdminRole)
    .optional()
    .default(VillageAdminRole.VILLAGE_CHIEF),
  title: z.string().trim().min(1).max(32).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    await requireSuperAdmin();
    const { villageId } = await context.params;

    const village = await prisma.village.findFirst({
      where: { id: villageId, deletedAt: null },
      select: { id: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別", 404);
    }

    const admins = await prisma.villageAdmin.findMany({
      where: { villageId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        villageId: true,
        userId: true,
        adminRole: true,
        title: true,
        isActive: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            realName: true,
            phone: true,
            role: true,
          },
        },
      },
    });

    return ok(admins, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const superAdmin = await requireSuperAdmin();
    const { villageId } = await context.params;

    const village = await prisma.village.findFirst({
      where: { id: villageId, deletedAt: null },
      select: { id: true, name: true },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別", 404);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = assignAdminSchema.parse(body);

    if (!parsed.userId && !parsed.email) {
      throw new ApiError(
        "VALIDATION_ERROR",
        "請提供現有使用者的 userId 或 email",
        400
      );
    }

    const title =
      parsed.title || VILLAGE_ADMIN_ROLE_LABELS[parsed.adminRole] || "里長";

    const result = await prisma.$transaction(async (tx) => {
      let targetUser: { id: string; email: string | null; displayName: string } | null =
        null;
      let createdNewUser = false;

      if (parsed.userId) {
        targetUser = await tx.user.findFirst({
          where: { id: parsed.userId, isActive: true, deletedAt: null },
          select: { id: true, email: true, displayName: true },
        });
        if (!targetUser) {
          throw new ApiError("USER_NOT_FOUND", "找不到指定的使用者帳號", 404);
        }
      } else if (parsed.email) {
        targetUser = await tx.user.findFirst({
          where: { email: parsed.email, deletedAt: null },
          select: { id: true, email: true, displayName: true },
        });

        if (!targetUser) {
          const rawPassword = parsed.password || parsed.tempPassword;
          if (!rawPassword) {
            throw new ApiError(
              "PASSWORD_REQUIRED",
              "此電子郵件尚未註冊，建立新管理員帳號時必須提供至少 8 碼的密碼",
              400
            );
          }

          const passwordHash = await hashPassword(rawPassword);
          const fallbackName = parsed.email.split("@")[0]?.slice(0, 64) || "里管理員";

          targetUser = await tx.user.create({
            data: {
              role: GlobalRole.RESIDENT,
              email: parsed.email,
              passwordHash,
              displayName: parsed.displayName || fallbackName,
              realName: parsed.realName || null,
              phone: parsed.phone || null,
              homeVillageId: village.id,
            },
            select: { id: true, email: true, displayName: true },
          });
          createdNewUser = true;
        }
      }

      if (!targetUser) {
        throw new ApiError("USER_NOT_FOUND", "無法解析目標使用者", 404);
      }

      const villageAdmin = await tx.villageAdmin.upsert({
        where: {
          villageId_userId: {
            villageId: village.id,
            userId: targetUser.id,
          },
        },
        update: {
          adminRole: parsed.adminRole,
          title,
          isActive: true,
          assignedById: superAdmin.id,
        },
        create: {
          villageId: village.id,
          userId: targetUser.id,
          adminRole: parsed.adminRole,
          title,
          isActive: true,
          assignedById: superAdmin.id,
        },
        select: {
          id: true,
          villageId: true,
          userId: true,
          adminRole: true,
          title: true,
          isActive: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              email: true,
              displayName: true,
              realName: true,
              phone: true,
            },
          },
        },
      });

      await writeAuditLog(
        {
          villageId: village.id,
          actorId: superAdmin.id,
          action: "VILLAGE_ADMIN_ASSIGNED",
          targetType: "VillageAdmin",
          targetId: villageAdmin.id,
          metadata: {
            assignedUserId: targetUser.id,
            adminRole: parsed.adminRole,
            title,
            createdNewUser,
          },
          ipAddress: extractClientIp(request),
          requestId,
        },
        tx
      );

      return villageAdmin;
    });

    return ok({ villageAdmin: result }, { status: 201, requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
