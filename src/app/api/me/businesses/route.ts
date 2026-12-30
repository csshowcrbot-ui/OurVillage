import { BusinessStatus } from "@prisma/client";
import { z } from "zod";
import {
  buildPaginationMeta,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { requireUser } from "@/lib/auth";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
  status: z.nativeEnum(BusinessStatus).optional(),
});

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const url = new URL(request.url);

    const parsed = querySchema.parse({
      page: url.searchParams.get("page") ?? undefined,
      pageSize: url.searchParams.get("pageSize") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });

    const where = {
      ownerId: user.id,
      deletedAt: null,
      ...(parsed.status ? { status: parsed.status } : {}),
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
          name: true,
          category: true,
          description: true,
          address: true,
          phone: true,
          businessHours: true,
          residentOffer: true,
          status: true,
          rejectionReason: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          village: {
            select: {
              id: true,
              slug: true,
              city: true,
              district: true,
              name: true,
            },
          },
          media: {
            where: { deletedAt: null },
            orderBy: { sortOrder: "asc" },
            take: 1,
            select: { id: true, ownerType: true },
          },
        },
      }),
    ]);

    const items = businesses.map((biz) => ({
      ...biz,
      coverUrl: biz.media[0] ? `/api/media/${biz.media[0].id}` : null,
      media: undefined,
    }));

    return ok(items, {
      pagination: buildPaginationMeta(parsed.page, parsed.pageSize, total),
      requestId,
    });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
