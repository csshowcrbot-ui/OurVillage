"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  Home,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  Store,
  User,
  X,
} from "lucide-react";
import { useAuth } from "./AuthProvider";
import { FontSizeToggle } from "./FontSizeToggle";
import { apiFetch, type VillageSummary } from "./api-client";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, managedVillages, isSuperAdmin, loading, logout } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [villageMenuOpen, setVillageMenuOpen] = useState(false);
  const [villages, setVillages] = useState<VillageSummary[]>([]);

  // 取得目前所在的里 slug（若在 /v/[slug]...）
  const villageMatch = pathname?.match(/^\/v\/([^/]+)/);
  const currentSlug = villageMatch ? villageMatch[1] : null;
  const currentVillage = villages.find((v) => v.slug === currentSlug) ?? null;

  useEffect(() => {
    let active = true;
    void apiFetch<VillageSummary[]>("/api/villages").then((res) => {
      if (active && res.ok && Array.isArray(res.data)) {
        setVillages(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setVillageMenuOpen(false);
  }, [pathname]);

  const handleLogout = async () => {
    await logout();
    setMenuOpen(false);
    router.push("/");
    router.refresh();
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#E2D9C8] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5">
        {/* 品牌標誌 + 里別快速切換 */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-xl py-1 pr-1 text-[#1E6B52] hover:opacity-90"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E6B52] text-white shadow-sm">
              <Home className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <span className="block text-lg font-extrabold tracking-tight text-[#1F2937]">
                咱的里
              </span>
              <span className="hidden text-xs font-medium text-[#4B5563] sm:block">
                在地社區服務平台
              </span>
            </div>
          </Link>

          {/* 里別快速切換下拉 */}
          {villages.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setVillageMenuOpen((o) => !o)}
                aria-expanded={villageMenuOpen}
                className="inline-flex min-h-[44px] max-w-[165px] items-center gap-1 rounded-xl border border-[#E2D9C8] bg-[#FAF8F5] px-2.5 py-1.5 text-sm font-bold text-[#1F2937] hover:bg-[#F3EFE8] sm:max-w-[220px] cursor-pointer"
              >
                <MapPin className="h-4 w-4 shrink-0 text-[#1E6B52]" />
                <span className="truncate">
                  {currentVillage
                    ? `${currentVillage.district}${currentVillage.name}`
                    : "選擇里別"}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-[#6B7280]" />
              </button>

              {villageMenuOpen && (
                <div className="absolute left-0 mt-2 w-64 rounded-2xl border border-[#E2D9C8] bg-white p-2 shadow-lg">
                  <p className="px-3 py-1.5 text-xs font-bold text-[#6B7280]">
                    快速切換合作里別
                  </p>
                  <div className="max-h-72 overflow-y-auto space-y-1">
                    {villages.map((v) => (
                      <Link
                        key={v.id}
                        href={`/v/${v.slug}`}
                        className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
                          v.slug === currentSlug
                            ? "bg-[#E6F4EE] text-[#14503D]"
                            : "text-[#1F2937] hover:bg-[#FAF8F5]"
                        }`}
                      >
                        <span>
                          {v.city}
                          {v.district} {v.name}
                        </span>
                      </Link>
                    ))}
                  </div>
                  <div className="mt-1 border-t border-[#E2D9C8] pt-1">
                    <Link
                      href="/"
                      className="block rounded-xl px-3 py-2 text-center text-sm font-semibold text-[#1E6B52] hover:bg-[#E6F4EE]"
                    >
                      查看全部合作里別
                    </Link>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 桌面版導覽 + 字體切換 */}
        <div className="flex items-center gap-2">
          <FontSizeToggle compact />

          <nav className="hidden items-center gap-1.5 md:flex">
            {currentSlug && (
              <>
                <Link
                  href={`/v/${currentSlug}`}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-bold ${
                    pathname === `/v/${currentSlug}`
                      ? "bg-[#E6F4EE] text-[#14503D]"
                      : "text-[#1F2937] hover:bg-[#F3EFE8]"
                  }`}
                >
                  問題看板
                </Link>
                <Link
                  href={`/v/${currentSlug}/businesses`}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-bold ${
                    pathname?.startsWith(`/v/${currentSlug}/businesses`)
                      ? "bg-[#E6F4EE] text-[#14503D]"
                      : "text-[#1F2937] hover:bg-[#F3EFE8]"
                  }`}
                >
                  <Store className="h-4 w-4" />
                  本里商家
                </Link>
              </>
            )}

            {isSuperAdmin && (
              <Link
                href="/admin/platform"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-[#1E6B52] hover:bg-[#E6F4EE]"
              >
                <ShieldCheck className="h-4 w-4" />
                平台總管
              </Link>
            )}

            {managedVillages.length > 0 && (
              <Link
                href={`/admin/village/${managedVillages[0].villageId}`}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-[#1E6B52] hover:bg-[#E6F4EE]"
              >
                <Building2 className="h-4 w-4" />
                里長後台
              </Link>
            )}

            {!loading && user ? (
              <Link
                href="/me"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E2D9C8] bg-[#FAF8F5] px-3.5 text-sm font-bold text-[#1F2937] hover:bg-[#F3EFE8]"
              >
                <User className="h-4 w-4 text-[#1E6B52]" />
                <span className="max-w-[110px] truncate">{user.displayName}</span>
              </Link>
            ) : !loading ? (
              <Link
                href={`/login${pathname && pathname !== "/login" ? `?callbackUrl=${encodeURIComponent(pathname)}` : ""}`}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1E6B52] px-4 text-sm font-bold text-white hover:bg-[#14503D]"
              >
                <LogIn className="h-4 w-4" />
                登入 / 註冊
              </Link>
            ) : null}
          </nav>

          {/* 手機漢堡按鈕 */}
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuOpen ? "關閉選單" : "開啟選單"}
            aria-expanded={menuOpen}
            className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-[#E2D9C8] bg-white text-[#1F2937] hover:bg-[#F3EFE8] md:hidden cursor-pointer"
          >
            {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {/* 手機抽屜選單 */}
      {menuOpen && (
        <div className="border-t border-[#E2D9C8] bg-white px-4 py-4 shadow-md md:hidden">
          <div className="flex flex-col gap-2">
            <Link
              href="/"
              className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 font-bold text-[#1F2937] hover:bg-[#FAF8F5]"
            >
              <Home className="h-5 w-5 text-[#1E6B52]" />
              平台首頁（選擇里別）
            </Link>

            {currentSlug && (
              <>
                <Link
                  href={`/v/${currentSlug}`}
                  className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 font-bold text-[#1F2937] hover:bg-[#FAF8F5]"
                >
                  <MapPin className="h-5 w-5 text-[#1E6B52]" />
                  本里問題看板
                </Link>
                <Link
                  href={`/v/${currentSlug}/businesses`}
                  className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 font-bold text-[#1F2937] hover:bg-[#FAF8F5]"
                >
                  <Store className="h-5 w-5 text-[#D96B27]" />
                  本里工作室與商家
                </Link>
              </>
            )}

            <hr className="my-1 border-[#E2D9C8]" />

            {user ? (
              <>
                <Link
                  href="/me"
                  className="flex min-h-[48px] items-center gap-2.5 rounded-xl bg-[#FAF8F5] px-3 font-bold text-[#1F2937]"
                >
                  <User className="h-5 w-5 text-[#1E6B52]" />
                  個人中心（{user.displayName}）
                </Link>

                {managedVillages.map((mv) => (
                  <Link
                    key={mv.villageId}
                    href={`/admin/village/${mv.villageId}`}
                    className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 font-bold text-[#1E6B52] hover:bg-[#E6F4EE]"
                  >
                    <Building2 className="h-5 w-5" />
                    管理後台：{mv.villageName}
                  </Link>
                ))}

                {isSuperAdmin && (
                  <Link
                    href="/admin/platform"
                    className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 font-bold text-[#1E6B52] hover:bg-[#E6F4EE]"
                  >
                    <ShieldCheck className="h-5 w-5" />
                    平台總管理員後台
                  </Link>
                )}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 text-left font-bold text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
                >
                  <LogOut className="h-5 w-5" />
                  登出帳號
                </button>
              </>
            ) : (
              <Link
                href={`/login${pathname && pathname !== "/login" ? `?callbackUrl=${encodeURIComponent(pathname)}` : ""}`}
                className="ov-btn ov-btn-primary w-full"
              >
                <LogIn className="h-5 w-5" />
                登入 / 註冊帳號
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
