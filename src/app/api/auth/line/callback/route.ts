import { GlobalRole } from "@prisma/client";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getRequestId } from "@/lib/api-response";
import { extractClientIp, writeAuditLog } from "@/lib/audit";
import {
  LINE_OAUTH_STATE_COOKIE,
  exchangeLineLoginCode,
  fetchLineLoginProfile,
  setSessionCookie,
  validateSafeRedirect,
  verifyLineLoginIdToken,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

interface StoredOAuthState {
  state: string;
  nonce: string;
  redirect?: string;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function buildAppRedirect(path: string, request: Request): NextResponse {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  const target = new URL(path, baseUrl);
  return NextResponse.redirect(target, { status: 302 });
}

export async function GET(request: Request) {
  const requestId = getRequestId(request);
  const cookieStore = await cookies();

  const rawCookie = cookieStore.get(LINE_OAUTH_STATE_COOKIE)?.value;
  // 一次性使用：無論成功或失敗都立即清除 state cookie
  cookieStore.set(LINE_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  try {
    const url = new URL(request.url);
    const errorParam = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");

    if (errorParam || !code || !state || !rawCookie) {
      return buildAppRedirect("/login?error=line_auth_cancelled", request);
    }

    let stored: StoredOAuthState;
    try {
      stored = JSON.parse(rawCookie) as StoredOAuthState;
    } catch {
      return buildAppRedirect("/login?error=line_state_invalid", request);
    }

    if (
      !stored.state ||
      !stored.nonce ||
      !safeEqual(state, stored.state)
    ) {
      return buildAppRedirect("/login?error=line_state_mismatch", request);
    }

    const tokenRes = await exchangeLineLoginCode({ code });

    let lineUserId: string;
    let displayName: string;
    let avatarUrl: string | null = null;

    if (tokenRes.id_token) {
      const verified = await verifyLineLoginIdToken({
        idToken: tokenRes.id_token,
        nonce: stored.nonce,
      });
      lineUserId = verified.sub;
      displayName = verified.name?.trim() || "";
      avatarUrl = verified.picture ?? null;

      if (!displayName && tokenRes.access_token) {
        const profile = await fetchLineLoginProfile(tokenRes.access_token);
        displayName = profile.displayName?.trim() || "熱心里民";
        avatarUrl = avatarUrl ?? profile.pictureUrl ?? null;
      }
    } else {
      const profile = await fetchLineLoginProfile(tokenRes.access_token);
      lineUserId = profile.userId;
      displayName = profile.displayName?.trim() || "熱心里民";
      avatarUrl = profile.pictureUrl ?? null;
    }

    if (!displayName) {
      displayName = "熱心里民";
    }

    const existingUser = await prisma.user.findUnique({
      where: { lineLoginUserId: lineUserId },
      select: {
        id: true,
        role: true,
        isActive: true,
        deletedAt: true,
        homeVillageId: true,
      },
    });

    let userId: string;
    let userRole: GlobalRole;
    let isFirstLogin = false;
    let homeVillageId: string | null = null;

    if (existingUser) {
      if (!existingUser.isActive || existingUser.deletedAt) {
        return buildAppRedirect("/login?error=account_disabled", request);
      }

      await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          lastLoginAt: new Date(),
          ...(avatarUrl ? { avatarUrl } : {}),
        },
      });

      userId = existingUser.id;
      userRole = existingUser.role;
      homeVillageId = existingUser.homeVillageId;
    } else {
      const created = await prisma.user.create({
        data: {
          role: GlobalRole.RESIDENT,
          lineLoginUserId: lineUserId,
          displayName: displayName.slice(0, 64),
          avatarUrl: avatarUrl?.slice(0, 512) ?? null,
          lastLoginAt: new Date(),
        },
        select: {
          id: true,
          role: true,
          homeVillageId: true,
        },
      });

      userId = created.id;
      userRole = created.role;
      homeVillageId = created.homeVillageId;
      isFirstLogin = true;
    }

    await setSessionCookie(userId, userRole);

    await writeAuditLog({
      actorId: userId,
      villageId: homeVillageId,
      action: isFirstLogin ? "USER_REGISTERED_LINE" : "USER_LOGGED_IN_LINE",
      targetType: "User",
      targetId: userId,
      metadata: { provider: "line_login" },
      ipAddress: extractClientIp(request),
      requestId,
    });

    const safeRedirect = validateSafeRedirect(stored.redirect, "/");
    if (isFirstLogin || !homeVillageId) {
      const onboardingPath =
        safeRedirect && safeRedirect !== "/"
          ? `/onboarding?redirect=${encodeURIComponent(safeRedirect)}`
          : "/onboarding";
      return buildAppRedirect(onboardingPath, request);
    }

    return buildAppRedirect(safeRedirect, request);
  } catch (error) {
    console.error("[LINE_CALLBACK_ERROR]", { requestId, error });
    return buildAppRedirect("/login?error=line_auth_failed", request);
  }
}
