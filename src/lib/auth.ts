import { GlobalRole, VillageAdminRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { ApiError } from "./api-response";
import { prisma } from "./prisma";

export const SESSION_COOKIE_NAME = "ov_session";
export const LINE_OAUTH_STATE_COOKIE = "ov_line_oauth";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

const BCRYPT_ROUNDS = 12;

export interface SessionPayload {
  sub: string;
  role: GlobalRole;
}

export interface ManagedVillageInfo {
  villageId: string;
  adminRole: VillageAdminRole;
  title: string;
}

export interface SessionUser {
  id: string;
  role: GlobalRole;
  email: string | null;
  displayName: string;
  realName: string | null;
  phone: string | null;
  avatarUrl: string | null;
  homeVillageId: string | null;
  managedVillages: ManagedVillageInfo[];
}

function getAuthSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error(
      "Missing or too short AUTH_SECRET environment variable (minimum 16 characters, recommended 32+ bytes)."
    );
  }
  return new TextEncoder().encode(secret);
}

// ==========================================
// 密碼雜湊（bcryptjs）
// ==========================================

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// ==========================================
// JWT Session Cookie（jose）
// ==========================================

export async function signSessionToken(
  payload: SessionPayload
): Promise<string> {
  return new SignJWT({ role: payload.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getAuthSecretKey());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthSecretKey(), {
      algorithms: ["HS256"],
    });

    if (
      typeof payload.sub !== "string" ||
      (payload.role !== GlobalRole.SUPER_ADMIN &&
        payload.role !== GlobalRole.RESIDENT)
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export function buildSessionCookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export async function setSessionCookie(
  userId: string,
  role: GlobalRole
): Promise<void> {
  const token = await signSessionToken({ sub: userId, role });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
}

// ==========================================
// RBAC 與多租戶權限檢查 Helpers
// ==========================================

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const payload = await verifySessionToken(token);
  if (!payload) {
    return null;
  }

  const user = await prisma.user.findFirst({
    where: {
      id: payload.sub,
      isActive: true,
      deletedAt: null,
    },
    select: {
      id: true,
      role: true,
      email: true,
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

  if (!user) {
    return null;
  }

  return {
    id: user.id,
    role: user.role,
    email: user.email,
    displayName: user.displayName,
    realName: user.realName,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    homeVillageId: user.homeVillageId,
    managedVillages: user.adminAssignments,
  };
}

export function isVillageAdminFor(
  user: SessionUser | null | undefined,
  villageId: string
): boolean {
  if (!user) return false;
  if (user.role === GlobalRole.SUPER_ADMIN) return true;
  return user.managedVillages.some((v) => v.villageId === villageId);
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new ApiError("UNAUTHORIZED", "請先登入後再進行操作", 401);
  }
  return user;
}

export async function requireVillageAdmin(
  villageId: string
): Promise<SessionUser> {
  const user = await requireUser();
  if (!isVillageAdminFor(user, villageId)) {
    throw new ApiError(
      "FORBIDDEN_TENANT_ACCESS",
      "您沒有權限管理此里別的資源",
      403
    );
  }
  return user;
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== GlobalRole.SUPER_ADMIN) {
    throw new ApiError(
      "FORBIDDEN",
      "此功能僅限平台總管理員使用",
      403
    );
  }
  return user;
}

// ==========================================
// LINE Login OAuth 輔助函式
// ==========================================

export function validateSafeRedirect(
  redirect: string | null | undefined,
  fallback = "/"
): string {
  if (!redirect) return fallback;
  const trimmed = redirect.trim();
  // 僅允許單一斜線開頭的站內相對路徑，防止 //evil.com 或 https://evil.com Open Redirect
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return fallback;
  }
  return trimmed;
}

export function getLineLoginConfig(): {
  channelId: string;
  channelSecret: string;
  callbackUrl: string;
} {
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID?.trim();
  const channelSecret = process.env.LINE_LOGIN_CHANNEL_SECRET?.trim();
  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000"
  ).replace(/\/+$/, "");

  if (!channelId || !channelSecret) {
    throw new ApiError(
      "LINE_LOGIN_NOT_CONFIGURED",
      "系統尚未設定 LINE Login 登入通道",
      503
    );
  }

  return {
    channelId,
    channelSecret,
    callbackUrl: `${appUrl}/api/auth/line/callback`,
  };
}

export function buildLineLoginAuthorizeUrl(params: {
  state: string;
  nonce: string;
  redirectUri?: string;
}): string {
  const { channelId, callbackUrl } = getLineLoginConfig();
  const url = new URL("https://access.line.me/oauth2/v2.1/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", channelId);
  url.searchParams.set("redirect_uri", params.redirectUri ?? callbackUrl);
  url.searchParams.set("state", params.state);
  url.searchParams.set("scope", "profile openid");
  url.searchParams.set("nonce", params.nonce);
  return url.toString();
}

export interface LineTokenResponse {
  access_token: string;
  token_type: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  id_token?: string;
}

export async function exchangeLineLoginCode(params: {
  code: string;
  redirectUri?: string;
}): Promise<LineTokenResponse> {
  const { channelId, channelSecret, callbackUrl } = getLineLoginConfig();

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri ?? callbackUrl,
    client_id: channelId,
    client_secret: channelSecret,
  });

  const res = await fetch("https://api.line.me/oauth2/v2.1/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new ApiError("LINE_TOKEN_EXCHANGE_FAILED", "LINE 登入驗證失敗", 401);
  }

  return (await res.json()) as LineTokenResponse;
}

export interface LineVerifiedIdToken {
  sub: string;
  name?: string;
  picture?: string;
  nonce?: string;
}

export async function verifyLineLoginIdToken(params: {
  idToken: string;
  nonce: string;
}): Promise<LineVerifiedIdToken> {
  const { channelId } = getLineLoginConfig();

  const body = new URLSearchParams({
    id_token: params.idToken,
    client_id: channelId,
    nonce: params.nonce,
  });

  const res = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new ApiError("LINE_ID_TOKEN_INVALID", "LINE 身分驗證失敗", 401);
  }

  const data = (await res.json()) as LineVerifiedIdToken;
  if (!data.sub) {
    throw new ApiError("LINE_ID_TOKEN_INVALID", "無法取得 LINE 使用者識別碼", 401);
  }

  return data;
}

export interface LineProfileResponse {
  userId: string;
  displayName: string;
  pictureUrl?: string;
}

export async function fetchLineLoginProfile(
  accessToken: string
): Promise<LineProfileResponse> {
  const res = await fetch("https://api.line.me/v2/profile", {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new ApiError("LINE_PROFILE_FETCH_FAILED", "無法讀取 LINE 個人資料", 401);
  }

  return (await res.json()) as LineProfileResponse;
}
