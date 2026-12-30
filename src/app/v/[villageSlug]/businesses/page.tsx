"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { BusinessCategory } from "@prisma/client";
import {
  ArrowLeft,
  Clock,
  Gift,
  Loader2,
  MapPin,
  Phone,
  PlusCircle,
  Search,
  Store,
} from "lucide-react";
import { BUSINESS_CATEGORY_META } from "@/lib/constants";
import {
  apiFetch,
  type ApiPagination,
  type BusinessItem,
  type VillageSummary,
} from "@/components/api-client";
import { BusinessCategoryBadge } from "@/components/CategoryBadge";

const ALL_BIZ_CATEGORIES = Object.keys(
  BUSINESS_CATEGORY_META
) as BusinessCategory[];

export default function VillageBusinessesPage() {
  const params = useParams<{ villageSlug: string }>();
  const villageSlug = params.villageSlug;

  const [village, setVillage] = useState<VillageSummary | null>(null);
  const [businesses, setBusinesses] = useState<BusinessItem[]>([]);
  const [pagination, setPagination] = useState<ApiPagination | null>(null);
  const [loading, setLoading] = useState(true);

  const [category, setCategory] = useState("");
  const [queryInput, setQueryInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    void apiFetch<VillageSummary>(`/api/villages/${villageSlug}`).then(
      (res) => {
        if (active && res.ok && res.data) {
          setVillage(res.data);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [villageSlug]);

  const loadBusinesses = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (category) qs.set("category", category);
    if (appliedQuery.trim()) qs.set("q", appliedQuery.trim());
    qs.set("page", String(page));
    qs.set("pageSize", "12");

    const res = await apiFetch<BusinessItem[]>(
      `/api/villages/${villageSlug}/businesses?${qs.toString()}`
    );
    if (res.ok && Array.isArray(res.data)) {
      setBusinesses(res.data);
      setPagination(res.pagination ?? null);
    }
    setLoading(false);
  }, [villageSlug, category, appliedQuery, page]);

  useEffect(() => {
    void loadBusinesses();
  }, [loadBusinesses]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(queryInput);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      <Link
        href={`/v/${villageSlug}`}
        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#1E6B52] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        回到 {village ? `${village.district} ${village.name}` : "本里"} 問題看板
      </Link>

      {/* 頁首卡片 */}
      <section className="ov-card mt-3 bg-gradient-to-br from-white via-[#FAF8F5] to-[#FDF0E6]/70 p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-[#FDF0E6] px-3 py-1 text-sm font-bold text-[#9A3412]">
              <Store className="h-4 w-4" />
              在地好店與工作室
            </div>
            <h1 className="mt-2.5 text-3xl font-extrabold text-[#1F2937]">
              {village ? `${village.name}` : "本里"} 工作室與商家黃頁
            </h1>
            <p className="mt-1.5 text-sm text-[#4B5563]">
              所有商家皆經本里辦公室審核上架，歡迎支持在地好鄰居，享里民專屬優惠。
            </p>
          </div>
          <Link
            href={`/v/${villageSlug}/businesses/new`}
            className="ov-btn ov-btn-accent shrink-0"
          >
            <PlusCircle className="h-5 w-5" />
            登錄我的工作室／商家
          </Link>
        </div>
      </section>

      {/* 篩選與搜尋 */}
      <section className="ov-card mt-6 p-4 sm:p-5 space-y-4">
        <form onSubmit={handleSearch} className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6B7280]" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="搜尋店名、服務項目或里民優惠…"
              className="ov-input pl-10"
            />
          </div>
          <button type="submit" className="ov-btn ov-btn-primary sm:w-auto">
            搜尋商家
          </button>
          {(category || appliedQuery) && (
            <button
              type="button"
              onClick={() => {
                setCategory("");
                setQueryInput("");
                setAppliedQuery("");
                setPage(1);
              }}
              className="ov-btn ov-btn-secondary sm:w-auto"
            >
              清除條件
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#4B5563]">店家分類：</span>
          <button
            type="button"
            onClick={() => {
              setCategory("");
              setPage(1);
            }}
            className={`min-h-[40px] rounded-xl border px-3 text-sm font-bold transition-colors cursor-pointer ${
              category === ""
                ? "border-[#1E6B52] bg-[#E6F4EE] text-[#14503D]"
                : "border-[#E2D9C8] bg-white text-[#4B5563] hover:bg-[#FAF8F5]"
            }`}
          >
            全部分類
          </button>
          {ALL_BIZ_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`min-h-[40px] rounded-xl border px-3 text-sm font-bold transition-colors cursor-pointer ${
                category === cat
                  ? "border-[#1E6B52] bg-[#E6F4EE] text-[#14503D]"
                  : "border-[#E2D9C8] bg-white text-[#4B5563] hover:bg-[#FAF8F5]"
              }`}
            >
              {BUSINESS_CATEGORY_META[cat].label}
            </button>
          ))}
        </div>
      </section>

      {/* 商家卡片列表 */}
      <section className="mt-6">
        {loading ? (
          <div className="ov-card flex items-center justify-center gap-2 p-12 text-[#4B5563]">
            <Loader2 className="h-5 w-5 animate-spin text-[#1E6B52]" />
            <span>正在載入商家資訊…</span>
          </div>
        ) : businesses.length === 0 ? (
          <div className="ov-card p-10 text-center">
            <p className="text-lg font-extrabold text-[#1F2937]">
              目前沒有符合條件的商家
            </p>
            <p className="mt-1 text-sm text-[#4B5563]">
              您在本里經營工作室或店家嗎？歡迎免費登錄，經里辦公室審核後即可上架！
            </p>
            <Link
              href={`/v/${villageSlug}/businesses/new`}
              className="ov-btn ov-btn-accent mt-4"
            >
              <PlusCircle className="h-5 w-5" />
              登錄我的工作室／商家
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {businesses.map((biz) => {
              const cover =
                biz.coverUrl || biz.thumbnailUrl || biz.media?.[0]?.url || null;
              return (
                <Link
                  key={biz.id}
                  href={`/v/${villageSlug}/businesses/${biz.id}`}
                  className="ov-card group flex flex-col overflow-hidden transition-all hover:border-[#1E6B52] hover:shadow-md"
                >
                  {cover ? (
                    <div className="h-44 w-full overflow-hidden bg-[#F3EFE8]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={cover}
                        alt={biz.name}
                        className="h-full w-full object-cover transition-transform group-hover:scale-105"
                      />
                    </div>
                  ) : (
                    <div className="flex h-36 w-full items-center justify-center bg-[#F3EFE8] text-[#6B7280]">
                      <Store className="h-10 w-10 opacity-40" />
                    </div>
                  )}

                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <BusinessCategoryBadge category={biz.category} />
                    </div>

                    <h2 className="mt-2.5 text-xl font-extrabold text-[#1F2937] group-hover:text-[#1E6B52]">
                      {biz.name}
                    </h2>

                    <p className="mt-1.5 line-clamp-2 text-sm text-[#4B5563]">
                      {biz.description}
                    </p>

                    {biz.residentOffer && (
                      <div className="mt-3 flex items-start gap-1.5 rounded-xl border border-[#F5D3B8] bg-[#FDF0E6] px-3 py-2 text-sm font-bold text-[#9A3412]">
                        <Gift className="mt-0.5 h-4 w-4 shrink-0" />
                        <span className="line-clamp-2">
                          里民優惠：{biz.residentOffer}
                        </span>
                      </div>
                    )}

                    <div className="mt-auto pt-4 space-y-1 text-xs font-semibold text-[#4B5563]">
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1E6B52]" />
                        <span className="truncate">{biz.address}</span>
                      </p>
                      {biz.businessHours && (
                        <p className="flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                          <span className="truncate">{biz.businessHours}</span>
                        </p>
                      )}
                      {biz.phone && (
                        <p className="flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                          <span>{biz.phone}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {pagination && pagination.totalPages > 1 && (
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="ov-btn ov-btn-secondary"
            >
              上一頁
            </button>
            <span className="text-sm font-bold text-[#1F2937]">
              第 {pagination.page} / {pagination.totalPages} 頁
            </span>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() =>
                setPage((p) => Math.min(pagination.totalPages, p + 1))
              }
              className="ov-btn ov-btn-secondary"
            >
              下一頁
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
