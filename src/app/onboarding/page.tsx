"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, MapPin } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import {
  apiFetch,
  saveLastVisitedVillage,
  type VillageSummary,
} from "@/components/api-client";

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, refresh } = useAuth();

  const rawCallback = searchParams.get("callbackUrl");
  const safeCallback =
    rawCallback && rawCallback.startsWith("/") && !rawCallback.startsWith("//")
      ? rawCallback
      : null;

  const [villages, setVillages] = useState<VillageSummary[]>([]);
  const [loadingVillages, setLoadingVillages] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [homeVillageId, setHomeVillageId] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName ?? "");
      if (user.homeVillageId) {
        setHomeVillageId(user.homeVillageId);
      }
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    void apiFetch<VillageSummary[]>("/api/villages").then((res) => {
      if (!active) return;
      if (res.ok && Array.isArray(res.data)) {
        setVillages(res.data);
      }
      setLoadingVillages(false);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!authLoading && !user) {
    return (
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="ov-card p-6 text-center">
          <h1 className="text-xl font-extrabold text-[#1F2937]">請先登入</h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            登入後即可設定您的顯示暱稱與所屬里別。
          </p>
          <Link
            href="/login?callbackUrl=/onboarding"
            className="ov-btn ov-btn-primary mt-5 w-full"
          >
            前往登入頁
          </Link>
        </div>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!displayName.trim()) {
      setErrorMsg("請輸入您的顯示暱稱。");
      return;
    }

    setSaving(true);
    const res = await apiFetch("/api/me", {
      method: "PATCH",
      body: JSON.stringify({
        displayName: displayName.trim(),
        homeVillageId: homeVillageId || null,
      }),
    });
    setSaving(false);

    if (!res.ok) {
      setErrorMsg(res.error?.message ?? "儲存設定失敗，請稍後再試。");
      return;
    }

    await refresh();

    const chosen = villages.find((v) => v.id === homeVillageId);
    if (chosen) {
      saveLastVisitedVillage({
        slug: chosen.slug,
        city: chosen.city,
        district: chosen.district,
        name: chosen.name,
      });
    }

    if (safeCallback && safeCallback !== "/me") {
      router.push(safeCallback);
    } else if (chosen) {
      router.push(`/v/${chosen.slug}`);
    } else {
      router.push("/me");
    }
    router.refresh();
  };

  return (
    <main className="mx-auto max-w-lg px-4 py-8 sm:py-12">
      <div className="ov-card p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#E6F4EE] text-[#1E6B52]">
            <MapPin className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-extrabold text-[#1F2937]">
              歡迎加入咱的里！
            </h1>
            <p className="text-sm text-[#4B5563]">
              設定您的暱稱與所屬里別，方便日後快速通報與查看本里消息。
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div>
            <label
              htmlFor="ob-name"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              公開顯示暱稱 <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="ob-name"
              type="text"
              required
              maxLength={64}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例如：龍安里陳小姐、阿明"
              className="ov-input"
            />
            <p className="mt-1 text-xs text-[#6B7280]">
              此名稱將顯示於公開通報與留言中，保護您的真實身分。
            </p>
          </div>

          <div>
            <label
              htmlFor="ob-village"
              className="mb-1.5 block font-bold text-[#1F2937]"
            >
              選擇您居住或關心的里別
            </label>
            {loadingVillages ? (
              <div className="flex items-center gap-2 text-sm text-[#4B5563]">
                <Loader2 className="h-4 w-4 animate-spin" />
                載入合作里別中…
              </div>
            ) : (
              <select
                id="ob-village"
                value={homeVillageId}
                onChange={(e) => setHomeVillageId(e.target.value)}
                className="ov-input"
              >
                <option value="">暫時先不指定（之後可至個人中心設定）</option>
                {villages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.city} {v.district} {v.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-3.5 py-2.5 text-sm font-semibold text-[#991B1B]"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="ov-btn ov-btn-primary w-full"
          >
            {saving ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                儲存中…
              </>
            ) : (
              <>
                <CheckCircle2 className="h-5 w-5" />
                完成設定，開始使用
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-lg px-4 py-12 text-center text-[#4B5563]">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
        </main>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}
