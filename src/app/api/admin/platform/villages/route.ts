import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  ApiError,
  buildPaginationMeta,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import { requireSuperAdmin } from "@/lib/auth";
import {
  CASE_PREFIX_REGEX,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  VILLAGE_SLUG_REGEX,
} from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

const createVillageSchema = z.object({
  city: z.string().trim().min(1, "請輸入縣市").max(32),
  district: z.string().trim().min(1, "請輸入行政區").max(32),
  name: z.string().trim().min(1, "請輸入里別名稱").max(32),
  slug: z
    .string()
    .trim()
    .min(2, "網址代碼至少 2 字元")
    .max(80)
    .transform((v) => v.toLowerCase())
    .refine(
      (v) => VILLAGE_SLUG_REGEX.test(v),
      "網址代碼僅允許小寫英數字與連字號（例如：daan-longan）"
    ),
  casePrefix: z
    .string()
    .trim()
    .min(2, "案號前綴至少 2 碼")
    .max(8, "案號前綴最多 8 碼")
    .transform((v) => v.toUpperCase())
    .refine(
      (v) => CASE_PREFIX_REGEX.test(v),
      "案號前綴僅允許 2~8 碼大寫英數字（例如：TPDA01）"
    ),
  description: z.string().trim().max(2000).optional().nullable(),
  officeAddress: z.string().trim().max(255).optional().nullable(),
  officePhone: z.string().trim().max(32).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  try {
    await requireSuperAdmin();

    const url = new URL(request.url);
    const parsed = listQuerySchema.parse({
      q: url.searchParams.get("q") ?? undefined,
      isActive: url.searchParams.get("isActive") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });

    const where: Prisma.VillageWhereInput = {
      deletedAt: null,
      ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
      ...(parsed.q
        ? {
            OR: [
              { name: { contains: parsed.q, mode: "insensitive" } },
              { district: { contains: parsed.q, mode: "insensitive" } },
              { city: { contains: parsed.q, mode: "insensitive" } },
              { slug: { contains: parsed.q, mode: "insensitive" } },
              { casePrefix: { contains: parsed.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, villages] = await Promise.all([
      prisma.village.count({ where }),
      prisma.village.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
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
          createdAt: true,
          updatedAt: true,
          lineConfig: {
            select: {
              oaBasicId: true,
              oaDisplayName: true,
              isWebhookActive: true,
              pushEnabled: true,
              lastVerifiedAt: true,
            },
          },
          _count: {
            select: {
              admins: { where: { isActive: true } },
              issues: { where: { deletedAt: null } },
              businesses: { where: { deletedAt: null } },
            },
          },
        },
      }),
    ]);

    return ok(villages, {
      pagination: buildPaginationMeta(parsed.page, parsed.pageSize, total),
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}

export async function POST(request: Request) {
  const requestId = getRequestId(request);

  try {
    const superAdmin = await requireSuperAdmin();

    const body = await request.json().catch(() => {
      throw new ApiError("INVALID_JSON", "請求內容格式錯誤", 400);
    });
    const parsed = createVillageSchema.parse(body);

    const existing = await prisma.village.findFirst({
      where: {
        OR: [
          { slug: parsed.slug },
          { casePrefix: parsed.casePrefix },
          {
            city: parsed.city,
            district: parsed.district,
            name: parsed.name,
          },
        ],
      },
      select: { slug: true, casePrefix: true, city: true, district: true, name: true },
    });

    if (existing) {
      if (existing.slug === parsed.slug) {
        throw new ApiError("DUPLICATE_SLUG", "此里別網址代碼（slug）已被使用", 409);
      }
      if (existing.casePrefix === parsed.casePrefix) {
        throw new ApiError("DUPLICATE_CASE_PREFIX", "此案號前綴（casePrefix）已被使用", 409);
      }
      throw new ApiError("DUPLICATE_VILLAGE", "該縣市行政區已存在相同里別", 409);
    }

    const village = await prisma.$transaction(async (tx) => {
      const created = await tx.village.create({
        data: {
          city: parsed.city,
          district: parsed.district,
          name: parsed.name,
          slug: parsed.slug,
          casePrefix: parsed.casePrefix,
          description: parsed.description || null,
          officeAddress: parsed.officeAddress || null,
          officePhone: parsed.officePhone || null,
          isActive: parsed.isActive,
          createdById: superAdmin.id,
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
          createdAt: true,
        },
      });

      await writeAuditLog(
        {
          villageId: created.id,
          actorId: superAdmin.id,
          action: "VILLAGE_CREATED",
          targetType: "Village",
          targetId: created.id,
          metadata: {
            slug: created.slug,
            casePrefix: created.casePrefix,
            fullName: `${created.city}${created.district}${created.name}`,
          },
          ipAddress: extractClientIp(request),
          requestId,
        },
        tx
      );

      return created;
    });

    return ok({ village }, { status: 201, requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
