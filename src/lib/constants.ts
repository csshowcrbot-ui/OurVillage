import type {
  BusinessCategory,
  BusinessStatus,
  GlobalRole,
  IssueCategory,
  IssueStatus,
  VillageAdminRole,
} from "@prisma/client";

export interface StatusMeta {
  label: string;
  shortLabel: string;
  icon: string;
  badgeClass: string;
  bgHex: string;
  textHex: string;
  borderHex: string;
}

export interface CategoryMeta {
  label: string;
  icon: string;
}

/**
 * 案件處理狀態對照（高對比色塊 + 圖示 + 白話中文）
 */
export const ISSUE_STATUS_META: Record<IssueStatus, StatusMeta> = {
  PENDING: {
    label: "待受理",
    shortLabel: "待受理",
    icon: "Clock",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-500",
    bgHex: "#FEF3C7",
    textHex: "#92400E",
    borderHex: "#F59E0B",
  },
  IN_PROGRESS: {
    label: "處理中",
    shortLabel: "處理中",
    icon: "Wrench",
    badgeClass: "bg-blue-100 text-blue-900 border-blue-500",
    bgHex: "#DBEAFE",
    textHex: "#1E40AF",
    borderHex: "#3B82F6",
  },
  REFERRED: {
    label: "已轉介相關單位",
    shortLabel: "已轉介",
    icon: "Forward",
    badgeClass: "bg-violet-100 text-violet-900 border-violet-500",
    bgHex: "#EDE9FE",
    textHex: "#5B21B6",
    borderHex: "#8B5CF6",
  },
  RESOLVED: {
    label: "已結案",
    shortLabel: "已結案",
    icon: "CheckCircle2",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-500",
    bgHex: "#D1FAE5",
    textHex: "#065F46",
    borderHex: "#10B981",
  },
};

/**
 * 問題通報分類對照
 */
export const ISSUE_CATEGORY_META: Record<IssueCategory, CategoryMeta> = {
  ROAD_TRAFFIC: { label: "道路交通", icon: "Car" },
  STREETLIGHT: { label: "路燈照明", icon: "Lightbulb" },
  SANITATION: { label: "環境清潔", icon: "Sparkles" },
  DRAINAGE: { label: "排水溝渠", icon: "Droplets" },
  PARK_FACILITY: { label: "公園設施", icon: "Trees" },
  SAFETY_ORDER: { label: "治安秩序", icon: "ShieldAlert" },
  ANIMAL_CARE: { label: "動保防疫", icon: "PawPrint" },
  OTHER: { label: "其他建議", icon: "MessageSquare" },
};

/**
 * 商家審核狀態對照
 */
export const BUSINESS_STATUS_META: Record<BusinessStatus, StatusMeta> = {
  PENDING_REVIEW: {
    label: "審核中",
    shortLabel: "審核中",
    icon: "Hourglass",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-500",
    bgHex: "#FEF3C7",
    textHex: "#92400E",
    borderHex: "#F59E0B",
  },
  APPROVED: {
    label: "已上架",
    shortLabel: "已上架",
    icon: "Store",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-500",
    bgHex: "#D1FAE5",
    textHex: "#065F46",
    borderHex: "#10B981",
  },
  REJECTED: {
    label: "需修改（已退回）",
    shortLabel: "已退回",
    icon: "AlertCircle",
    badgeClass: "bg-red-100 text-red-900 border-red-500",
    bgHex: "#FEE2E2",
    textHex: "#991B1B",
    borderHex: "#EF4444",
  },
  ARCHIVED: {
    label: "已下架",
    shortLabel: "已下架",
    icon: "Archive",
    badgeClass: "bg-gray-100 text-gray-700 border-gray-400",
    bgHex: "#F3F4F6",
    textHex: "#4B5563",
    borderHex: "#9CA3AF",
  },
};

/**
 * 商家分類對照
 */
export const BUSINESS_CATEGORY_META: Record<BusinessCategory, CategoryMeta> = {
  FOOD_DRINK: { label: "餐飲美食", icon: "Utensils" },
  RETAIL: { label: "生活零售", icon: "ShoppingBag" },
  REPAIR_HOME: { label: "水電修繕", icon: "Wrench" },
  BEAUTY_HEALTH: { label: "美容保健", icon: "HeartHandshake" },
  EDUCATION_STUDIO: { label: "才藝工作室", icon: "Palette" },
  PROFESSIONAL_SERVICE: { label: "專業服務", icon: "Briefcase" },
  OTHER: { label: "其他服務", icon: "Store" },
};

export const GLOBAL_ROLE_LABELS: Record<GlobalRole, string> = {
  SUPER_ADMIN: "平台總管理員",
  RESIDENT: "里民",
};

export const VILLAGE_ADMIN_ROLE_LABELS: Record<VillageAdminRole, string> = {
  VILLAGE_CHIEF: "里長",
  VILLAGE_STAFF: "里幹事",
};

// 共用驗證與業務上限常數
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ISSUE_IMAGES = 5;
export const MAX_RESOLUTION_IMAGES = 5;
export const MAX_BUSINESS_IMAGES = 5;

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

export const LINE_BIND_TOKEN_TTL_MINUTES = 10;
export const DEFAULT_MONTHLY_PUSH_QUOTA = 200;

export const CASE_NUMBER_REGEX = /^[A-Z0-9]{2,8}-\d{8}-\d{3,6}$/;
export const VILLAGE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const CASE_PREFIX_REGEX = /^[A-Z0-9]{2,8}$/;
