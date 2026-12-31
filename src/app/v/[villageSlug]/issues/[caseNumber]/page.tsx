"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import type { IssueStatus } from "@prisma/client";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  MessageSquare,
  Send,
  ThumbsUp,
  User,
  X,
} from "lucide-react";
import { ISSUE_STATUS_META } from "@/lib/constants";
import { useAuth } from "@/components/AuthProvider";
import {
  apiFetch,
  copyToClipboard,
  formatDateTimeTW,
  type IssueDetailData,
  type VillageSummary,
} from "@/components/api-client";
import { IssueStatusBadge, PrivacyBadge } from "@/components/StatusBadge";
import { IssueCategoryBadge } from "@/components/CategoryBadge";
import { LineBindingCard } from "@/components/LineBindingCard";

const STATUS_STEPS: IssueStatus[] = [
  "PENDING",
  "IN_PROGRESS",
  "REFERRED",
  "RESOLVED",
];

function IssueDetailContent() {
  const params = useParams<{ villageSlug: string; caseNumber: string }>();
  const searchParams = useSearchParams();
  const { villageSlug, caseNumber } = params;
  const justCreated = searchParams.get("created") === "1";

  const { user, loading: authLoading } = useAuth();

  const [detail, setDetail] = useState<IssueDetailData | null>(null);
  const [village, setVillage] = useState<VillageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundOrDenied, setNotFoundOrDenied] = useState(false);
  const [copiedCase, setCopiedCase] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // +1 與留言狀態
  const [upvoting, setUpvoting] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setNotFoundOrDenied(false);
    const [issueRes, villageRes] = await Promise.all([
      apiFetch<IssueDetailData>(
        `/api/villages/${villageSlug}/issues/${encodeURIComponent(caseNumber)}`,
        { cache: "no-store" }
      ),
      apiFetch<VillageSummary>(`/api/villages/${villageSlug}`, {
        cache: "no-store",
      }),
    ]);

    if (villageRes.ok && villageRes.data) {
      setVillage(villageRes.data);
    }

    if (issueRes.ok && issueRes.data) {
      setDetail(issueRes.data);
    } else if (issueRes.status === 404 || issueRes.status === 403) {
      setNotFoundOrDenied(true);
      setDetail(null);
    }
    setLoading(false);
  }, [villageSlug, caseNumber]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleCopyCase = async () => {
    const ok = await copyToClipboard(caseNumber);
    if (ok) {
      setCopiedCase(true);
      setTimeout(() => setCopiedCase(false), 2000);
    }
  };

  const handleToggleUpvote = async () => {
    if (!user || !detail) return;
    setActionError(null);
    setUpvoting(true);
    const res = await apiFetch<{ upvoted: boolean; upvoteCount: number }>(
      `/api/villages/${villageSlug}/issues/${encodeURIComponent(caseNumber)}/upvote`,
      { method: "POST" }
    );
    setUpvoting(false);

    if (res.ok && res.data) {
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              hasUpvoted: res.data!.upvoted,
              issue: {
                ...prev.issue,
                upvoteCount: res.data!.upvoteCount,
              },
            }
          : prev
      );
    } else {
      setActionError(res.error?.message ?? "操作失敗，請稍後再試。");
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setActionError(null);
    setSubmittingComment(true);

    const res = await apiFetch<{ comment: IssueDetailData["comments"][number] }>(
      `/api/villages/${villageSlug}/issues/${encodeURIComponent(caseNumber)}/comments`,
      {
        method: "POST",
        body: JSON.stringify({ content: commentText.trim() }),
      }
    );
    setSubmittingComment(false);

    if (res.ok) {
      setCommentText("");
      await loadDetail();
    } else {
      setActionError(res.error?.message ?? "送出留言失敗，請稍後再試。");
    }
  };

  if (loading || authLoading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
        <p className="mt-2">正在載入案件進度…</p>
      </main>
    );
  }

  // 防枚舉中性處理：404 時未登入引導登入，已登入顯示中性無權/查無提示
  if (notFoundOrDenied || !detail) {
    const currentPath = `/v/${villageSlug}/issues/${caseNumber}`;
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <div className="ov-card p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3EFE8] text-[#4B5563]">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold text-[#1F2937]">
            查無此案件或無瀏覽權限
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
            {user
              ? "您查詢的案號可能不存在，或此案件設定為「不公開（僅報案人本人與本里管理者可見）」。"
              : "若此為您本人通報的不公開案件，請先登入帳號後即可查看完整內容與進度。"}
          </p>
          <div className="mt-6 flex flex-col gap-3">
            {!user && (
              <Link
                href={`/login?callbackUrl=${encodeURIComponent(currentPath)}`}
                className="ov-btn ov-btn-primary w-full"
              >
                <LogIn className="h-5 w-5" />
                登入帳號查看
              </Link>
            )}
            <Link
              href={`/v/${villageSlug}`}
              className="ov-btn ov-btn-secondary w-full"
            >
              回到本里公開問題看板
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { issue, media, statusLogs, comments, hasUpvoted } = detail;
  const activeStepIdx = Math.max(0, STATUS_STEPS.indexOf(issue.status));
  const lineOa = village?.lineOa ?? null;

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8 space-y-6">
      <Link
        href={`/v/${villageSlug}`}
        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#1E6B52] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        回到 {village ? `${village.district} ${village.name}` : "本里"} 問題看板
      </Link>

      {/* 剛送出成功提示 */}
      {justCreated && (
        <div className="rounded-2xl border-2 border-[#10B981] bg-[#D1FAE5] p-5 text-[#065F46]">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />
            <div>
              <h2 className="text-lg font-extrabold">
                問題通報已送出！案號：{issue.caseNumber}
              </h2>
              <p className="mt-1 text-sm">
                {lineOa?.isConfigured && lineOa?.pushEnabled
                  ? "您可以記下案號隨時回來查詢，或立即在下方綁定本里 LINE 接收里長回覆通知。"
                  : lineOa?.isConfigured
                  ? "您可以記下案號隨時回來查詢，或於下方透過本里 LINE 官方帳號免費輸入案號查詢進度。"
                  : "您可以記下案號隨時回來查詢最新處理進度。"}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 不公開案件醒目提醒 */}
      {!issue.isPublic && (
        <div className="rounded-2xl border-2 border-gray-400 bg-gray-100 p-4 text-sm font-bold text-gray-800">
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 shrink-0" />
            <span>
              此為不公開案件，僅通報人本人與本里管理者可見，請勿將截圖或內容轉傳至公開群組。
            </span>
          </div>
        </div>
      )}

      {/* 案件主資訊卡 */}
      <article className="ov-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <IssueStatusBadge status={issue.status} />
            <IssueCategoryBadge category={issue.category} />
            {!issue.isPublic && <PrivacyBadge compact />}
          </div>
          <button
            type="button"
            onClick={handleCopyCase}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E2D9C8] bg-[#FAF8F5] px-3 text-sm font-bold text-[#14503D] hover:bg-[#F3EFE8] cursor-pointer"
          >
            <span className="font-mono">{issue.caseNumber}</span>
            {copiedCase ? (
              <Check className="h-4 w-4 text-[#1E6B52]" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
          </button>
        </div>

        <h1 className="mt-4 text-2xl font-extrabold leading-snug text-[#1F2937] sm:text-3xl">
          {issue.title}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-[#4B5563]">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-4 w-4 text-[#1E6B52]" />
            {issue.locationText}
          </span>
          <span className="inline-flex items-center gap-1">
            <User className="h-4 w-4 text-[#6B7280]" />
            通報人：
            {issue.reporterDisplayName ||
              issue.reporter?.displayName ||
              "熱心里民"}
          </span>
          <span>通報時間：{formatDateTimeTW(issue.createdAt)}</span>
        </div>

        {/* 狀態進度步驟條 */}
        <div className="mt-6 rounded-2xl bg-[#FAF8F5] p-4 border border-[#E2D9C8]">
          <p className="mb-3 text-xs font-bold text-[#6B7280]">處理進度</p>
          <div className="grid grid-cols-4 gap-2">
            {STATUS_STEPS.map((st, idx) => {
              const reached = idx <= activeStepIdx;
              return (
                <div key={st} className="text-center">
                  <div
                    className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold ${
                      reached
                        ? "bg-[#1E6B52] text-white"
                        : "bg-[#E2D9C8] text-[#6B7280]"
                    }`}
                  >
                    {idx + 1}
                  </div>
                  <p
                    className={`mt-1.5 text-xs font-bold ${
                      reached ? "text-[#14503D]" : "text-[#6B7280]"
                    }`}
                  >
                    {ISSUE_STATUS_META[st].shortLabel}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* 詳細說明 */}
        <div className="mt-6 whitespace-pre-wrap text-base leading-relaxed text-[#1F2937]">
          {issue.description}
        </div>

        {/* 通報照片 */}
        {media && media.length > 0 && (
          <div className="mt-6">
            <h2 className="mb-2.5 text-sm font-bold text-[#4B5563]">
              現場照片（點擊可放大）
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {media.map((m, idx) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLightboxUrl(m.url)}
                  className="overflow-hidden rounded-xl border border-[#E2D9C8] bg-[#F3EFE8] cursor-pointer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={m.url}
                    alt={`現場照片 ${idx + 1}`}
                    className="h-36 w-full object-cover transition-transform hover:scale-105"
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 我也遇到 (+1) 互動列 */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2D9C8] pt-5">
          {user ? (
            <button
              type="button"
              onClick={handleToggleUpvote}
              disabled={upvoting}
              className={`ov-btn ${
                hasUpvoted ? "ov-btn-accent" : "ov-btn-secondary"
              }`}
            >
              <ThumbsUp className="h-5 w-5" />
              <span>
                {hasUpvoted ? "已按「我也遇到」" : "我也遇到（+1）"} ·{" "}
                {issue.upvoteCount}
              </span>
            </button>
          ) : (
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(`/v/${villageSlug}/issues/${caseNumber}`)}`}
              className="ov-btn ov-btn-secondary"
            >
              <ThumbsUp className="h-5 w-5 text-[#C25517]" />
              登入後按「我也遇到（+1）」 · {issue.upvoteCount}
            </Link>
          )}
        </div>
      </article>

      {/* LINE 進度推播綁定／免費查案引導卡片 */}
      <LineBindingCard
        villageSlug={villageSlug}
        villageName={village?.name}
        caseNumber={issue.caseNumber}
        lineOa={lineOa}
        callbackUrl={`/v/${villageSlug}/issues/${caseNumber}`}
      />

      {/* 官方處理時間軸與完工照 */}
      <section className="ov-card p-5 sm:p-7">
        <h2 className="text-xl font-extrabold text-[#1F2937]">
          處理紀錄與里辦公室回覆
        </h2>
        {statusLogs.length === 0 ? (
          <p className="mt-3 text-sm text-[#4B5563]">尚無處理紀錄。</p>
        ) : (
          <ol className="mt-5 space-y-5 border-l-2 border-[#CBE4D8] pl-5">
            {statusLogs.map((log) => (
              <li key={log.id} className="relative">
                <span className="absolute -left-[27px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#1E6B52]" />
                <div className="flex flex-wrap items-center gap-2">
                  <IssueStatusBadge status={log.toStatus} short />
                  <span className="text-xs font-semibold text-[#6B7280]">
                    {formatDateTimeTW(log.createdAt)}
                  </span>
                  {(log.actorName || log.actor?.displayName) && (
                    <span className="text-xs font-bold text-[#14503D]">
                      · {log.actorName || log.actor?.displayName}
                    </span>
                  )}
                </div>
                {log.replyContent && (
                  <p className="mt-2 whitespace-pre-wrap rounded-xl bg-[#FAF8F5] p-3.5 text-sm leading-relaxed text-[#1F2937] border border-[#E2D9C8]">
                    {log.replyContent}
                  </p>
                )}
                {log.media && log.media.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs font-bold text-[#14503D]">
                      完工／處理現場照片：
                    </p>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {log.media.map((m, idx) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setLightboxUrl(m.url)}
                          className="overflow-hidden rounded-xl border border-[#CBE4D8] cursor-pointer"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={m.url}
                            alt={`處理照片 ${idx + 1}`}
                            className="h-28 w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* 里民補充留言區 */}
      <section className="ov-card p-5 sm:p-7">
        <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#1F2937]">
          <MessageSquare className="h-5 w-5 text-[#1E6B52]" />
          里民補充留言（{comments.length}）
        </h2>

        {comments.length === 0 ? (
          <p className="mt-3 text-sm text-[#4B5563]">
            目前還沒有補充留言，歡迎提供更多現場資訊。
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {comments.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border p-4 ${
                  c.isAdminReply
                    ? "border-[#CBE4D8] bg-[#E6F4EE]/50"
                    : "border-[#E2D9C8] bg-[#FAF8F5]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold text-[#1F2937]">
                    {c.authorName || c.author?.displayName || "熱心里民"}
                    {c.isAdminReply && (
                      <span className="ml-1.5 rounded-md bg-[#1E6B52] px-2 py-0.5 text-white">
                        里辦公室
                      </span>
                    )}
                  </span>
                  <span className="text-[#6B7280]">
                    {formatDateTimeTW(c.createdAt)}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#1F2937]">
                  {c.content}
                </p>
              </div>
            ))}
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-3.5 py-2.5 text-sm font-semibold text-[#991B1B]"
          >
            {actionError}
          </div>
        )}

        {user ? (
          <form onSubmit={handleAddComment} className="mt-5 space-y-3">
            <label
              htmlFor="comment-input"
              className="block text-sm font-bold text-[#1F2937]"
            >
              新增補充留言
            </label>
            <textarea
              id="comment-input"
              rows={3}
              maxLength={1000}
              required
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="輸入現場最新狀況或補充說明…"
              className="ov-input min-h-[96px] py-2.5"
            />
            <button
              type="submit"
              disabled={submittingComment}
              className="ov-btn ov-btn-primary w-full sm:w-auto"
            >
              {submittingComment ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  送出中…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  送出留言
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="mt-5 rounded-xl bg-[#FAF8F5] p-4 text-center">
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(`/v/${villageSlug}/issues/${caseNumber}`)}`}
              className="ov-btn ov-btn-secondary"
            >
              <LogIn className="h-4 w-4" />
              登入後即可補充留言
            </Link>
          </div>
        )}
      </section>

      {/* 圖片燈箱 */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="關閉圖片預覽"
            className="absolute right-4 top-4 flex h-12 w-12 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30 cursor-pointer"
          >
            <X className="h-6 w-6" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="放大檢視照片"
            className="max-h-[88vh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </main>
  );
}

export default function IssueDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-3xl px-4 py-12 text-center text-[#4B5563]">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
        </main>
      }
    >
      <IssueDetailContent />
    </Suspense>
  );
}
