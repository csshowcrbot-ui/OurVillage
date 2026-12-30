import { GlobalRole } from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { hashPassword, setSessionCookie } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const registerSchema = z.object({
  email: z
    .string()
    .trim()
    .email("請輸入有效的電子郵件地址")
    .max(255)
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(8, "密碼長度至少需要 8 個字元")
    .max(128, "密碼長度不可超過 128 個字元")
    .refine(
      (val) => /[a-zA-Z]/.test(val) && /\d/.test(val),
      "密碼必須同時包含英文字母與數字"
    ),
  displayName: z
    .string()
    .trim()
    .min(1, "請輸入顯示暱稱")
    .max(64, "顯示暱稱不可超過 64 個字元"),
  realName: z.string().trim().max(64).optional().nullable(),
  phone: z.string().trim().max(32).optional().nullable(),
  homeVillageId: z.string().trim().min(1).max(64).optional().nullable(),
});

export async function POST(request: Request) {
  const requestId = getRequestId(request);

  try {
    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });

    const parsed = registerSchema.parse(body);

    if (parsed.homeVillageId) {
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

    const existing = await prisma.user.findUnique({
      where: { email: parsed.email },
      select: { id: true },
    });

    if (existing) {
      // 防枚舉：避免明確區分帳號狀態，回傳統一註冊失敗提示
      throw new ApiError(
        "REGISTRATION_FAILED",
        "無法使用此電子郵件完成註冊，請確認輸入資料或直接登入",
        409
      );
    }

    const passwordHash = await hashPassword(parsed.password);

    const user = await prisma.user.create({
      data: {
        role: GlobalRole.RESIDENT,
        email: parsed.email,
        passwordHash,
        displayName: parsed.displayName,
        realName: parsed.realName || null,
        phone: parsed.phone || null,
        homeVillageId: parsed.homeVillageId || null,
        lastLoginAt: new Date(),
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        realName: true,
        phone: true,
        role: true,
        homeVillageId: true,
        createdAt: true,
      },
    });

    await setSessionCookie(user.id, user.role);

    await writeAuditLog({
      actorId: user.id,
      villageId: user.homeVillageId,
      action: "USER_REGISTERED",
      targetType: "User",
      targetId: user.id,
      metadata: { provider: "email" },
      ipAddress: extractClientIp(request),
      requestId,
    });

    return ok({ user }, { status: 201, requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
