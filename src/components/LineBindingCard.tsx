"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  BellOff,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  RefreshCw,
  Unlink,
} from "lucide-react";
import { useAuth } from "./AuthProvider";
import { apiFetch, copyToClipboard } from "./api-client";

interface BindingStatus {
  bound: boolean;
  isBound?: boolean;
  isSubscribed?: boolean;
  boundAt?: string | null;
  oaBasicId?: string | null;
  oaDisplayName?: string | null;
  oaAddFriendUrl?: string | null;
  isConfigured?: boolean;
  pushEnabled?: boolean;
}

interface BindTokenResponse {
  code: string;
  expiresAt: string;
  deepLink: string | null;
  oaBasicId?: string | null;
}

export interface LineOaInfo {
  isConfigured?: boolean;
  isEnabled?: boolean;
  oaBasicId?: string | null;
  oaDisplayName?: string | null;
  oaAddFriendUrl?: string | null;
  pushEnabled?: boolean;
}

export function LineBindingCard({
  villageSlug,
  villageName,
  caseNumber,
  lineOa,
  callbackUrl,
}: {
  villageSlug: string;
  villageName?: string;
  caseNumber?: string;
  lineOa?: LineOaInfo | null;
  callbackUrl?: string;
}) {
  const { user, loading: authLoading } = useAuth();
  const [status, setStatus] = useState<BindingStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [tokenData, setTokenData] = useState<BindTokenResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedQuery, setCopiedQuery] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isConfigured = Boolean(lineOa?.isConfigured);
  const pushEnabled = Boolean(lineOa?.pushEnabled);

  const loadBinding = useCallback(async () => {
    if (!user) return;
    setLoadingStatus(true);
    const res = await apiFetch<BindingStatus>(
      `/api/villages/${villageSlug}/line/binding`,
      { cache: "no-store" }
    );
    if (res.ok && res.data) {
      setStatus(res.data);
    }
    setLoadingStatus(false);
  }, [user, villageSlug]);

  useEffect(() => {
    if (isConfigured && pushEnabled && !authLoading && user) {
      void loadBinding();
    }
  }, [isConfigured, pushEnabled, authLoading, user, loadBinding]);

  // 情況 1：本里尚未啟用 LINE 官方帳號，直接不渲染
  if (!isConfigured) {
    return null;
  }

  // 情況 2：已啟用 LINE 官方帳號但關閉一對一主動 Push 推播 → 顯示免費查案引導卡片
  if (!pushEnabled) {
    const queryText = caseNumber ? `查進度 ${caseNumber}` : "查進度";
    const trimmedBasicId = lineOa?.oaBasicId?.trim() ?? "";
    const basicIdWithAt = trimmedBasicId
      ? trimmedBasicId.startsWith("@")
        ? trimmedBasicId
        : `@${trimmedBasicId}`
      : "";
    const oaMessageDeepLink = basicIdWithAt
      ? `https://line.me/R/oaMessage/${basicIdWithAt}/?${encodeURIComponent(queryText)}`
      : null;
    const addFriendUrl = lineOa?.oaAddFriendUrl?.trim() || null;
    const primaryLinkUrl = oaMessageDeepLink || addFriendUrl;
    const primaryLinkLabel = oaMessageDeepLink
      ? "一鍵開啟 LINE 查詢進度"
      : "加入本里 LINE 官方帳號";

    const handleCopyQuery = async () => {
      const ok = await copyToClipboard(queryText);
      if (ok) {
        setCopiedQuery(true);
        setTimeout(() => setCopiedQuery(false), 2500);
      }
    };

    return (
      <section className="ov-card border-2 border-[#B7E4C7] bg-[#F4FBF7] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#06C755] text-white">
            <MessageCircle className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-extrabold text-[#1F2937]">
              在{villageName ? `「${villageName}」` : "本里"} LINE 官方帳號免費查詢進度
            </h3>
            <p className="mt-1 text-sm text-[#4B5563]">
              加入本里 LINE 官方帳號後，傳送「{queryText}」即可隨時免費查詢最新處理進度。
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {primaryLinkUrl && (
            <a
              href={primaryLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ov-btn ov-btn-line flex-1 sm:flex-none"
            >
              <ExternalLink className="h-5 w-5" />
              {primaryLinkLabel}
            </a>
          )}
          <button
            type="button"
            onClick={handleCopyQuery}
            className="ov-btn ov-btn-secondary flex-1 sm:flex-none"
          >
            {copiedQuery ? (
              <>
                <Check className="h-4 w-4 text-[#1E6B52]" />
                已複製查詢指令！
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                複製「{queryText}」
              </>
            )}
          </button>
        </div>

        <p className="mt-3 text-xs text-[#4B5563]">
          若按鈕未自動帶入文字，可先點「複製」後貼到本里 LINE 官方帳號聊天室傳送即可免費查詢。
        </p>
      </section>
    );
  }

  const isBound = Boolean(status?.bound ?? status?.isBound);
  const isSubscribed = Boolean(status?.isSubscribed);

  const handleGenerateToken = async () => {
    setErrorMsg(null);
    setGenerating(true);
    const res = await apiFetch<BindTokenResponse>(
      `/api/villages/${villageSlug}/line/bind-token`,
      { method: "POST" }
    );
    setGenerating(false);

    if (res.ok && res.data) {
      setTokenData(res.data);
    } else {
      setErrorMsg(res.error?.message ?? "無法產生綁定碼，請確認本里已設定 LINE 官方帳號。");
    }
  };

  const handleCopyCode = async () => {
    if (!tokenData?.code) return;
    const ok = await copyToClipboard(`綁定 ${tokenData.code}`);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleToggleSubscribe = async () => {
    setToggling(true);
    setErrorMsg(null);
    const res = await apiFetch<BindingStatus>(
      `/api/villages/${villageSlug}/line/binding`,
      {
        method: "PATCH",
        body: JSON.stringify({ isSubscribed: !isSubscribed }),
      }
    );
    setToggling(false);
    if (res.ok) {
      await loadBinding();
    } else {
      setErrorMsg(res.error?.message ?? "更新推播設定失敗，請稍後再試。");
    }
  };

  const handleUnbind = async () => {
    if (!window.confirm("確定要解除本里 LINE 進度推播綁定嗎？")) return;
    setToggling(true);
    setErrorMsg(null);
    const res = await apiFetch(`/api/villages/${villageSlug}/line/binding`, {
      method: "DELETE",
    });
    setToggling(false);
    if (res.ok) {
      setTokenData(null);
      await loadBinding();
    } else {
      setErrorMsg(res.error?.message ?? "解除綁定失敗，請稍後再試。");
    }
  };

  return (
    <section className="ov-card border-2 border-[#B7E4C7] bg-[#F4FBF7] p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#06C755] text-white">
          <MessageCircle className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-extrabold text-[#1F2937]">
            綁定{villageName ? `「${villageName}」` : "本里"} LINE 接收進度通知
          </h3>
          <p className="mt-1 text-sm text-[#4B5563]">
            完成綁定後，當里長或里幹事更新案件狀態、回覆處理進度時，系統會透過本里 LINE 官方帳號通知您。
          </p>
        </div>
      </div>

      {!authLoading && !user ? (
        <div className="mt-4">
          <Link
            href={`/login${callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ""}`}
            className="ov-btn ov-btn-line w-full sm:w-auto"
          >
            請先登入以綁定 LINE 通知
          </Link>
        </div>
      ) : loadingStatus ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-[#4B5563]">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在確認您的綁定狀態…
        </div>
      ) : isBound ? (
        <div className="mt-4 space-y-3 rounded-xl border border-[#CBE4D8] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#14503D]">
              <Check className="h-5 w-5 text-[#06C755]" />
              <span>已完成本里 LINE 通知綁定</span>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                isSubscribed
                  ? "bg-[#D1FAE5] text-[#065F46]"
                  : "bg-gray-100 text-gray-700"
              }`}
            >
              {isSubscribed ? "推播通知：開啟中" : "推播通知：已暫停"}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleToggleSubscribe}
              disabled={toggling}
              className="ov-btn ov-btn-secondary flex-1 sm:flex-none"
            >
              {isSubscribed ? (
                <>
                  <BellOff className="h-4 w-4" />
                  暫停推播通知
                </>
              ) : (
                <>
                  <Bell className="h-4 w-4 text-[#1E6B52]" />
                  重新開啟推播
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleUnbind}
              disabled={toggling}
              className="ov-btn ov-btn-secondary text-[#B91C1C]"
            >
              <Unlink className="h-4 w-4" />
              解除綁定
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {!tokenData ? (
            <button
              type="button"
              onClick={handleGenerateToken}
              disabled={generating}
              className="ov-btn ov-btn-line w-full sm:w-auto"
            >
              {generating ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  產生綁定碼中…
                </>
              ) : (
                <>
                  <MessageCircle className="h-5 w-5" />
                  產生一鍵綁定通知碼
                </>
              )}
            </button>
          ) : (
            <div className="space-y-3 rounded-xl border border-[#CBE4D8] bg-white p-4">
              <div>
                <p className="text-sm font-bold text-[#1F2937]">
                  您的專屬進度通知綁定碼（10 分鐘內有效）：
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="rounded-lg bg-[#F3EFE8] px-3 py-2 text-lg font-extrabold tracking-wider text-[#14503D]">
                    {tokenData.code}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="ov-btn ov-btn-secondary text-sm"
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4 text-[#1E6B52]" />
                        已複製！
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        複製綁定指令
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                {tokenData.deepLink && (
                  <a
                    href={tokenData.deepLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ov-btn ov-btn-line flex-1"
                  >
                    <ExternalLink className="h-5 w-5" />
                    一鍵開啟本里 LINE 送出綁定
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void loadBinding()}
                  className="ov-btn ov-btn-secondary"
                >
                  <RefreshCw className="h-4 w-4" />
                  我已送出，重新檢查狀態
                </button>
              </div>

              <p className="text-xs text-[#4B5563]">
                若按鈕未自動帶入文字，請先點「複製綁定指令」，再到本里 LINE 官方帳號「一對一聊天室」貼上傳送即可（請勿貼在群組）。
              </p>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-3 py-2 text-sm font-semibold text-[#991B1B]"
        >
          {errorMsg}
        </p>
      )}
    </section>
  );
}
