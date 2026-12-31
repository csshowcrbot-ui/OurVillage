"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { BusinessCategory } from "@prisma/client";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Gift,
  Globe,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Store,
} from "lucide-react";
import { BUSINESS_CATEGORY_META } from "@/lib/constants";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, type BusinessItem } from "@/components/api-client";
import { BusinessStatusBadge } from "@/components/StatusBadge";
import { BusinessCategoryBadge } from "@/components/CategoryBadge";

const CATEGORY_LIST = Object.keys(BUSINESS_CATEGORY_META) as BusinessCategory[];

export default function BusinessDetailPage() {
  const params = useParams<{ villageSlug: string; businessId: string }>();
  const { villageSlug, businessId } = params;
  const { user, isVillageAdminFor } = useAuth();

  const [biz, setBiz] = useState<BusinessItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // 編輯表單狀態
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<BusinessCategory>("OTHER");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [businessHours, setBusinessHours] = useState("");
  const [phone, setPhone] = useState("");
  const [lineOfficialUrl, setLineOfficialUrl] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [residentOffer, setResidentOffer] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadBiz = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    const res = await apiFetch<
      { business?: BusinessItem } & Partial<BusinessItem>
    >(`/api/villages/${villageSlug}/businesses/${businessId}`, {
      cache: "no-store",
    });
    const b = res.ok
      ? (res.data?.business ?? (res.data?.id ? (res.data as BusinessItem) : null))
      : null;
    if (b) {
      setBiz(b);
      setName(b.name);
      setCategory(b.category);
      setDescription(b.description);
      setAddress(b.address);
      setBusinessHours(b.businessHours ?? "");
      setPhone(b.phone ?? "");
      setLineOfficialUrl(b.lineOfficialUrl ?? "");
      setWebsiteUrl(b.websiteUrl ?? "");
      setResidentOffer(b.residentOffer ?? "");
    } else {
      setNotFound(true);
    }
    setLoading(false);
  }, [villageSlug, businessId]);

  useEffect(() => {
    void loadBiz();
  }, [loadBiz]);

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
      </main>
    );
  }

  if (notFound || !biz) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <div className="ov-card p-8 text-center">
          <h1 className="text-2xl font-extrabold text-[#1F2937]">
            找不到此商家資料
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            此商家可能尚未審核上架或已下架。
          </p>
          <Link
            href={`/v/${villageSlug}/businesses`}
            className="ov-btn ov-btn-primary mt-5"
          >
            回到本里商家黃頁
          </Link>
        </div>
      </main>
    );
  }

  const isOwner = Boolean(
    biz.isOwner ||
      biz.canEdit ||
      (user && (biz.ownerId === user.id || biz.owner?.id === user.id))
  );
  const canEdit =
    (isOwner || isVillageAdminFor(biz.villageId)) && biz.status !== "ARCHIVED";
  const reason = biz.rejectionReason ?? biz.reviewNote;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(biz.address)}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSaving(true);

    const res = await apiFetch<{ business?: BusinessItem } & BusinessItem>(
      `/api/villages/${villageSlug}/businesses/${businessId}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          category,
          description: description.trim(),
          address: address.trim(),
          businessHours: businessHours.trim() || null,
          phone: phone.trim() || null,
          lineOfficialUrl: lineOfficialUrl.trim() || null,
          websiteUrl: websiteUrl.trim() || null,
          residentOffer: residentOffer.trim() || null,
        }),
      }
    );
    setSaving(false);

    if (res.ok) {
      setNotice({
        type: "ok",
        text:
          biz.status === "REJECTED"
            ? "已更新並重新送審，請等待里辦公室審核！"
            : "商家資料已更新完成！",
      });
      setEditing(false);
      await loadBiz();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "更新失敗，請稍後再試。",
      });
    }
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8 space-y-6">
      <Link
        href={`/v/${villageSlug}/businesses`}
        className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#1E6B52] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        回到本里商家黃頁
      </Link>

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

      {/* 審核狀態提醒（非已上架時顯示） */}
      {biz.status !== "APPROVED" && (
        <div className="ov-card border-2 border-amber-400 bg-amber-50 p-4 space-y-2">
          <div className="flex items-center gap-2">
            <BusinessStatusBadge status={biz.status} />
            <span className="text-sm font-bold text-amber-900">
              目前尚未公開顯示於黃頁
            </span>
          </div>
          {biz.status === "REJECTED" && reason && (
            <p className="text-sm text-[#991B1B]">
              <strong>退回原因：</strong>
              {reason}（請點擊下方「編輯商家資料」修改後重新送審）
            </p>
          )}
        </div>
      )}

      {/* 商家資訊主卡片 */}
      <article className="ov-card overflow-hidden">
        {biz.media && biz.media.length > 0 && (
          <div className="grid grid-cols-1 gap-1 bg-[#F3EFE8] sm:grid-cols-2">
            {biz.media.slice(0, 4).map((m, idx) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={m.id}
                src={m.url}
                alt={`${biz.name} 照片 ${idx + 1}`}
                className={`w-full object-cover ${
                  biz.media!.length === 1 ? "h-64 sm:col-span-2" : "h-52"
                }`}
              />
            ))}
          </div>
        )}

        <div className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <BusinessCategoryBadge category={biz.category} />
              <BusinessStatusBadge status={biz.status} short />
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setEditing((e) => !e)}
                className="ov-btn ov-btn-secondary text-sm"
              >
                <Edit3 className="h-4 w-4" />
                {editing ? "取消編輯" : "編輯商家資料"}
              </button>
            )}
          </div>

          <h1 className="mt-3 text-3xl font-extrabold text-[#1F2937]">
            {biz.name}
          </h1>

          {biz.residentOffer && (
            <div className="mt-4 flex items-start gap-2.5 rounded-2xl border-2 border-[#F5D3B8] bg-[#FDF0E6] p-4 text-[#9A3412]">
              <Gift className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="text-xs font-extrabold uppercase">里民專屬優惠</p>
                <p className="mt-0.5 font-bold">{biz.residentOffer}</p>
              </div>
            </div>
          )}

          <p className="mt-5 whitespace-pre-wrap text-base leading-relaxed text-[#1F2937]">
            {biz.description}
          </p>

          <div className="mt-6 space-y-3 border-t border-[#E2D9C8] pt-5 text-sm">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B52]" />
              <div>
                <p className="font-bold text-[#1F2937]">{biz.address}</p>
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex items-center gap-1 font-bold text-[#1E6B52] hover:underline"
                >
                  在 Google 地圖開啟導航
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {biz.businessHours && (
              <div className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B52]" />
                <p className="font-semibold text-[#1F2937]">
                  營業時間：{biz.businessHours}
                </p>
              </div>
            )}
          </div>

          {/* 一鍵聯絡按鈕列 */}
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            {biz.phone && (
              <a
                href={`tel:${biz.phone}`}
                className="ov-btn ov-btn-primary flex-1"
              >
                <Phone className="h-5 w-5" />
                撥打電話：{biz.phone}
              </a>
            )}
            {biz.lineOfficialUrl && (
              <a
                href={biz.lineOfficialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ov-btn ov-btn-line flex-1"
              >
                <MessageCircle className="h-5 w-5" />
                LINE 聯絡店家
              </a>
            )}
            {biz.websiteUrl && (
              <a
                href={biz.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ov-btn ov-btn-secondary flex-1"
              >
                <Globe className="h-5 w-5 text-[#1E6B52]" />
                前往網站 / 粉專
              </a>
            )}
          </div>
        </div>
      </article>

      {/* 店家本人編輯表單 */}
      {canEdit && editing && (
        <section className="ov-card border-2 border-[#1E6B52] p-5 sm:p-7">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-[#1E6B52]" />
            <h2 className="text-xl font-extrabold text-[#1F2937]">
              編輯商家資料
            </h2>
          </div>

          <form onSubmit={handleSave} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                  店家名稱 *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="ov-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                  分類 *
                </label>
                <select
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
              <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                簡介與服務項目 *
              </label>
              <textarea
                required
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="ov-input min-h-[110px] py-2.5"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                營業地址 *
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="ov-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                  營業時間
                </label>
                <input
                  type="text"
                  value={businessHours}
                  onChange={(e) => setBusinessHours(e.target.value)}
                  className="ov-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                  聯絡電話
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="ov-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                  LINE 連結
                </label>
                <input
                  type="url"
                  value={lineOfficialUrl}
                  onChange={(e) => setLineOfficialUrl(e.target.value)}
                  className="ov-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                  網站 / 粉專連結
                </label>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  className="ov-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#1F2937]">
                里民專屬優惠
              </label>
              <input
                type="text"
                value={residentOffer}
                onChange={(e) => setResidentOffer(e.target.value)}
                className="ov-input"
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={saving}
                className="ov-btn ov-btn-primary"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    儲存中…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    {biz.status === "REJECTED"
                      ? "儲存並重新送審"
                      : "儲存商家變更"}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="ov-btn ov-btn-secondary"
              >
                取消
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
