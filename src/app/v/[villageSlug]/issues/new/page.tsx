"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { IssueCategory } from "@prisma/client";
import {
  ArrowLeft,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Send,
  ShieldCheck,
} from "lucide-react";
import { ISSUE_CATEGORY_META, MAX_ISSUE_IMAGES } from "@/lib/constants";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, type VillageSummary } from "@/components/api-client";
import {
  PhotoUploader,
  type UploadedPhoto,
} from "@/components/PhotoUploader";

const CATEGORY_LIST = Object.keys(ISSUE_CATEGORY_META) as IssueCategory[];

export default function NewIssuePage() {
  const params = useParams<{ villageSlug: string }>();
  const router = useRouter();
  const villageSlug = params.villageSlug;
  const { user, loading: authLoading } = useAuth();

  const [village, setVillage] = useState<VillageSummary | null>(null);
  const [category, setCategory] = useState<IssueCategory>("ROAD_TRAFFIC");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [locationText, setLocationText] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const draftKey = `ourvillage-issue-draft-${villageSlug}`;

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

  // 還原暫存草稿（防拍照跳離遺失）
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw) as {
        category?: IssueCategory;
        title?: string;
        description?: string;
        locationText?: string;
        isPrivate?: boolean;
      };
      if (draft.category) setCategory(draft.category);
      if (draft.title) setTitle(draft.title);
      if (draft.description) setDescription(draft.description);
      if (draft.locationText) setLocationText(draft.locationText);
      if (typeof draft.isPrivate === "boolean") setIsPrivate(draft.isPrivate);
    } catch {
      // ignore
    }
  }, [draftKey]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        draftKey,
        JSON.stringify({ category, title, description, locationText, isPrivate })
      );
    } catch {
      // ignore
    }
  }, [draftKey, category, title, description, locationText, isPrivate]);

  if (authLoading) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
      </main>
    );
  }

  if (!user) {
    const callbackUrl = `/v/${villageSlug}/issues/new`;
    return (
      <main className="mx-auto max-w-lg px-4 py-10">
        <div className="ov-card p-6 text-center sm:p-8">
          <h1 className="text-2xl font-extrabold text-[#1F2937]">
            請先登入，方便隨時追蹤處理進度
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            登入後即可通報{village ? `「${village.name}」` : "本里"}問題、上傳現場照片，並接收里長回覆通知。
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
              className="ov-btn ov-btn-primary w-full"
            >
              <LogIn className="h-5 w-5" />
              前往登入 / 註冊
            </Link>
            <Link
              href={`/v/${villageSlug}`}
              className="ov-btn ov-btn-secondary w-full"
            >
              先回到本里看板
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!title.trim() || !description.trim() || !locationText.trim()) {
      setErrorMsg("請完整填寫標題、詳細說明與發生地點。");
      return;
    }

    setSubmitting(true);
    const res = await apiFetch<{
      id: string;
      caseNumber: string;
    }>(`/api/villages/${villageSlug}/issues`, {
      method: "POST",
      body: JSON.stringify({
        category,
        title: title.trim(),
        description: description.trim(),
        locationText: locationText.trim(),
        isPublic: !isPrivate,
        mediaIds: photos.map((p) => p.mediaId),
      }),
    });
    setSubmitting(false);

    if (!res.ok || !res.data?.caseNumber) {
      setErrorMsg(res.error?.message ?? "送出通報失敗，請檢查欄位後再試。");
      return;
    }

    try {
      window.sessionStorage.removeItem(draftKey);
    } catch {
      // ignore
    }

    router.push(
      `/v/${villageSlug}/issues/${res.data.caseNumber}?created=1`
    );
  };

  return (
    <main className="mx-auto max-w-2xl px-4 py-6 sm:py-8">
      <Link
        href={`/v/${villageSlug}`}
        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#1E6B52] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        回到 {village ? `${village.district} ${village.name}` : "本里"} 看板
      </Link>

      <div className="ov-card mt-3 p-5 sm:p-8">
        <h1 className="text-2xl font-extrabold text-[#1F2937]">
          我要反應問題
        </h1>
        <p className="mt-1.5 text-sm text-[#4B5563]">
          通報對象：
          <strong className="text-[#14503D]">
            {village
              ? `${village.city}${village.district} ${village.name}`
              : villageSlug}
          </strong>
          。公開案件會自動隱藏您的真實姓名與電話，僅顯示暱稱「{user.displayName}」。
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {/* 問題分類 */}
          <div>
            <label
              htmlFor="issue-category"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              1. 問題分類 <span className="text-[#B91C1C]">*</span>
            </label>
            <select
              id="issue-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as IssueCategory)}
              className="ov-input"
            >
              {CATEGORY_LIST.map((cat) => (
                <option key={cat} value={cat}>
                  {ISSUE_CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
          </div>

          {/* 標題 */}
          <div>
            <label
              htmlFor="issue-title"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              2. 問題簡短標題 <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="issue-title"
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：仁愛路三段 12 巷口路燈不亮"
              className="ov-input"
            />
          </div>

          {/* 地點文字 */}
          <div>
            <label
              htmlFor="issue-location"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              3. 發生地點或附近門牌 <span className="text-[#B91C1C]">*</span>
            </label>
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6B7280]" />
              <input
                id="issue-location"
                type="text"
                required
                maxLength={255}
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="例如：龍安國小側門轉角處 / 仁愛路三段 12 巷 5 號前"
                className="ov-input pl-10"
              />
            </div>
          </div>

          {/* 詳細說明 */}
          <div>
            <label
              htmlFor="issue-desc"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              4. 詳細說明 <span className="text-[#B91C1C]">*</span>
            </label>
            <textarea
              id="issue-desc"
              required
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="請描述您看到的狀況、持續多久或是否影響通行安全，越清楚越方便里辦公室協助處理。"
              className="ov-input min-h-[130px] py-3"
            />
          </div>

          {/* 多圖上傳 */}
          {village && (
            <PhotoUploader
              villageId={village.id}
              ownerType="ISSUE_REPORT"
              value={photos}
              onChange={setPhotos}
              maxFiles={MAX_ISSUE_IMAGES}
              label="5. 上傳現場照片（選填，最多 5 張）"
            />
          )}

          {/* 不公開勾選（整塊可點大熱區） */}
          <label
            htmlFor="issue-private"
            className={`flex cursor-pointer items-start gap-3.5 rounded-2xl border-2 p-4 transition-colors ${
              isPrivate
                ? "border-[#1E6B52] bg-[#E6F4EE]/70"
                : "border-[#E2D9C8] bg-[#FAF8F5] hover:bg-[#F3EFE8]"
            }`}
          >
            <input
              id="issue-private"
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="mt-1 h-6 w-6 shrink-0 accent-[#1E6B52] cursor-pointer"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-extrabold text-[#1F2937]">
                <Lock className="h-4 w-4 text-[#1E6B52]" />
                <span>設為不公開（只有您和里長／里幹事看得到）</span>
              </div>
              <p className="text-sm text-[#4B5563]">
                若涉及鄰里敏感糾紛、住家隱私或個人協助需求，請勾選此項。不公開案件不會出現在公開看板，其他人即使拿到案號也無法查看內容。
              </p>
            </div>
          </label>

          <div className="flex items-start gap-2 rounded-xl bg-[#F3EFE8] p-3.5 text-xs text-[#4B5563]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1E6B52]" />
            <span>
              即使選擇公開，系統也會自動隱藏您的真實姓名與電話；若需要里辦公室電話聯繫，可於「個人中心」補填聯絡電話（僅管理者可見）。
            </span>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-4 py-3 text-sm font-semibold text-[#991B1B]"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="ov-btn ov-btn-accent w-full text-base"
          >
            {submitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                正在送出通報…
              </>
            ) : (
              <>
                <Send className="h-5 w-5" />
                送出問題通報
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  );
}
