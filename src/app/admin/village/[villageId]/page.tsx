"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { BusinessStatus, IssueStatus } from "@prisma/client";
import {
  Archive,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  KeyRound,
  Loader2,
  MessageCircle,
  Phone,
  PlugZap,
  Send,
  ShieldAlert,
  Store,
  Unlink,
  User,
  Users,
  XCircle,
} from "lucide-react";
import {
  BUSINESS_STATUS_META,
  ISSUE_STATUS_META,
  MAX_RESOLUTION_IMAGES,
} from "@/lib/constants";
import { useAuth } from "@/components/AuthProvider";
import {
  apiFetch,
  copyToClipboard,
  formatDateTimeTW,
  type BusinessItem,
  type IssueListItem,
} from "@/components/api-client";
import {
  BusinessStatusBadge,
  IssueStatusBadge,
  PrivacyBadge,
} from "@/components/StatusBadge";
import {
  BusinessCategoryBadge,
  IssueCategoryBadge,
} from "@/components/CategoryBadge";
import {
  PhotoUploader,
  type UploadedPhoto,
} from "@/components/PhotoUploader";

interface LineConfigSummary {
  webhookUrl: string;
  channelId: string;
  oaBasicId: string | null;
  oaDisplayName: string | null;
  oaAddFriendUrl: string | null;
  hasChannelSecret: boolean;
  hasChannelAccessToken: boolean;
  tokenLast4: string | null;
  isWebhookActive?: boolean;
  isEnabled?: boolean;
  pushEnabled?: boolean;
  pushNotificationsEnabled?: boolean;
  hasNotifyGroup?: boolean;
  notifyGroupIdLast4?: string | null;
  notifyGroupName?: string | null;
  groupPushEnabled?: boolean;
  monthlyPushCount?: number;
  monthlyPushQuota?: number;
  lastVerifiedAt?: string | null;
}

interface GroupBindTokenResponse {
  bindCode: string;
  commandText: string;
  expiresAt: string;
}

const ALL_ISSUE_STATUSES = Object.keys(ISSUE_STATUS_META) as IssueStatus[];
const ALL_BIZ_STATUSES = Object.keys(BUSINESS_STATUS_META) as BusinessStatus[];

