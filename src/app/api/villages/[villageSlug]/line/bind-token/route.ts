import type { NextRequest } from "next/server";
import { fail, getRequestId, handleApiError, ok } from "@/lib/api-response";
import { requireUser } from "@/lib/auth";
import { createLineBindToken } from "@/lib/line/binding";
import { prisma } from "@/lib/prisma";

const BIND_TOKEN_WINDOW_MS = 10 * 60 * 1000; // 10 分鐘
const BIND_TOKEN_MAX_REQUESTS = 5;
const rateLimitBuckets = new Map<string, number[]>();

function checkBindTokenRateLimit(key: string): boolean {
  const now = Date.now();
  const existing = rateLimitBuckets.get(key) ?? [];
  const valid = existing.filter((ts) => now - ts < BIND_TOKEN_WINDOW_MS);

  if (valid.length >= BIND_TOKEN_MAX_REQUESTS) {
    rateLimitBuckets.set(key, valid);
    return false;
  }

  valid.push(now);
  rateLimitBuckets.set(key, valid);
  return true;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ villageSlug: string }> }
) {
  const requestId = getRequestId(request);

  try {
    const user = await requireUser();
    const { villageSlug } = await context.params;

    const village = await prisma.village.findFirst({
      where: {
        slug: villageSlug,
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!village) {
      return fail("VILLAGE_NOT_FOUND", "找不到此合作里別", {
        status: 404,
        requestId,
      });
    }

    const rateKey = `${user.id}:${village.id}`;
    if (!checkBindTokenRateLimit(rateKey)) {
      return fail(
        "RATE_LIMIT_EXCEEDED",
        "產生綁定碼次數過於頻繁，請於 10 分鐘後再試",
        {
          status: 429,
          requestId,
        }
      );
    }

    const result = await createLineBindToken({
      villageId: village.id,
      userId: user.id,
    });

    return ok(
      {
        code: result.code,
        expiresAt: result.expiresAt.toISOString(),
        deepLink: result.deepLink,
        oaBasicId: result.oaBasicId,
        oaAddFriendUrl: result.oaAddFriendUrl,
      },
      { status: 201, requestId }
    );
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
