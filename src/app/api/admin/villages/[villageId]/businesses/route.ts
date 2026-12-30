import { BusinessCategory, BusinessStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import {
  buildPaginationMeta,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { requireVillageAdmin } from "@/lib/auth";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  status: z.nativeEnum(BusinessStatus).optional(),
  category: z.nativeEnum(BusinessCategory).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ villageId: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageId } = await context.params;
    await requireVillageAdmin(villageId);

    const url = new URL(request.url);
    const parsed = querySchema.parse({
      status: url.searchParams.get("status") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
    });

    const where: Prisma.BusinessWhereInput = {
      villageId,
      deletedAt: null,
      ...(parsed.status ? { status: parsed.status } : {}),
      ...(parsed.category ? { category: parsed.category } : {}),
      ...(parsed.q
        ? {
            OR: [
              { name: { contains: parsed.q, mode: "insensitive" } },
              { description: { contains: parsed.q, mode: "insensitive" } },
              { address: { contains: parsed.q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, businesses] = await Promise.all([
      prisma.business.count({ where }),
      prisma.business.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
        select: {
          id: true,
          villageId: true,
          name: true,
          category: true,
          description: true,
          address: true,
          phone: true,
          lineOfficialUrl: true,
          websiteUrl: true,
          businessHours: true,
          residentOffer: true,
          status: true,
          rejectionReason: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          owner: {
            select: {
              id: true,
              displayName: true,
              realName: true,
              phone: true,
            },
          },
          reviewedBy: {
            select: {
              id: true,
              displayName: true,
            },
          },
          media: {
            where: { deletedAt: null },
            orderBy: [{ ownerType: "asc" }, { sortOrder: "asc" }],
            select: {
              id: true,
              ownerType: true,
              sortOrder: true,
            },
          },
        },
      }),
    ]);

    const items = businesses.map((biz) => ({
      ...biz,
      media: biz.media.map((m) => ({
        id: m.id,
        url: `/api/media/${m.id}`,
        ownerType: m.ownerType,
        sortOrder: m.sortOrder,
      })),
    }));

    return ok(items, {
      pagination: buildPaginationMeta(parsed.page, parsed.pageSize, total),
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