export default function VillageAdminPage() {
  const params = useParams<{ villageId: string }>();
  const villageId = params.villageId;
  const { user, managedVillages, isSuperAdmin, isVillageAdminFor, loading: authLoading } =
    useAuth();

  const [tab, setTab] = useState<"issues" | "businesses" | "line">("issues");
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // 1. 案件管理狀態
  const [issues, setIssues] = useState<IssueListItem[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [issueStatusFilter, setIssueStatusFilter] = useState("");
  const [issuePrivacyFilter, setIssuePrivacyFilter] = useState<"" | "true" | "false">("");
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<IssueStatus>("IN_PROGRESS");
  const [replyContent, setReplyContent] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [resolutionPhotos, setResolutionPhotos] = useState<UploadedPhoto[]>([]);
  const [updatingIssue, setUpdatingIssue] = useState(false);

  // 2. 商家審核狀態
  const [businesses, setBusinesses] = useState<BusinessItem[]>([]);
  const [loadingBiz, setLoadingBiz] = useState(false);
  const [bizStatusFilter, setBizStatusFilter] =
    useState<BusinessStatus>("PENDING_REVIEW");
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reviewingBizId, setReviewingBizId] = useState<string | null>(null);

  // 3. LINE 設定狀態
  const [lineConfig, setLineConfig] = useState<LineConfigSummary | null>(null);
  const [loadingLine, setLoadingLine] = useState(false);
  const [channelId, setChannelId] = useState("");
  const [oaBasicId, setOaBasicId] = useState("");
  const [oaAddFriendUrl, setOaAddFriendUrl] = useState("");
  const [channelSecret, setChannelSecret] = useState("");
  const [channelAccessToken, setChannelAccessToken] = useState("");
  const [isWebhookActive, setIsWebhookActive] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [groupPushEnabled, setGroupPushEnabled] = useState(false);
  const [monthlyPushQuota, setMonthlyPushQuota] = useState(200);
  const [savingLine, setSavingLine] = useState(false);
  const [testingLine, setTestingLine] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [groupBindToken, setGroupBindToken] =
    useState<GroupBindTokenResponse | null>(null);
  const [creatingGroupToken, setCreatingGroupToken] = useState(false);
  const [clearingGroup, setClearingGroup] = useState(false);
  const [togglingGroupPush, setTogglingGroupPush] = useState(false);
  const [copiedGroupCmd, setCopiedGroupCmd] = useState(false);

  const hasAccess = isSuperAdmin || isVillageAdminFor(villageId);
  const currentManaged = managedVillages.find((v) => v.villageId === villageId);

  const loadIssues = useCallback(async () => {
    setLoadingIssues(true);
    const qs = new URLSearchParams({ pageSize: "50" });
    if (issueStatusFilter) qs.set("status", issueStatusFilter);
    if (issuePrivacyFilter) qs.set("isPublic", issuePrivacyFilter);
    const res = await apiFetch<IssueListItem[]>(
      `/api/admin/villages/${villageId}/issues?${qs.toString()}`,
      { cache: "no-store" }
    );
    if (res.ok && Array.isArray(res.data)) {
      setIssues(res.data);
    }
    setLoadingIssues(false);
  }, [villageId, issueStatusFilter, issuePrivacyFilter]);

  const loadBusinesses = useCallback(async () => {
    setLoadingBiz(true);
    const qs = new URLSearchParams({
      status: bizStatusFilter,
      pageSize: "50",
    });
    const res = await apiFetch<BusinessItem[]>(
      `/api/admin/villages/${villageId}/businesses?${qs.toString()}`,
      { cache: "no-store" }
    );
    if (res.ok && Array.isArray(res.data)) {
      setBusinesses(res.data);
    }
    setLoadingBiz(false);
  }, [villageId, bizStatusFilter]);

  const loadLineConfig = useCallback(async () => {
    setLoadingLine(true);
    const res = await apiFetch<LineConfigSummary>(
      `/api/admin/villages/${villageId}/line-config`,
      { cache: "no-store" }
    );
    if (res.ok && res.data) {
      const cfg = res.data;
      setLineConfig(cfg);
      setChannelId(cfg.channelId ?? "");
      setOaBasicId(cfg.oaBasicId ?? "");
      setOaAddFriendUrl(cfg.oaAddFriendUrl ?? "");
      setIsWebhookActive(Boolean(cfg.isWebhookActive ?? cfg.isEnabled ?? true));
      setPushEnabled(
        Boolean(cfg.pushEnabled ?? cfg.pushNotificationsEnabled ?? false)
      );
      setGroupPushEnabled(Boolean(cfg.groupPushEnabled ?? false));
      setMonthlyPushQuota(cfg.monthlyPushQuota ?? 200);
    }
    setLoadingLine(false);
  }, [villageId]);

  useEffect(() => {
    if (authLoading || !hasAccess) return;
    if (tab === "issues") void loadIssues();
    if (tab === "businesses") void loadBusinesses();
    if (tab === "line") void loadLineConfig();
  }, [authLoading, hasAccess, tab, loadIssues, loadBusinesses, loadLineConfig]);

  if (authLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
      </main>
    );
  }

  if (!user || !hasAccess) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <div className="ov-card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-[#B91C1C]" />
          <h1 className="mt-3 text-2xl font-extrabold text-[#1F2937]">
            無權存取此里管理員後台
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            此頁面僅限本里指派的里長、里幹事或平台總管理員使用。
          </p>
          <div className="mt-6 flex flex-col gap-3">
            {!user && (
              <Link
                href={`/login?callbackUrl=${encodeURIComponent(`/admin/village/${villageId}`)}`}
                className="ov-btn ov-btn-primary w-full"
              >
                前往登入
              </Link>
            )}
            <Link href="/" className="ov-btn ov-btn-secondary w-full">
              回到平台首頁
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const openIssueEditor = (issue: IssueListItem) => {
    if (activeIssueId === issue.id) {
      setActiveIssueId(null);
      return;
    }
    setActiveIssueId(issue.id);
    setNextStatus(issue.status === "PENDING" ? "IN_PROGRESS" : issue.status);
    setReplyContent("");
    setInternalNote("");
    setResolutionPhotos([]);
    setNotice(null);
  };

  const handleUpdateIssue = async (e: React.FormEvent, issueId: string) => {
    e.preventDefault();
    setNotice(null);
    setUpdatingIssue(true);

    const res = await apiFetch(
      `/api/admin/villages/${villageId}/issues/${issueId}/status`,
      {
        method: "POST",
        body: JSON.stringify({
          status: nextStatus,
          replyContent: replyContent.trim(),
          internalNote: internalNote.trim() || undefined,
          mediaIds: resolutionPhotos.map((p) => p.mediaId),
        }),
      }
    );
    setUpdatingIssue(false);

    if (res.ok) {
      setNotice({
        type: "ok",
        text: "案件狀態與回覆已更新！（若已開啟 LINE Push 且通報人已綁定，系統已自動觸發通知）",
      });
      setActiveIssueId(null);
      await loadIssues();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "更新案件失敗，請稍後再試。",
      });
    }
  };

  const handleReviewBusiness = async (
    businessId: string,
    action: "APPROVE" | "REJECT" | "ARCHIVE",
    reason?: string
  ) => {
    if (action === "REJECT" && !reason?.trim()) {
      setNotice({ type: "err", text: "退回商家時請務必填寫退回原因。" });
      return;
    }

    setNotice(null);
    setReviewingBizId(businessId);

    const res = await apiFetch(
      `/api/admin/villages/${villageId}/businesses/${businessId}/review`,
      {
        method: "POST",
        body: JSON.stringify({
          action,
          rejectionReason: reason?.trim() || undefined,
          reviewNote: reason?.trim() || undefined,
        }),
      }
    );
    setReviewingBizId(null);

    if (res.ok) {
      setRejectTargetId(null);
      setRejectReason("");
      setNotice({
        type: "ok",
        text:
          action === "APPROVE"
            ? "已核准上架該商家！"
            : action === "REJECT"
            ? "已退回該商家並通知修改原因。"
            : "已下架該商家。",
      });
      await loadBusinesses();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "審核操作失敗，請稍後再試。",
      });
    }
  };

  const handleSaveLineConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSavingLine(true);

    const res = await apiFetch<LineConfigSummary>(
      `/api/admin/villages/${villageId}/line-config`,
      {
        method: "PUT",
        body: JSON.stringify({
          channelId: channelId.trim(),
          oaBasicId: oaBasicId.trim() || null,
          oaAddFriendUrl: oaAddFriendUrl.trim() || null,
          channelSecret: channelSecret.trim() || undefined,
          channelAccessToken: channelAccessToken.trim() || undefined,
          isWebhookActive,
          isEnabled: isWebhookActive,
          pushEnabled,
          pushNotificationsEnabled: pushEnabled,
          groupPushEnabled,
          monthlyPushQuota: Number(monthlyPushQuota) || 200,
        }),
      }
    );
    setSavingLine(false);

    if (res.ok) {
      setChannelSecret("");
      setChannelAccessToken("");
      setNotice({
        type: "ok",
        text: "LINE 官方帳號設定已加密儲存！（明文金鑰已清空不保留於瀏覽器）",
      });
      await loadLineConfig();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "儲存 LINE 設定失敗，請檢查欄位。",
      });
    }
  };

  const handleTestLine = async () => {
    setNotice(null);
    setTestingLine(true);
    const res = await apiFetch<{
      ok?: boolean;
      oaDisplayName?: string;
      oaBasicId?: string;
      reason?: string;
    }>(`/api/admin/villages/${villageId}/line-config/test`, {
      method: "POST",
    });
    setTestingLine(false);

    if (res.ok) {
      setNotice({
        type: "ok",
        text: `連線測試成功！已連結官方帳號：${res.data?.oaDisplayName || res.data?.oaBasicId || "LINE OA"}`,
      });
      await loadLineConfig();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "連線測試失敗，請確認 Channel Access Token 是否正確。",
      });
    }
  };

  const webhookUrl =
    lineConfig?.webhookUrl ||
    (typeof window !== "undefined"
      ? `${window.location.origin}/api/line/webhook/${villageId}`
      : `/api/line/webhook/${villageId}`);

  const handleCopyWebhook = async () => {
    const ok = await copyToClipboard(webhookUrl);
    if (ok) {
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    }
  };

  const handleCreateGroupBindToken = async () => {
    setNotice(null);
    setCreatingGroupToken(true);
    const res = await apiFetch<GroupBindTokenResponse>(
      `/api/admin/villages/${villageId}/line-config/group-bind-token`,
      { method: "POST" }
    );
    setCreatingGroupToken(false);

    if (res.ok && res.data) {
      setGroupBindToken(res.data);
      setCopiedGroupCmd(false);
      setNotice({
        type: "ok",
        text: "已產生 10 分鐘一次性群組綁定指令，請複製並貼至目標 LINE 群組送出！",
      });
    } else {
      setNotice({
        type: "err",
        text:
          res.error?.message ??
          "產生群組綁定指令失敗，請確認已先儲存並啟用 LINE 官方帳號設定。",
      });
    }
  };

  const handleCopyGroupCmd = async () => {
    if (!groupBindToken) return;
    const copied = await copyToClipboard(groupBindToken.commandText);
    if (copied) {
      setCopiedGroupCmd(true);
      setTimeout(() => setCopiedGroupCmd(false), 2000);
    }
  };

  const handleToggleGroupPush = async (nextChecked: boolean) => {
    setGroupPushEnabled(nextChecked);
    if (!lineConfig?.channelId) return;
    setNotice(null);
    setTogglingGroupPush(true);
    const res = await apiFetch<LineConfigSummary>(
      `/api/admin/villages/${villageId}/line-config`,
      {
        method: "PUT",
        body: JSON.stringify({ groupPushEnabled: nextChecked }),
      }
    );
    setTogglingGroupPush(false);
    if (res.ok) {
      setNotice({
        type: "ok",
        text: nextChecked
          ? "已啟用 LINE 群組公開案件進度自動推播！"
          : "已暫停 LINE 群組公開案件進度自動推播。",
      });
      await loadLineConfig();
    } else {
      setGroupPushEnabled(!nextChecked);
      setNotice({
        type: "err",
        text: res.error?.message ?? "更新群組推播開關失敗。",
      });
    }
  };

  const handleClearNotifyGroup = async () => {
    setNotice(null);
    setClearingGroup(true);
    const res = await apiFetch<LineConfigSummary>(
      `/api/admin/villages/${villageId}/line-config`,
      {
        method: "PUT",
        body: JSON.stringify({ clearNotifyGroup: true }),
      }
    );
    setClearingGroup(false);

    if (res.ok) {
      setGroupBindToken(null);
      setNotice({
        type: "ok",
        text: "已解除 LINE 群組綁定並關閉群組自動推播。",
      });
      await loadLineConfig();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "解除群組綁定失敗，請稍後再試。",
      });
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-6">
      {/* 後台標題 */}
      <section className="ov-card p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#1E6B52] text-white">
              <Building2 className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-2xl font-extrabold text-[#1F2937]">
                里管理員後台
                {currentManaged ? `：${currentManaged.villageName}` : ""}
              </h1>
              <p className="text-sm text-[#4B5563]">
                管理本里所有通報案件（含不公開）、審核在地商家與設定專屬 LINE 官方帳號。
              </p>
            </div>
          </div>
          {currentManaged && (
            <Link
              href={`/v/${currentManaged.villageSlug}`}
              className="ov-btn ov-btn-secondary text-sm"
            >
              前往前台公開看板
            </Link>
          )}
        </div>
      </section>

      {notice && (
        <div
          role="alert"
          className={`rounded-2xl border px-4 py-3 text-sm font-bold ${
            notice.type === "ok"
              ? "border-[#10B981] bg-[#D1FAE5] text-[#065F46]"
              : "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 三大功能頁籤 */}
      <div className="grid grid-cols-1 gap-2 rounded-2xl bg-[#F3EFE8] p-1.5 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setTab("issues");
            setNotice(null);
          }}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors cursor-pointer ${
            tab === "issues"
              ? "bg-white text-[#1E6B52] shadow-sm"
              : "text-[#4B5563] hover:text-[#1F2937]"
          }`}
        >
          <ClipboardList className="h-5 w-5" />
          1. 案件管理與回覆
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("businesses");
            setNotice(null);
          }}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors cursor-pointer ${
            tab === "businesses"
              ? "bg-white text-[#1E6B52] shadow-sm"
              : "text-[#4B5563] hover:text-[#1F2937]"
          }`}
        >
          <Store className="h-5 w-5" />
          2. 商家審核佇列
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("line");
            setNotice(null);
          }}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors cursor-pointer ${
            tab === "line"
              ? "bg-white text-[#1E6B52] shadow-sm"
              : "text-[#4B5563] hover:text-[#1F2937]"
          }`}
        >
          <MessageCircle className="h-5 w-5" />
          3. LINE 官方帳號設定
        </button>
      </div>

      {/* ===== Tab 1：案件管理 ===== */}
      {tab === "issues" && (
        <section className="space-y-4">
          <div className="ov-card flex flex-wrap items-center gap-3 p-4">
            <select
              value={issueStatusFilter}
              onChange={(e) => setIssueStatusFilter(e.target.value)}
              className="ov-input max-w-[200px]"
            >
              <option value="">全部處理狀態</option>
              {ALL_ISSUE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {ISSUE_STATUS_META[st].label}
                </option>
              ))}
            </select>

            <select
              value={issuePrivacyFilter}
              onChange={(e) =>
                setIssuePrivacyFilter(
                  e.target.value as "" | "true" | "false"
                )
              }
              className="ov-input max-w-[200px]"
            >
              <option value="">全部（公開＋不公開）</option>
              <option value="true">僅公開案件</option>
              <option value="false">僅不公開案件</option>
            </select>
          </div>

          {loadingIssues ? (
            <div className="ov-card p-10 text-center text-[#4B5563]">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
            </div>
          ) : issues.length === 0 ? (
            <div className="ov-card p-10 text-center text-[#4B5563]">
              目前沒有符合條件的案件。
            </div>
          ) : (
            <div className="space-y-4">
              {issues.map((issue) => {
                const isExpanded = activeIssueId === issue.id;
                return (
                  <div key={issue.id} className="ov-card p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <IssueStatusBadge status={issue.status} short />
                        <IssueCategoryBadge category={issue.category} />
                        {!issue.isPublic && <PrivacyBadge compact />}
                      </div>
                      <span className="font-mono text-xs font-bold text-[#14503D]">
                        {issue.caseNumber}
                      </span>
                    </div>

                    <h2 className="mt-2.5 text-lg font-extrabold text-[#1F2937]">
                      {issue.title}
                    </h2>
                    {issue.description && (
                      <p className="mt-1.5 text-sm text-[#4B5563]">
                        {issue.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#4B5563]">
                      <span>地點：{issue.locationText}</span>
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3.5 w-3.5" />
                        通報人：{issue.reporter?.displayName || issue.reporterDisplayName || "里民"}
                        {issue.reporter?.realName ? `（${issue.reporter.realName}）` : ""}
                      </span>
                      {issue.reporter?.phone && (
                        <a
                          href={`tel:${issue.reporter.phone}`}
                          className="inline-flex items-center gap-1 text-[#1E6B52] hover:underline"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {issue.reporter.phone}
                        </a>
                      )}
                      <span>建立：{formatDateTimeTW(issue.createdAt)}</span>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openIssueEditor(issue)}
                        className="ov-btn ov-btn-primary text-sm"
                      >
                        {isExpanded ? "收合處理表單" : "更新狀態 / 回覆與完工照"}
                      </button>
                      {(issue.villageSlug || currentManaged?.villageSlug) && (
                        <Link
                          href={`/v/${issue.villageSlug || currentManaged?.villageSlug}/issues/${issue.caseNumber}`}
                          className="ov-btn ov-btn-secondary text-sm"
                        >
                          查看詳情頁
                        </Link>
                      )}
                    </div>

                    {isExpanded && (
                      <form
                        onSubmit={(e) => handleUpdateIssue(e, issue.id)}
                        className="mt-5 space-y-4 rounded-2xl border-2 border-[#CBE4D8] bg-[#FAF8F5] p-4 sm:p-5"
                      >
                        <div>
                          <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                            更新處理狀態 *
                          </label>
                          <select
                            value={nextStatus}
                            onChange={(e) =>
                              setNextStatus(e.target.value as IssueStatus)
                            }
                            className="ov-input"
                          >
                            {ALL_ISSUE_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {ISSUE_STATUS_META[st].label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                            公開回覆內容（顯示給報案人／看板）*
                          </label>
                          <textarea
                            required
                            rows={3}
                            value={replyContent}
                            onChange={(e) => setReplyContent(e.target.value)}
                            placeholder="例如：已通報區公所工務課派員修復完成，詳見下方完工照。"
                            className="ov-input min-h-[96px] py-2.5"
                          />
                        </div>

                        <div>
                          <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                            內部備註（選填，僅里辦公室管理員可見，絕不對外顯示）
                          </label>
                          <textarea
                            rows={2}
                            value={internalNote}
                            onChange={(e) => setInternalNote(e.target.value)}
                            placeholder="例如：承辦人林先生分機 1234，案號 #9981"
                            className="ov-input min-h-[72px] py-2.5"
                          />
                        </div>

                        <PhotoUploader
                          villageId={villageId}
                          ownerType="ISSUE_RESOLUTION"
                          value={resolutionPhotos}
                          onChange={setResolutionPhotos}
                          maxFiles={MAX_RESOLUTION_IMAGES}
                          label="上傳完工／處理照片（選填，最多 5 張）"
                        />

                        <button
                          type="submit"
                          disabled={updatingIssue}
                          className="ov-btn ov-btn-accent w-full sm:w-auto"
                        >
                          {updatingIssue ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              送出更新中…
                            </>
                          ) : (
                            <>
                              <Send className="h-4 w-4" />
                              儲存狀態更新與回覆
                            </>
                          )}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===== Tab 2：商家審核佇列 ===== */}
      {tab === "businesses" && (
        <section className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {ALL_BIZ_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setBizStatusFilter(st)}
                className={`min-h-[44px] rounded-xl border px-4 text-sm font-bold cursor-pointer ${
                  bizStatusFilter === st
                    ? "border-[#1E6B52] bg-[#1E6B52] text-white"
                    : "border-[#E2D9C8] bg-white text-[#1F2937] hover:bg-[#FAF8F5]"
                }`}
              >
                {BUSINESS_STATUS_META[st].shortLabel}
              </button>
            ))}
          </div>

          {loadingBiz ? (
            <div className="ov-card p-10 text-center text-[#4B5563]">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
            </div>
          ) : businesses.length === 0 ? (
            <div className="ov-card p-10 text-center text-[#4B5563]">
              此狀態目前沒有商家資料。
            </div>
          ) : (
            <div className="space-y-4">
              {businesses.map((biz) => {
                const isRejecting = rejectTargetId === biz.id;
                const busy = reviewingBizId === biz.id;
                const reason = biz.rejectionReason ?? biz.reviewNote;
                return (
                  <div key={biz.id} className="ov-card p-5 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <BusinessStatusBadge status={biz.status} />
                      <BusinessCategoryBadge category={biz.category} />
                    </div>
                    <h2 className="text-xl font-extrabold text-[#1F2937]">
                      {biz.name}
                    </h2>
                    <p className="text-sm text-[#4B5563]">{biz.description}</p>
                    <div className="text-xs font-semibold text-[#4B5563] space-y-1">
                      <p>地址：{biz.address}</p>
                      {biz.phone && <p>電話：{biz.phone}</p>}
                      {biz.businessHours && <p>營業時間：{biz.businessHours}</p>}
                      {biz.residentOffer && (
                        <p className="text-[#9A3412]">
                          里民優惠：{biz.residentOffer}
                        </p>
                      )}
                      {reason && (
                        <p className="text-[#991B1B]">
                          先前審核備註：{reason}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      {biz.status !== "APPROVED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReviewBusiness(biz.id, "APPROVE")}
                          className="ov-btn ov-btn-primary text-sm"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          核准上架
                        </button>
                      )}
                      {biz.status !== "REJECTED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRejectTargetId(isRejecting ? null : biz.id);
                            setRejectReason("");
                          }}
                          className="ov-btn ov-btn-secondary text-sm text-[#B91C1C]"
                        >
                          <XCircle className="h-4 w-4" />
                          退回修改
                        </button>
                      )}
                      {biz.status !== "ARCHIVED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReviewBusiness(biz.id, "ARCHIVE")}
                          className="ov-btn ov-btn-secondary text-sm"
                        >
                          <Archive className="h-4 w-4" />
                          下架封存
                        </button>
                      )}
                    </div>

                    {isRejecting && (
                      <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 space-y-3">
                        <label className="block text-sm font-bold text-[#991B1B]">
                          請填寫退回原因（將顯示給提交者修改後重送）*
                        </label>
                        <textarea
                          rows={2}
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="例如：請補上完整門牌地址與聯絡電話。"
                          className="ov-input min-h-[72px] py-2"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleReviewBusiness(biz.id, "REJECT", rejectReason)
                          }
                          className="ov-btn bg-[#B91C1C] text-white hover:bg-[#991B1B] text-sm"
                        >
                          確認退回
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===== Tab 3：LINE 官方帳號設定 ===== */}
      {tab === "line" && (
        <section className="space-y-5">
          {loadingLine ? (
            <div className="ov-card p-10 text-center text-[#4B5563]">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
            </div>
          ) : (
            <>
              {/* 專屬 Webhook URL */}
              <div className="ov-card p-5 sm:p-6">
                <h2 className="text-lg font-extrabold text-[#1F2937]">
                  步驟 1：複製本里專屬 Webhook 網址
                </h2>
                <p className="mt-1 text-sm text-[#4B5563]">
                  請將以下網址貼到 LINE Developers Console 的「Webhook URL」欄位並開啟 Use webhook。
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    readOnly
                    value={webhookUrl}
                    className="ov-input flex-1 bg-[#FAF8F5] font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleCopyWebhook}
                    className="ov-btn ov-btn-secondary shrink-0"
                  >
                    {copiedWebhook ? (
                      <>
                        <Check className="h-4 w-4 text-[#1E6B52]" />
                        已複製！
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        一鍵複製網址
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* 金鑰與 Push 設定表單 */}
              <form
                onSubmit={handleSaveLineConfig}
                className="ov-card p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-5 w-5 text-[#1E6B52]" />
                    <h2 className="text-lg font-extrabold text-[#1F2937]">
                      步驟 2：設定 LINE Messaging API 金鑰與推播開關
                    </h2>
                  </div>
                  {lineConfig?.lastVerifiedAt && (
                    <span className="rounded-full bg-[#D1FAE5] px-3 py-1 text-xs font-bold text-[#065F46]">
                      上次驗證通過：{formatDateTimeTW(lineConfig.lastVerifiedAt)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                      Channel ID *
                    </label>
                    <input
                      type="text"
                      required
                      value={channelId}
                      onChange={(e) => setChannelId(e.target.value)}
                      placeholder="例如：2001234567"
                      className="ov-input"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                      官方帳號 Basic ID（含 @，供一鍵綁定連結用）
                    </label>
                    <input
                      type="text"
                      value={oaBasicId}
                      onChange={(e) => setOaBasicId(e.target.value)}
                      placeholder="例如：@123abcde"
                      className="ov-input"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                    加入好友連結（選填，顯示於本里看板）
                  </label>
                  <input
                    type="url"
                    value={oaAddFriendUrl}
                    onChange={(e) => setOaAddFriendUrl(e.target.value)}
                    placeholder="https://lin.ee/..."
                    className="ov-input"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                      Channel Secret{" "}
                      {lineConfig?.hasChannelSecret && (
                        <span className="text-xs font-bold text-[#1E6B52]">
                          （已安全加密保存中）
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={channelSecret}
                      onChange={(e) => setChannelSecret(e.target.value)}
                      placeholder={
                        lineConfig?.hasChannelSecret
                          ? "若不需更換請留空"
                          : "貼上 Channel Secret"
                      }
                      className="ov-input"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                      Channel Access Token{" "}
                      {lineConfig?.hasChannelAccessToken && (
                        <span className="text-xs font-bold text-[#1E6B52]">
                          （已設定 ****{lineConfig.tokenLast4 || "****"}）
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={channelAccessToken}
                      onChange={(e) => setChannelAccessToken(e.target.value)}
                      placeholder={
                        lineConfig?.hasChannelAccessToken
                          ? "若不需更換請留空"
                          : "貼上 Channel Access Token (long-lived)"
                      }
                      className="ov-input"
                    />
                  </div>
                </div>

                {/* 開關與額度控管 */}
                <div className="space-y-3 rounded-2xl border border-[#E2D9C8] bg-[#FAF8F5] p-4">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={isWebhookActive}
                      onChange={(e) => setIsWebhookActive(e.target.checked)}
                      className="mt-1 h-5 w-5 accent-[#1E6B52]"
                    />
                    <div>
                      <p className="font-bold text-[#1F2937]">
                        啟用 LINE Webhook 自動回覆（免費 Reply API）
                      </p>
                      <p className="text-xs text-[#4B5563]">
                        開啟後，里民在 LINE 輸入案號或綁定碼時系統會免費自動回覆進度卡片。
                      </p>
                    </div>
                  </label>

                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={pushEnabled}
                      onChange={(e) => setPushEnabled(e.target.checked)}
                      className="mt-1 h-5 w-5 accent-[#1E6B52]"
                    />
                    <div>
                      <p className="font-bold text-[#1F2937]">
                        啟用個人一對一主動 Push 推播（計入 LINE 每月訊息額度）
                      </p>
                      <p className="text-xs text-[#4B5563]">
                        開啟後，更新案件狀態時會主動私訊通知已綁定的報案人；關閉時前台案件頁將自動切換為「免費輸入案號查詢」引導，不消耗個人推播額度（可搭配下方「群組公開進度自動推播」靈活控管每月免費 200 則額度）。
                      </p>
                    </div>
                  </label>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <label className="text-sm font-bold text-[#1F2937]">
                      每月 Push 推播安全上限（則）：
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100000}
                      value={monthlyPushQuota}
                      onChange={(e) =>
                        setMonthlyPushQuota(Number(e.target.value))
                      }
                      className="ov-input max-w-[140px]"
                    />
                    <span className="text-xs font-semibold text-[#4B5563]">
                      本月已發送：{lineConfig?.monthlyPushCount ?? 0} 則
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="submit"
                    disabled={savingLine}
                    className="ov-btn ov-btn-primary flex-1 sm:flex-none"
                  >
                    {savingLine ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        加密儲存中…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        儲存 LINE 設定
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={testingLine}
                    onClick={handleTestLine}
                    className="ov-btn ov-btn-secondary flex-1 sm:flex-none"
                  >
                    {testingLine ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        連線測試中…
                      </>
                    ) : (
                      <>
                        <PlugZap className="h-4 w-4 text-[#1E6B52]" />
                        測試 LINE 連線
                      </>
                    )}
                  </button>
                </div>
              </form>

              {/* 步驟 3：LINE 群組公開進度自動推播 */}
              <div className="ov-card p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="h-5 w-5 text-[#1E6B52]" />
                    <h2 className="text-lg font-extrabold text-[#1F2937]">
                      步驟 3：LINE 群組公開進度自動推播
                    </h2>
                  </div>
                  {lineConfig?.hasNotifyGroup ? (
                    <span className="rounded-full bg-[#D1FAE5] px-3 py-1 text-xs font-bold text-[#065F46]">
                      已綁定推播群組
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#F3EFE8] px-3 py-1 text-xs font-bold text-[#4B5563]">
                      尚未綁定群組
                    </span>
                  )}
                </div>

                <div className="rounded-2xl border border-[#CBE4D8] bg-[#F2FBF7] p-4 text-xs leading-relaxed text-[#14503D]">
                  <p className="font-bold">隱私與額度保護原則：</p>
                  <p className="mt-1">
                    僅推播「<strong>公開案件</strong>」的狀態異動與里辦公處回覆；
                    <strong>不公開案件絕不會推播或顯示於任何群組</strong>。
                    群組推播與報案人一對一推播共用本里每月 Push 推播安全上限。
                  </p>
                </div>

                {/* 目前綁定狀態與解除按鈕 */}
                <div className="flex flex-col gap-3 rounded-2xl border border-[#E2D9C8] bg-[#FAF8F5] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-bold text-[#4B5563]">
                      目前綁定的推播群組
                    </p>
                    {lineConfig?.hasNotifyGroup ? (
                      <p className="mt-1 text-base font-extrabold text-[#1F2937]">
                        {lineConfig.notifyGroupName || "已綁定 LINE 群組"}
                        {lineConfig.notifyGroupIdLast4 && (
                          <span className="ml-2 font-mono text-xs font-semibold text-[#4B5563]">
                            (ID ****{lineConfig.notifyGroupIdLast4})
                          </span>
                        )}
                      </p>
                    ) : (
                      <p className="mt-1 text-sm font-semibold text-[#6B7280]">
                        尚未綁定（請使用下方按鈕產生群組綁定指令）
                      </p>
                    )}
                  </div>

                  {lineConfig?.hasNotifyGroup && (
                    <button
                      type="button"
                      disabled={clearingGroup}
                      onClick={handleClearNotifyGroup}
                      className="ov-btn ov-btn-secondary shrink-0 text-sm text-[#B91C1C]"
                    >
                      {clearingGroup ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          解除中…
                        </>
                      ) : (
                        <>
                          <Unlink className="h-4 w-4" />
                          一鍵解除綁定
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* 群組推播開關 */}
                <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#E2D9C8] bg-[#FAF8F5] p-4">
                  <input
                    type="checkbox"
                    disabled={togglingGroupPush || !lineConfig?.channelId}
                    checked={groupPushEnabled}
                    onChange={(e) =>
                      void handleToggleGroupPush(e.target.checked)
                    }
                    className="mt-1 h-5 w-5 accent-[#1E6B52]"
                  />
                  <div>
                    <p className="font-bold text-[#1F2937]">
                      啟用群組公開案件進度自動推播
                    </p>
                    <p className="text-xs text-[#4B5563]">
                      開啟後，每當您更新公開案件狀態並回覆時，系統將自動推送進度卡片至已綁定的 LINE 群組。
                    </p>
                  </div>
                </label>

                {/* 產生群組綁定指令 */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={creatingGroupToken || !lineConfig?.channelId}
                      onClick={handleCreateGroupBindToken}
                      className="ov-btn ov-btn-primary text-sm"
                    >
                      {creatingGroupToken ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          產生指令中…
                        </>
                      ) : (
                        <>
                          <KeyRound className="h-4 w-4" />
                          產生群組綁定指令
                        </>
                      )}
                    </button>
                    {!lineConfig?.channelId && (
                      <span className="text-xs font-semibold text-[#B45309]">
                        請先完成上方步驟 2 並儲存 LINE 設定後再產生綁定指令。
                      </span>
                    )}
                  </div>

                  {groupBindToken && (
                    <div className="rounded-2xl border-2 border-[#1E6B52] bg-[#F2FBF7] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-extrabold text-[#14503D]">
                          一次性群組綁定指令（10 分鐘內有效）
                        </p>
                        <span className="text-xs font-bold text-[#4B5563]">
                          有效期限：{formatDateTimeTW(groupBindToken.expiresAt)}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          readOnly
                          value={groupBindToken.commandText}
                          className="ov-input flex-1 bg-white font-mono text-base font-extrabold text-[#14503D]"
                        />
                        <button
                          type="button"
                          onClick={handleCopyGroupCmd}
                          className="ov-btn ov-btn-primary shrink-0"
                        >
                          {copiedGroupCmd ? (
                            <>
                              <Check className="h-4 w-4" />
                              已複製指令！
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" />
                              一鍵複製指令
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-[#4B5563]">
                    <li>
                      請先至 LINE Official Account Manager 開啟「允許機器人加入群組或多人聊天室」，並將本里 LINE 官方帳號邀請進入欲推播的里民群組。
                    </li>
                    <li>
                      點擊上方「產生群組綁定指令」並複製完整指令（格式為{" "}
                      <code className="font-mono font-bold text-[#1F2937]">
                        綁定群組 GRP-XXXXXXXX
                      </code>
                      ）。
                    </li>
                    <li>
                      於該 LINE 群組聊天室中直接貼上並傳送，收到官方帳號回覆「已成功綁定本群組」後，重新整理本頁即可看到群組名稱並開始自動推播。
                    </li>
                  </ol>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}
