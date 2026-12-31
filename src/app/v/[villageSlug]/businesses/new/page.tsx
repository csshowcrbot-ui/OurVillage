"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { BusinessCategory } from "@prisma/client";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LogIn,
  Send,
  Store,
} from "lucide-react";
import { BUSINESS_CATEGORY_META, MAX_BUSINESS_IMAGES } from "@/lib/constants";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, type VillageSummary } from "@/components/api-client";
import {
  PhotoUploader,
  type UploadedPhoto,
} from "@/components/PhotoUploader";

const CATEGORY_LIST = Object.keys(BUSINESS_CATEGORY_META) as BusinessCategory[];

export default function NewBusinessPage() {
  const params = useParams<{ villageSlug: string }>();
  const villageSlug = params.villageSlug;
  const { user, loading: authLoading } = useAuth();

  const [village, setVillage] = useState<VillageSummary | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<BusinessCategory>("FOOD_DRINK");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [businessHours, setBusinessHours] = useState("");
  const [phone, setPhone] = useState("");
  const [lineOfficialUrl, setLineOfficialUrl] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [residentOffer, setResidentOffer] = useState("");
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  if (authLoading) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
      </main>
    );
  }

  if (!user) {
    const callbackUrl = `/v/${villageSlug}/businesses/new`;
    return (
      <main className="mx-auto max-w-lg px-4 py-10">
        <div className="ov-card p-6 text-center sm:p-8">
          <h1 className="text-2xl font-extrabold text-[#1F2937]">
            請先登入再登錄工作室／商家
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            登入後即可提交店家資訊，審核上架後也能隨時回來修改營業時間或里民優惠。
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
              href={`/v/${villageSlug}/businesses`}
              className="ov-btn ov-btn-secondary w-full"
            >
              回到商家黃頁
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (submittedId) {
    return (
      <main className="mx-auto max-w-lg px-4 py-10">
        <div className="ov-card border-2 border-[#10B981] bg-[#F4FBF7] p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#D1FAE5] text-[#065F46]">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold text-[#1F2937]">
            已送出，等待里辦公室審核上架
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
            感謝您登錄「{name}」！里長或里幹事審核通過後，將立即顯示於本里商家黃頁。您也可以隨時到「個人中心」查看審核狀態。
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <Link
              href={`/v/${villageSlug}/businesses/${submittedId}`}
              className="ov-btn ov-btn-primary w-full"
            >
              查看我提交的商家頁面
            </Link>
            <Link href="/me" className="ov-btn ov-btn-secondary w-full">
              前往個人中心查看審核進度
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    const res = await apiFetch<{ business?: { id: string }; id?: string }>(
      `/api/villages/${villageSlug}/businesses`,
      {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          category,
          description: description.trim(),
          address: address.trim(),
          businessHours: businessHours.trim() || undefined,
          phone: phone.trim() || undefined,
          lineOfficialUrl: lineOfficialUrl.trim() || undefined,
          websiteUrl: websiteUrl.trim() || undefined,
          residentOffer: residentOffer.trim() || undefined,
          mediaIds: photos.map((p) => p.mediaId),
        }),
      }
    );
    setSubmitting(false);

    const createdId = res.data?.business?.id ?? res.data?.id;
    if (!res.ok || !createdId) {
      setErrorMsg(res.error?.message ?? "提交失敗，請檢查欄位格式後重試。");
      return;
    }

    setSubmittedId(createdId);
  };

  return (
    <main className="mx-auto max-w-2xl px-4 py-6 sm:py-8">
      <Link
        href={`/v/${villageSlug}/businesses`}
        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#1E6B52] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        回到本里商家黃頁
      </Link>

      <div className="ov-card mt-3 p-5 sm:p-8">
        <div className="flex items-center gap-2.5">
          <Store className="h-6 w-6 text-[#C25517]" />
          <h1 className="text-2xl font-extrabold text-[#1F2937]">
            登錄我的工作室／商家
          </h1>
        </div>
        <p className="mt-1.5 text-sm text-[#4B5563]">
          刊登至：
          <strong className="text-[#14503D]">
            {village
              ? `${village.city}${village.district} ${village.name}`
              : villageSlug}
          </strong>
          。送出後將由里辦公室審核上架，審核通過後您仍可隨時自行編輯更新。
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-name"
                className="mb-1.5 block font-bold text-[#1F2937]"
              >
                店家／工作室名稱 <span className="text-[#B91C1C]">*</span>
              </label>
              <input
                id="biz-name"
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：阿福水電行、小日子手沖咖啡"
                className="ov-input"
              />
            </div>

            <div>
              <label
                htmlFor="biz-category"
                className="mb-1.5 block font-bold text-[#1F2937]"
              >
                分類 <span className="text-[#B91C1C]">*</span>
              </label>
              <select
                id="biz-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as BusinessCategory)
                }
                className="ov-input"
              >
                {CATEGORY_LIST.map((cat) => (
                  <option key={cat} value={cat}>
                    {BUSINESS_CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="biz-desc"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              店家簡介與服務項目 <span className="text-[#B91C1C]">*</span>
            </label>
            <textarea
              id="biz-desc"
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="介紹您的拿手服務、特色餐點或預約方式…"
              className="ov-input min-h-[120px] py-3"
            />
          </div>

          <div>
            <label
              htmlFor="biz-address"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              營業地址 <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="biz-address"
              type="text"
              required
              maxLength={255}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="例如：台北市大安區新生南路二段 30 巷 8 號"
              className="ov-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-hours"
                className="mb-1.5 block font-bold text-[#1F2937]"
              >
                營業時間（選填）
              </label>
              <input
                id="biz-hours"
                type="text"
                maxLength={255}
                value={businessHours}
                onChange={(e) => setBusinessHours(e.target.value)}
                placeholder="例如：週二至週日 10:00-20:00"
                className="ov-input"
              />
            </div>

            <div>
              <label
                htmlFor="biz-phone"
                className="mb-1.5 block font-bold text-[#1F2937]"
              >
                聯絡電話（選填）
              </label>
              <input
                id="biz-phone"
                type="tel"
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="例如：02-2345-6789"
                className="ov-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-line"
                className="mb-1.5 block font-bold text-[#1F2937]"
              >
                LINE 聯絡連結（選填）
              </label>
              <input
                id="biz-line"
                type="url"
                maxLength={255}
                value={lineOfficialUrl}
                onChange={(e) => setLineOfficialUrl(e.target.value)}
                placeholder="https://lin.ee/..."
                className="ov-input"
              />
            </div>

            <div>
              <label
                htmlFor="biz-web"
                className="mb-1.5 block font-bold text-[#1F2937]"
              >
                網站或粉專連結（選填）
              </label>
              <input
                id="biz-web"
                type="url"
                maxLength={255}
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://..."
                className="ov-input"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="biz-offer"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              里民專屬優惠（選填）
            </label>
            <input
              id="biz-offer"
              type="text"
              maxLength={255}
              value={residentOffer}
              onChange={(e) => setResidentOffer(e.target.value)}
              placeholder="例如：出示咱的里頁面消費享 9 折優惠"
              className="ov-input"
            />
          </div>

          {village && (
            <PhotoUploader
              villageId={village.id}
              ownerType="BUSINESS_GALLERY"
              value={photos}
              onChange={setPhotos}
              maxFiles={MAX_BUSINESS_IMAGES}
              label="店面或作品照片（選填，最多 5 張）"
            />
          )}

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
                正在送出審核…
              </>
            ) : (
              <>
                <Send className="h-5 w-5" />
                送出商家資料等待審核
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  );
}
