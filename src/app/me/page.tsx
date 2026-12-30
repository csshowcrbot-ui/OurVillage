"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Loader2,
  LogOut,
  ShieldCheck,
  Store,
  User,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import {
  apiFetch,
  formatDateTimeTW,
  type BusinessItem,
  type IssueListItem,
  type VillageSummary,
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

export default function MePage() {
  const router = useRouter();
  const { user, managedVillages, isSuperAdmin, loading: authLoading, refresh, logout } =
    useAuth();

  const [tab, setTab] = useState<"profile" | "issues" | "businesses">("issues");
  const [villages, setVillages] = useState<VillageSummary[]>([]);
  const [myIssues, setMyIssues] = useState<IssueListItem[]>([]);
  const [myBusinesses, setMyBusinesses] = useState<BusinessItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // 個人資料表單
  const [displayName, setDisplayName] = useState("");
  const [realName, setRealName] = useState("");
  const [phone, setPhone] = useState("");
  const [homeVillageId, setHomeVillageId] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName ?? "");
    setRealName(user.realName ?? "");
    setPhone(user.phone ?? "");
    setHomeVillageId(user.homeVillageId ?? "");
  }, [user]);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    setLoadingData(true);

    void Promise.all([
      apiFetch<VillageSummary[]>("/api/villages"),
      apiFetch<IssueListItem[]>("/api/me/issues?pageSize=50"),
      apiFetch<BusinessItem[]>("/api/me/businesses?pageSize=50"),
    ]).then(([vRes, iRes, bRes]) => {
      if (!active) return;
      if (vRes.ok && Array.isArray(vRes.data)) setVillages(vRes.data);
      if (iRes.ok && Array.isArray(iRes.data)) setMyIssues(iRes.data);
      if (bRes.ok && Array.isArray(bRes.data)) setMyBusinesses(bRes.data);
      setLoadingData(false);
    });

    return () => {
      active = false;
    };
  }, [authLoading, user]);

  if (authLoading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
        <p className="mt-2">正在載入個人資料…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="ov-card p-6 text-center">
          <h1 className="text-2xl font-extrabold text-[#1F2937]">個人中心</h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            請先登入以查看您的通報紀錄、商家審核狀態與個人資料。
          </p>
          <Link
            href="/login?callbackUrl=/me"
            className="ov-btn ov-btn-primary mt-5 w-full"
          >
            前往登入 / 註冊
          </Link>
        </div>
      </main>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    setSavingProfile(true);
    const res = await apiFetch("/api/me", {
      method: "PATCH",
      body: JSON.stringify({
        displayName: displayName.trim(),
        realName: realName.trim() || null,
        phone: phone.trim() || null,
        homeVillageId: homeVillageId || null,
      }),
    });
    setSavingProfile(false);

    if (res.ok) {
      await refresh();
      setProfileNotice({ type: "ok", text: "個人資料已更新完成！" });
    } else {
      setProfileNotice({
        type: "err",
        text: res.error?.message ?? "更新失敗，請稍後再試。",
      });
    }
  };

  const handleLogout = async () => {
    await logout();
    router.push("/");
    router.refresh();
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:py-8">
      {/* 個人標頭卡 */}
      <section className="ov-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#1E6B52] text-xl font-extrabold text-white">
              {user.displayName.slice(0, 1)}
            </span>
            <div>
              <h1 className="text-2xl font-extrabold text-[#1F2937]">
                {user.displayName}
              </h1>
              <p className="text-sm text-[#4B5563]">
                {user.email || "LINE 登入帳號"}
                {user.homeVillage
                  ? ` · 所屬里：${user.homeVillage.city}${user.homeVillage.district} ${user.homeVillage.name}`
                  : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="ov-btn ov-btn-secondary text-[#B91C1C]"
          >
            <LogOut className="h-4 w-4" />
            登出帳號
          </button>
        </div>

        {/* 管理員快捷入口 */}
        {(isSuperAdmin || managedVillages.length > 0) && (
          <div className="mt-5 flex flex-wrap gap-2.5 border-t border-[#E2D9C8] pt-4">
            {isSuperAdmin && (
              <Link
                href="/admin/platform"
                className="ov-btn ov-btn-primary text-sm"
              >
                <ShieldCheck className="h-4 w-4" />
                進入平台總管理員後台
              </Link>
            )}
            {managedVillages.map((mv) => (
              <Link
                key={mv.villageId}
                href={`/admin/village/${mv.villageId}`}
                className="ov-btn ov-btn-secondary border-[#1E6B52] text-sm text-[#1E6B52]"
              >
                <Building2 className="h-4 w-4" />
                管理後台：{mv.villageName}
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 頁籤導覽 */}
      <div className="mt-6 grid grid-cols-3 gap-2 rounded-2xl bg-[#F3EFE8] p-1.5">
        <button
          type="button"
          onClick={() => setTab("issues")}
          className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-bold transition-colors cursor-pointer ${
            tab === "issues"
              ? "bg-white text-[#1E6B52] shadow-sm"
              : "text-[#4B5563] hover:text-[#1F2937]"
          }`}
        >
          <ClipboardList className="h-4 w-4 shrink-0" />
          <span>我的通報 ({myIssues.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("businesses")}
          className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-bold transition-colors cursor-pointer ${
            tab === "businesses"
              ? "bg-white text-[#1E6B52] shadow-sm"
              : "text-[#4B5563] hover:text-[#1F2937]"
          }`}
        >
          <Store className="h-4 w-4 shrink-0" />
          <span>我的商家 ({myBusinesses.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("profile")}
          className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-bold transition-colors cursor-pointer ${
            tab === "profile"
              ? "bg-white text-[#1E6B52] shadow-sm"
              : "text-[#4B5563] hover:text-[#1F2937]"
          }`}
        >
          <User className="h-4 w-4 shrink-0" />
          <span>個人資料</span>
        </button>
      </div>

      {/* 頁籤內容 */}
      <div className="mt-5">
        {tab === "issues" && (
          <section className="space-y-3">
            {loadingData ? (
              <div className="ov-card p-8 text-center text-[#4B5563]">
                <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#1E6B52]" />
              </div>
            ) : myIssues.length === 0 ? (
              <div className="ov-card p-8 text-center">
                <p className="font-bold text-[#1F2937]">您尚未通報任何問題</p>
                <p className="mt-1 text-sm text-[#4B5563]">
                  前往您所在的里別看板，隨時回報社區環境或設施問題。
                </p>
                <Link
                  href={user.homeVillage ? `/v/${user.homeVillage.slug}` : "/"}
                  className="ov-btn ov-btn-primary mt-4"
                >
                  前往問題看板
                </Link>
              </div>
            ) : (
              myIssues.map((issue) => {
                const slug =
                  issue.villageSlug ??
                  villages.find((v) => v.id === issue.villageId)?.slug ??
                  "";
                return (
                  <Link
                    key={issue.id}
                    href={
                      slug
                        ? `/v/${slug}/issues/${issue.caseNumber}`
                        : "#"
                    }
                    className="ov-card block p-5 transition-colors hover:border-[#1E6B52]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <IssueStatusBadge status={issue.status} short />
                      <IssueCategoryBadge category={issue.category} />
                      {!issue.isPublic && <PrivacyBadge compact />}
                      <span className="ml-auto text-xs font-bold text-[#6B7280]">
                        {issue.caseNumber}
                      </span>
                    </div>
                    <h3 className="mt-2.5 text-lg font-extrabold text-[#1F2937]">
                      {issue.title}
                    </h3>
                    <p className="mt-1 text-sm text-[#4B5563]">
                      地點：{issue.locationText} · 通報時間：
                      {formatDateTimeTW(issue.createdAt)}
                    </p>
                  </Link>
                );
              })
            )}
          </section>
        )}

        {tab === "businesses" && (
          <section className="space-y-3">
            {loadingData ? (
              <div className="ov-card p-8 text-center text-[#4B5563]">
                <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#1E6B52]" />
              </div>
            ) : myBusinesses.length === 0 ? (
              <div className="ov-card p-8 text-center">
                <p className="font-bold text-[#1F2937]">您尚未登錄工作室或商家</p>
                <p className="mt-1 text-sm text-[#4B5563]">
                  歡迎將您的在地好店或工作室刊登到所屬里黃頁，讓鄰居認識您！
                </p>
                <Link
                  href={
                    user.homeVillage
                      ? `/v/${user.homeVillage.slug}/businesses/new`
                      : "/"
                  }
                  className="ov-btn ov-btn-accent mt-4"
                >
                  前往登錄商家
                </Link>
              </div>
            ) : (
              myBusinesses.map((biz) => {
                const slug =
                  biz.villageSlug ??
                  villages.find((v) => v.id === biz.villageId)?.slug ??
                  "";
                const reason = biz.rejectionReason ?? biz.reviewNote;
                return (
                  <div key={biz.id} className="ov-card p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <BusinessStatusBadge status={biz.status} />
                      <BusinessCategoryBadge category={biz.category} />
                    </div>
                    <h3 className="mt-2.5 text-lg font-extrabold text-[#1F2937]">
                      {biz.name}
                    </h3>
                    <p className="mt-1 text-sm text-[#4B5563]">{biz.address}</p>

                    {biz.status === "REJECTED" && reason && (
                      <div className="mt-3 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] p-3 text-sm text-[#991B1B]">
                        <strong>退回修改原因：</strong>
                        {reason}
                      </div>
                    )}

                    {slug && (
                      <div className="mt-4">
                        <Link
                          href={`/v/${slug}/businesses/${biz.id}`}
                          className="ov-btn ov-btn-secondary text-sm"
                        >
                          查看詳情 / 編輯商家資料
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {tab === "profile" && (
          <section className="ov-card p-5 sm:p-6">
            <h2 className="text-xl font-extrabold text-[#1F2937]">
              修改個人資料與所屬里別
            </h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              真實姓名與聯絡電話僅供您通報問題時方便里辦公室聯繫，絕不會顯示於公開看板。
            </p>

            <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="me-display-name"
                  className="mb-1.5 block text-sm font-bold text-[#1F2937]"
                >
                  公開顯示暱稱 <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="me-display-name"
                  type="text"
                  required
                  maxLength={64}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="ov-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="me-real-name"
                    className="mb-1.5 block text-sm font-bold text-[#1F2937]"
                  >
                    真實姓名（選填，不公開）
                  </label>
                  <input
                    id="me-real-name"
                    type="text"
                    maxLength={64}
                    value={realName}
                    onChange={(e) => setRealName(e.target.value)}
                    placeholder="僅里長與里幹事可見"
                    className="ov-input"
                  />
                </div>
                <div>
                  <label
                    htmlFor="me-phone"
                    className="mb-1.5 block text-sm font-bold text-[#1F2937]"
                  >
                    聯絡電話（選填，不公開）
                  </label>
                  <input
                    id="me-phone"
                    type="tel"
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="例如：0912-345-678"
                    className="ov-input"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="me-home-village"
                  className="mb-1.5 block text-sm font-bold text-[#1F2937]"
                >
                  所屬里別
                </label>
                <select
                  id="me-home-village"
                  value={homeVillageId}
                  onChange={(e) => setHomeVillageId(e.target.value)}
                  className="ov-input"
                >
                  <option value="">未指定</option>
                  {villages.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.city} {v.district} {v.name}
                    </option>
                  ))}
                </select>
              </div>

              {profileNotice && (
                <div
                  role="alert"
                  className={`rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${
                    profileNotice.type === "ok"
                      ? "border-[#A7F3D0] bg-[#D1FAE5] text-[#065F46]"
                      : "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]"
                  }`}
                >
                  {profileNotice.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingProfile}
                className="ov-btn ov-btn-primary w-full sm:w-auto"
              >
                {savingProfile ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    儲存中…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    儲存變更
                  </>
                )}
              </button>
            </form>
          </section>
        )}
      </div>
    </main>
  );
}
