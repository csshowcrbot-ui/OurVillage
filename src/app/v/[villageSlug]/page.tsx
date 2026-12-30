"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { IssueCategory, IssueStatus } from "@prisma/client";
import {
  Building2,
  ExternalLink,
  Loader2,
  MapPin,
  Megaphone,
  MessageSquare,
  Phone,
  Search,
  Store,
  ThumbsUp,
} from "lucide-react";
import { ISSUE_CATEGORY_META, ISSUE_STATUS_META } from "@/lib/constants";
import {
  apiFetch,
  formatDateTimeTW,
  saveLastVisitedVillage,
  type ApiPagination,
  type IssueListItem,
  type VillageSummary,
} from "@/components/api-client";
import { IssueStatusBadge } from "@/components/StatusBadge";
import { IssueCategoryBadge } from "@/components/CategoryBadge";
import { useAuth } from "@/components/AuthProvider";

const ALL_CATEGORIES = Object.keys(ISSUE_CATEGORY_META) as IssueCategory[];
const ALL_STATUSES = Object.keys(ISSUE_STATUS_META) as IssueStatus[];

export default function VillageBoardPage() {
  const params = useParams<{ villageSlug: string }>();
  const villageSlug = params.villageSlug;
  const { isVillageAdminFor } = useAuth();

  const [village, setVillage] = useState<VillageSummary | null>(null);
  const [villageNotFound, setVillageNotFound] = useState(false);

  const [issues, setIssues] = useState<IssueListItem[]>([]);
  const [pagination, setPagination] = useState<ApiPagination | null>(null);
  const [loading, setLoading] = useState(true);

  const [category, setCategory] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [queryInput, setQueryInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    void apiFetch<VillageSummary>(`/api/villages/${villageSlug}`).then(
      (res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setVillage(res.data);
          saveLastVisitedVillage({
            slug: res.data.slug,
            city: res.data.city,
            district: res.data.district,
            name: res.data.name,
          });
        } else if (res.status === 404) {
          setVillageNotFound(true);
        }
      }
    );
    return () => {
      active = false;
    };
  }, [villageSlug]);

  const loadIssues = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (category) qs.set("category", category);
    if (status) qs.set("status", status);
    if (appliedQuery.trim()) qs.set("q", appliedQuery.trim());
    qs.set("page", String(page));
    qs.set("pageSize", "12");

    const res = await apiFetch<IssueListItem[]>(
      `/api/villages/${villageSlug}/issues?${qs.toString()}`
    );
    if (res.ok && Array.isArray(res.data)) {
      setIssues(res.data);
      setPagination(res.pagination ?? null);
    }
    setLoading(false);
  }, [villageSlug, category, status, appliedQuery, page]);

  useEffect(() => {
    void loadIssues();
  }, [loadIssues]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(queryInput);
  };

  if (villageNotFound) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div className="ov-card p-8 text-center">
          <h1 className="text-2xl font-extrabold text-[#1F2937]">
            找不到此里別頁面
          </h1>
          <p className="mt-2 text-[#4B5563]">
            此里別可能尚未開通或已停用，請回到首頁選擇其他合作里別。
          </p>
          <Link href="/" className="ov-btn ov-btn-primary mt-5">
            回到合作里別總覽
          </Link>
        </div>
      </main>
    );
  }

  const canManageVillage = village ? isVillageAdminFor(village.id) : false;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      {/* 里別橫幅 */}
      <section className="ov-card bg-gradient-to-br from-white via-[#FAF8F5] to-[#E6F4EE]/70 p-5 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            {village ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-[#E6F4EE] px-3 py-1 text-sm font-bold text-[#14503D]">
                    {village.city} · {village.district}
                  </span>
                  {canManageVillage && (
                    <Link
                      href={`/admin/village/${village.id}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1E6B52] px-3 py-1 text-sm font-bold text-white hover:bg-[#14503D]"
                    >
                      <Building2 className="h-4 w-4" />
                      進入本里管理後台
                    </Link>
                  )}
                </div>
                <h1 className="mt-2.5 text-3xl font-extrabold text-[#1F2937]">
                  {village.name} 社區問題看板
                </h1>
                {village.description && (
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#4B5563]">
                    {village.description}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-[#4B5563]">
                  {village.officeAddress && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-4 w-4 text-[#1E6B52]" />
                      {village.officeAddress}
                    </span>
                  )}
                  {village.officePhone && (
                    <a
                      href={`tel:${village.officePhone}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#1E6B52] hover:underline"
                    >
                      <Phone className="h-4 w-4" />
                      {village.officePhone}
                    </a>
                  )}
                  {village.lineOa?.oaAddFriendUrl && (
                    <a
                      href={village.lineOa.oaAddFriendUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[#059669] hover:underline"
                    >
                      <ExternalLink className="h-4 w-4" />
                      加入本里 LINE 官方帳號
                    </a>
                  )}
                </div>
              </>
            ) : (
              <div className="h-24 animate-pulse rounded-xl bg-[#F3EFE8]" />
            )}
          </div>

          {/* 兩大主要入口按鈕 */}
          <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col lg:min-w-[220px]">
            <Link
              href={`/v/${villageSlug}/issues/new`}
              className="ov-btn ov-btn-accent w-full text-base shadow-sm"
            >
              <Megaphone className="h-5 w-5" />
              我要反應問題
            </Link>
            <Link
              href={`/v/${villageSlug}/businesses`}
              className="ov-btn ov-btn-secondary w-full border-[#1E6B52] text-[#1E6B52]"
            >
              <Store className="h-5 w-5" />
              瀏覽本里商家黃頁
            </Link>
          </div>
        </div>
      </section>

      {/* 搜尋與篩選列 */}
      <section className="ov-card mt-6 p-4 sm:p-5 space-y-4">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col gap-2.5 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6B7280]" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="搜尋問題關鍵字、地點或案號（例：TPDA01-...）"
              className="ov-input pl-10"
            />
          </div>
          <button type="submit" className="ov-btn ov-btn-primary sm:w-auto">
            搜尋案件
          </button>
          {(category || status || appliedQuery) && (
            <button
              type="button"
              onClick={() => {
                setCategory("");
                setStatus("");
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

        {/* 狀態篩選 */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#4B5563]">處理狀態：</span>
          <button
            type="button"
            onClick={() => {
              setStatus("");
              setPage(1);
            }}
            className={`min-h-[40px] rounded-full border px-3.5 text-sm font-bold transition-colors cursor-pointer ${
              status === ""
                ? "border-[#1E6B52] bg-[#1E6B52] text-white"
                : "border-[#E2D9C8] bg-[#FAF8F5] text-[#1F2937] hover:bg-[#F3EFE8]"
            }`}
          >
            全部狀態
          </button>
          {ALL_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatus(st);
                setPage(1);
              }}
              className={`min-h-[40px] rounded-full border px-3.5 text-sm font-bold transition-colors cursor-pointer ${
                status === st
                  ? "border-[#1E6B52] bg-[#1E6B52] text-white"
                  : "border-[#E2D9C8] bg-[#FAF8F5] text-[#1F2937] hover:bg-[#F3EFE8]"
              }`}
            >
              {ISSUE_STATUS_META[st].shortLabel}
            </button>
          ))}
        </div>

        {/* 分類篩選 */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#4B5563]">問題分類：</span>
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
          {ALL_CATEGORIES.map((cat) => (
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
              {ISSUE_CATEGORY_META[cat].label}
            </button>
          ))}
        </div>
      </section>

      {/* 公開案件列表 */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-[#1F2937]">
            公開通報案件
            {pagination ? (
              <span className="ml-2 text-sm font-semibold text-[#4B5563]">
                共 {pagination.total} 筆
              </span>
            ) : null}
          </h2>
        </div>

        {loading ? (
          <div className="ov-card flex items-center justify-center gap-2 p-12 text-[#4B5563]">
            <Loader2 className="h-5 w-5 animate-spin text-[#1E6B52]" />
            <span>正在載入案件清單…</span>
          </div>
        ) : issues.length === 0 ? (
          <div className="ov-card p-10 text-center">
            <p className="text-lg font-extrabold text-[#1F2937]">
              目前沒有符合條件的公開案件
            </p>
            <p className="mt-1 text-sm text-[#4B5563]">
              發現社區有需要改善的地方嗎？歡迎立即通報讓里辦公室知道！
            </p>
            <Link
              href={`/v/${villageSlug}/issues/new`}
              className="ov-btn ov-btn-accent mt-4"
            >
              <Megaphone className="h-5 w-5" />
              我要反應問題
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {issues.map((issue) => (
              <Link
                key={issue.id}
                href={`/v/${villageSlug}/issues/${issue.caseNumber}`}
                className="ov-card group flex flex-col justify-between overflow-hidden transition-all hover:border-[#1E6B52] hover:shadow-md"
              >
                <div className="flex gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <IssueStatusBadge status={issue.status} short />
                      <IssueCategoryBadge category={issue.category} />
                    </div>
                    <h3 className="mt-2.5 line-clamp-2 text-lg font-extrabold text-[#1F2937] group-hover:text-[#1E6B52]">
                      {issue.title}
                    </h3>
                    <p className="mt-1.5 flex items-center gap-1 text-sm text-[#4B5563]">
                      <MapPin className="h-4 w-4 shrink-0 text-[#6B7280]" />
                      <span className="truncate">{issue.locationText}</span>
                    </p>
                  </div>

                  {issue.thumbnailUrl && (
                    <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-[#E2D9C8] bg-[#F3EFE8]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={issue.thumbnailUrl}
                        alt={issue.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2D9C8] bg-[#FAF8F5] px-5 py-3 text-xs font-semibold text-[#4B5563]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-[#14503D]">
                      {issue.caseNumber}
                    </span>
                    <span>
                      通報人：{issue.reporterDisplayName || issue.reporter?.displayName || "熱心里民"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 text-[#C25517]">
                      <ThumbsUp className="h-3.5 w-3.5" />
                      +1 ({issue.upvoteCount})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" />
                      {issue.commentCount}
                    </span>
                    <span>{formatDateTimeTW(issue.createdAt)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* 分頁控制 */}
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
