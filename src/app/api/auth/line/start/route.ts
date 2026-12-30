import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getRequestId, handleApiError } from "@/lib/api-response";
import {
  LINE_OAUTH_STATE_COOKIE,
  buildLineLoginAuthorizeUrl,
  validateSafeRedirect,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const requestId = getRequestId(request);

  try {
    const url = new URL(request.url);
    const safeRedirect = validateSafeRedirect(
      url.searchParams.get("redirect"),
      "/"
    );

    const state = crypto.randomBytes(24).toString("base64url");
    const nonce = crypto.randomBytes(24).toString("base64url");

    const authorizeUrl = buildLineLoginAuthorizeUrl({ state, nonce });

    const cookieStore = await cookies();
    cookieStore.set(
      LINE_OAUTH_STATE_COOKIE,
      JSON.stringify({ state, nonce, redirect: safeRedirect }),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 10, // 10 minutes
      }
    );

    const response = NextResponse.redirect(authorizeUrl, { status: 302 });
    response.headers.set("X-Request-Id", requestId);
    return response;
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
