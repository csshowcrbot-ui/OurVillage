import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { setSessionCookie, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email("請輸入有效的電子郵件地址")
    .max(255)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(1, "請輸入密碼").max(128),
});

export async function POST(request: Request) {
  const requestId = getRequestId(request);

  try {
    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });

    const parsed = loginSchema.parse(body);

    const user = await prisma.user.findFirst({
      where: {
        email: parsed.email,
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        role: true,
        email: true,
        passwordHash: true,
        displayName: true,
        realName: true,
        phone: true,
        avatarUrl: true,
        homeVillageId: true,
        adminAssignments: {
          where: { isActive: true },
          select: {
            villageId: true,
            adminRole: true,
            title: true,
          },
        },
      },
    });

    if (!user || !user.passwordHash) {
      throw new ApiError("INVALID_CREDENTIALS", "帳號或密碼錯誤", 401);
    }

    const isValid = await verifyPassword(parsed.password, user.passwordHash);
    if (!isValid) {
      throw new ApiError("INVALID_CREDENTIALS", "帳號或密碼錯誤", 401);
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await setSessionCookie(user.id, user.role);

    await writeAuditLog({
      actorId: user.id,
      villageId: user.homeVillageId,
      action: "USER_LOGGED_IN",
      targetType: "User",
      targetId: user.id,
      metadata: { provider: "email" },
      ipAddress: extractClientIp(request),
      requestId,
    });

    return ok(
      {
        user: {
          id: user.id,
          role: user.role,
          email: user.email,
          displayName: user.displayName,
          realName: user.realName,
          phone: user.phone,
          avatarUrl: user.avatarUrl,
          homeVillageId: user.homeVillageId,
          managedVillages: user.adminAssignments,
        },
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
