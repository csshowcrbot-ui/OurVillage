"use client";

import React from "react";
import type { BusinessStatus, IssueStatus } from "@prisma/client";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Clock,
  Forward,
  Hourglass,
  Lock,
  Store,
  Wrench,
} from "lucide-react";
import { BUSINESS_STATUS_META, ISSUE_STATUS_META } from "@/lib/constants";

const ISSUE_ICONS: Record<IssueStatus, React.ComponentType<{ className?: string }>> = {
  PENDING: Clock,
  IN_PROGRESS: Wrench,
  REFERRED: Forward,
  RESOLVED: CheckCircle2,
};

const BUSINESS_ICONS: Record<
  BusinessStatus,
  React.ComponentType<{ className?: string }>
> = {
  PENDING_REVIEW: Hourglass,
  APPROVED: Store,
  REJECTED: AlertCircle,
  ARCHIVED: Archive,
};

export function IssueStatusBadge({
  status,
  short = false,
  className = "",
}: {
  status: IssueStatus;
  short?: boolean;
  className?: string;
}) {
  const meta = ISSUE_STATUS_META[status] ?? ISSUE_STATUS_META.PENDING;
  const Icon = ISSUE_ICONS[status] ?? Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold leading-tight whitespace-nowrap ${meta.badgeClass} ${className}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{short ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

export function BusinessStatusBadge({
  status,
  short = false,
  className = "",
}: {
  status: BusinessStatus;
  short?: boolean;
  className?: string;
}) {
  const meta = BUSINESS_STATUS_META[status] ?? BUSINESS_STATUS_META.PENDING_REVIEW;
  const Icon = BUSINESS_ICONS[status] ?? Hourglass;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold leading-tight whitespace-nowrap ${meta.badgeClass} ${className}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{short ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

export function PrivacyBadge({
  compact = false,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-gray-400 bg-gray-100 px-3 py-1 text-sm font-bold text-gray-800 whitespace-nowrap ${className}`}
    >
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{compact ? "不公開" : "不公開（僅本人與管理者可見）"}</span>
    </span>
  );
}
