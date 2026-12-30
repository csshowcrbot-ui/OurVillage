import {
  ApiError,
  getRequestId,
  handleApiError,
  ok,
} from "@/lib/api-response";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const { villageSlug } = await context.params;

    const village = await prisma.village.findFirst({
      where: {
        slug: villageSlug,
        isActive: true,
        deletedAt: null,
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
        // 僅選取非敏感公開欄位，絕不讀取 channelSecretEnc / channelAccessTokenEnc / tokenLast4
        lineConfig: {
          select: {
            oaBasicId: true,
            oaDisplayName: true,
            oaAddFriendUrl: true,
            isWebhookActive: true,
            pushEnabled: true,
          },
        },
      },
    });

    if (!village) {
      throw new ApiError("VILLAGE_NOT_FOUND", "找不到此合作里別或尚未啟用", 404);
    }

    const lineOa = {
      isConfigured: Boolean(village.lineConfig && village.lineConfig.isWebhookActive),
      oaBasicId: village.lineConfig?.oaBasicId ?? null,
      oaDisplayName: village.lineConfig?.oaDisplayName ?? null,
      oaAddFriendUrl: village.lineConfig?.oaAddFriendUrl ?? null,
      pushEnabled: Boolean(village.lineConfig?.pushEnabled),
    };

    return ok(
      {
        id: village.id,
        slug: village.slug,
        city: village.city,
        district: village.district,
        name: village.name,
        casePrefix: village.casePrefix,
        description: village.description,
        officeAddress: village.officeAddress,
        officePhone: village.officePhone,
        isActive: village.isActive,
        lineOa,
      },
      { requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
