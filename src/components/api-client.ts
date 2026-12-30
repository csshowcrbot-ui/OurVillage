"use client";

import type {
  BusinessCategory,
  BusinessStatus,
  GlobalRole,
  IssueCategory,
  IssueStatus,
  VillageAdminRole,
} from "@prisma/client";

export interface ApiPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  pagination?: ApiPagination;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface VillageSummary {
  id: string;
  slug: string;
  city: string;
  district: string;
  name: string;
  casePrefix: string;
  description?: string | null;
  officeAddress?: string | null;
  officePhone?: string | null;
  isActive: boolean;
  lineOa?: {
    isConfigured?: boolean;
    isEnabled?: boolean;
    oaBasicId?: string | null;
    oaDisplayName?: string | null;
    oaAddFriendUrl?: string | null;
    pushEnabled?: boolean;
  } | null;
  _count?: {
    issues?: number;
    businesses?: number;
    admins?: number;
  };
}

export interface ManagedVillageInfo {
  villageId: string;
  villageSlug: string;
  villageName: string;
  city?: string;
  district?: string;
  adminRole: VillageAdminRole;
  title?: string;
}

export interface UserProfile {
  id: string;
  role: GlobalRole;
  email: string | null;
  displayName: string;
  realName: string | null;
  phone: string | null;
  avatarUrl: string | null;
  homeVillageId: string | null;
  homeVillage?: VillageSummary | null;
}

export interface MePayload {
  user: UserProfile;
  managedVillages: ManagedVillageInfo[];
  lineBindings?: Array<{
    villageId: string;
    villageSlug?: string;
    villageName?: string;
    isSubscribed: boolean;
    boundAt: string;
  }>;
}

export interface MediaItem {
  id: string;
  url: string;
  ownerType?: string;
  width?: number | null;
  height?: number | null;
}

export interface IssueListItem {
  id: string;
  caseNumber: string;
  villageId: string;
  villageSlug?: string;
  villageName?: string;
  category: IssueCategory;
  status: IssueStatus;
  title: string;
  description?: string;
  locationText: string;
  isPublic: boolean;
  upvoteCount: number;
  commentCount: number;
  thumbnailUrl?: string | null;
  reporterDisplayName?: string;
  reporter?: {
    displayName?: string;
    realName?: string | null;
    phone?: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface IssueStatusLogItem {
  id: string;
  fromStatus: IssueStatus | null;
  toStatus: IssueStatus;
  replyContent: string | null;
  internalNote?: string | null;
  actorName?: string;
  actor?: {
    displayName?: string;
    role?: string;
  };
  media?: MediaItem[];
  createdAt: string;
}

export interface IssueCommentItem {
  id: string;
  content: string;
  isAdminReply: boolean;
  authorName?: string;
  author?: {
    displayName?: string;
  };
  createdAt: string;
}

export interface IssueDetailData {
  issue: IssueListItem & {
    description: string;
    latitude?: number | string | null;
    longitude?: number | string | null;
    resolvedAt?: string | null;
    reporterRealName?: string | null;
    reporterPhone?: string | null;
    canManage?: boolean;
    isReporter?: boolean;
  };
  media: MediaItem[];
  statusLogs: IssueStatusLogItem[];
  comments: IssueCommentItem[];
  hasUpvoted: boolean;
  village?: VillageSummary;
}

export interface BusinessItem {
  id: string;
  villageId: string;
  villageSlug?: string;
  villageName?: string;
  ownerId?: string;
  name: string;
  category: BusinessCategory;
  description: string;
  address: string;
  phone: string | null;
  lineOfficialUrl: string | null;
  websiteUrl: string | null;
  businessHours: string | null;
  residentOffer: string | null;
  status: BusinessStatus;
  rejectionReason?: string | null;
  reviewNote?: string | null;
  thumbnailUrl?: string | null;
  coverUrl?: string | null;
  media?: MediaItem[];
  owner?: {
    id?: string;
    displayName?: string;
  };
  isOwner?: boolean;
  canEdit?: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function apiFetch<T>(
  url: string,
  init?: RequestInit
): Promise<ApiResult<T>> {
  try {
    const isFormData = init?.body instanceof FormData;
    const headers = new Headers(init?.headers);
    if (!isFormData && init?.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await fetch(url, {
      ...init,
      headers,
      credentials: "same-origin",
    });

    const contentType = res.headers.get("content-type") ?? "";
    const json = contentType.includes("application/json")
      ? await res.json()
      : null;

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: {
          code: json?.error?.code ?? `HTTP_${res.status}`,
          message:
            json?.error?.message ??
            (res.status === 401
              ? "請先登入後再操作"
              : res.status === 403
              ? "您沒有權限執行此操作"
              : res.status === 404
              ? "查無此資料或無瀏覽權限"
              : "系統忙碌中，請稍後再試"),
          details: json?.error?.details ?? null,
        },
      };
    }

    const data = json && "data" in json ? json.data : json;
    const pagination = json?.pagination ?? json?.meta?.pagination ?? undefined;

    return {
      ok: true,
      status: res.status,
      data: data as T,
      pagination,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: {
        code: "NETWORK_ERROR",
        message: "無法連線至伺服器，請檢查網路後重試",
      },
    };
  }
}

export function formatDateTimeTW(iso?: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("zh-TW", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return iso;
  }
}

export function formatDateTW(iso?: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("zh-TW", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  } catch {
    return iso;
  }
}

/**
 * 剪貼簿複製（含 LINE WebView 降級備援）
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 降級執行
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

const LAST_VILLAGE_KEY = "ourvillage-last-village";

export interface StoredVillageRef {
  slug: string;
  city: string;
  district: string;
  name: string;
}

export function saveLastVisitedVillage(village: StoredVillageRef): void {
  try {
    window.localStorage.setItem(LAST_VILLAGE_KEY, JSON.stringify(village));
  } catch {
    // ignore storage errors
  }
}

export function getLastVisitedVillage(): StoredVillageRef | null {
  try {
    const raw = window.localStorage.getItem(LAST_VILLAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredVillageRef;
    if (parsed?.slug && parsed?.name) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
