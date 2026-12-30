"use client";

import React from "react";
import type { BusinessCategory, IssueCategory } from "@prisma/client";
import {
  Briefcase,
  Car,
  Droplets,
  HeartHandshake,
  Lightbulb,
  MessageSquare,
  Palette,
  PawPrint,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  Trees,
  Utensils,
  Wrench,
} from "lucide-react";
import { BUSINESS_CATEGORY_META, ISSUE_CATEGORY_META } from "@/lib/constants";

const ISSUE_CATEGORY_ICONS: Record<
  IssueCategory,
  React.ComponentType<{ className?: string }>
> = {
  ROAD_TRAFFIC: Car,
  STREETLIGHT: Lightbulb,
  SANITATION: Sparkles,
  DRAINAGE: Droplets,
  PARK_FACILITY: Trees,
  SAFETY_ORDER: ShieldAlert,
  ANIMAL_CARE: PawPrint,
  OTHER: MessageSquare,
};

const BUSINESS_CATEGORY_ICONS: Record<
  BusinessCategory,
  React.ComponentType<{ className?: string }>
> = {
  FOOD_DRINK: Utensils,
  RETAIL: ShoppingBag,
  REPAIR_HOME: Wrench,
  BEAUTY_HEALTH: HeartHandshake,
  EDUCATION_STUDIO: Palette,
  PROFESSIONAL_SERVICE: Briefcase,
  OTHER: Store,
};

export function IssueCategoryBadge({
  category,
  className = "",
}: {
  category: IssueCategory;
  className?: string;
}) {
  const meta = ISSUE_CATEGORY_META[category] ?? ISSUE_CATEGORY_META.OTHER;
  const Icon = ISSUE_CATEGORY_ICONS[category] ?? MessageSquare;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[#CBE4D8] bg-[#E6F4EE] px-2.5 py-1 text-sm font-semibold text-[#14503D] whitespace-nowrap ${className}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function BusinessCategoryBadge({
  category,
  className = "",
}: {
  category: BusinessCategory;
  className?: string;
}) {
  const meta = BUSINESS_CATEGORY_META[category] ?? BUSINESS_CATEGORY_META.OTHER;
  const Icon = BUSINESS_CATEGORY_ICONS[category] ?? Store;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[#F5D3B8] bg-[#FDF0E6] px-2.5 py-1 text-sm font-semibold text-[#9A3412] whitespace-nowrap ${className}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
