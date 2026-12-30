import { Prisma } from "@prisma/client";
import { getRequestId, handleApiError, ok } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  try {
    const url = new URL(request.url);
    const cityParam =
      url.searchParams.get("city")?.trim() ||
      url.searchParams.get("county")?.trim() ||
      "";
    const districtParam = url.searchParams.get("district")?.trim() || "";
    const qParam = url.searchParams.get("q")?.trim() || "";

    const where: Prisma.VillageWhereInput = {
      isActive: true,
      deletedAt: null,
      ...(cityParam ? { city: cityParam } : {}),
      ...(districtParam ? { district: districtParam } : {}),
      ...(qParam
        ? {
            OR: [
              { name: { contains: qParam, mode: "insensitive" } },
              { district: { contains: qParam, mode: "insensitive" } },
              { city: { contains: qParam, mode: "insensitive" } },
              { slug: { contains: qParam, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const villages = await prisma.village.findMany({
      where,
      orderBy: [{ city: "asc" }, { district: "asc" }, { name: "asc" }],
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
      },
    });

    return ok(villages, { requestId });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
