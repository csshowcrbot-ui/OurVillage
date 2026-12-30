"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  MapPin,
  Megaphone,
  MessageCircle,
  Search,
  Sparkles,
  Store,
} from "lucide-react";
import {
  apiFetch,
  getLastVisitedVillage,
  saveLastVisitedVillage,
  type StoredVillageRef,
  type VillageSummary,
} from "@/components/api-client";

export default function HomePage() {
  const [villages, setVillages] = useState<VillageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedCity, setSelectedCity] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [searchText, setSearchText] = useState("");
  const [lastVisited, setLastVisited] = useState<StoredVillageRef | null>(null);

  useEffect(() => {
    setLastVisited(getLastVisitedVillage());

    let active = true;
    void apiFetch<VillageSummary[]>("/api/villages").then((res) => {
      if (!active) return;
      if (res.ok && Array.isArray(res.data)) {
        setVillages(res.data);
      } else {
        setErrorMsg(res.error?.message ?? "無法載入合作里別清單，請稍後再試。");
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, []);

  const cities = useMemo(
    () => Array.from(new Set(villages.map((v) => v.city))),
    [villages]
  );

  const districts = useMemo(() => {
    const list = selectedCity
      ? villages.filter((v) => v.city === selectedCity)
      : villages;
    return Array.from(new Set(list.map((v) => v.district)));
  }, [villages, selectedCity]);

  const filteredVillages = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return villages.filter((v) => {
      if (selectedCity && v.city !== selectedCity) return false;
      if (selectedDistrict && v.district !== selectedDistrict) return false;
      if (q) {
        const hay = `${v.city}${v.district}${v.name}${v.slug}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [villages, selectedCity, selectedDistrict, searchText]);

  const demoVillage =
    villages.find((v) => v.slug === "daan-longan") ?? villages[0] ?? null;

  const handleSelectVillage = (v: VillageSummary) => {
    saveLastVisitedVillage({
      slug: v.slug,
      city: v.city,
      district: v.district,
      name: v.name,
    });
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
      {/* 記住上次造訪的里快速入口 */}
      {lastVisited && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border-2 border-[#1E6B52] bg-[#E6F4EE] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1E6B52] text-white">
              <MapPin className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#14503D]">歡迎回來！</p>
              <p className="text-base font-extrabold text-[#1F2937]">
                上次造訪：{lastVisited.city}
                {lastVisited.district} {lastVisited.name}
              </p>
            </div>
          </div>
          <Link
            href={`/v/${lastVisited.slug}`}
            className="ov-btn ov-btn-primary w-full sm:w-auto"
          >
            快速回到 {lastVisited.name}
            <ArrowRight className="h-5 w-5" />
          </Link>
        </div>
      )}

      {/* 主視覺 Hero */}
      <section className="ov-card overflow-hidden bg-gradient-to-br from-[#FFFFFF] via-[#FAF8F5] to-[#E6F4EE]/60 p-6 sm:p-10">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF0E6] px-3.5 py-1.5 text-sm font-bold text-[#9A3412]">
            <Sparkles className="h-4 w-4" />
            台灣多里通用社區治理與生活平台
          </span>
          <h1 className="mt-4 text-3xl font-extrabold leading-snug text-[#1F2937] sm:text-4xl">
            咱的里，讓每一件鄰里大小事都有人接住
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#4B5563] sm:text-lg">
            免下載 App，直接用手機或 LINE 就能反應路燈、道路、環境問題，隨時查看公開處理進度與完工照，還能探索本里在地工作室與里民專屬優惠。
          </p>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            {demoVillage && (
              <Link
                href={`/v/${demoVillage.slug}`}
                onClick={() => handleSelectVillage(demoVillage)}
                className="ov-btn ov-btn-accent"
              >
                立即體驗：{demoVillage.district} {demoVillage.name}
                <ArrowRight className="h-5 w-5" />
              </Link>
            )}
            <a href="#village-picker" className="ov-btn ov-btn-secondary">
              <Search className="h-5 w-5 text-[#1E6B52]" />
              尋找我的里別
            </a>
          </div>
        </div>
      </section>

      {/* 三層里別選擇器與合作里清單 */}
      <section id="village-picker" className="mt-8 space-y-5">
        <div>
          <h2 className="text-2xl font-extrabold text-[#1F2937]">
            選擇您的合作里別
          </h2>
          <p className="mt-1 text-sm text-[#4B5563]">
            依縣市、行政區或里名快速篩選，點選卡片立即進入該里問題看板與商家黃頁。
          </p>
        </div>

        <div className="ov-card p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="home-city"
                className="mb-1.5 block text-sm font-bold text-[#1F2937]"
              >
                1. 選擇縣市
              </label>
              <select
                id="home-city"
                value={selectedCity}
                onChange={(e) => {
                  setSelectedCity(e.target.value);
                  setSelectedDistrict("");
                }}
                className="ov-input"
              >
                <option value="">全部縣市</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="home-district"
                className="mb-1.5 block text-sm font-bold text-[#1F2937]"
              >
                2. 選擇行政區
              </label>
              <select
                id="home-district"
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                className="ov-input"
              >
                <option value="">全部行政區</option>
                {districts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="home-search"
                className="mb-1.5 block text-sm font-bold text-[#1F2937]"
              >
                3. 關鍵字搜尋里名
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6B7280]" />
                <input
                  id="home-search"
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="輸入里名，例如：龍安里"
                  className="ov-input pl-10"
                />
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="ov-card flex items-center justify-center gap-2 p-10 text-[#4B5563]">
            <Loader2 className="h-5 w-5 animate-spin text-[#1E6B52]" />
            <span>正在載入合作里別清單…</span>
          </div>
        ) : errorMsg ? (
          <div
            role="alert"
            className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] p-5 text-[#991B1B]"
          >
            <p className="font-bold">{errorMsg}</p>
          </div>
        ) : filteredVillages.length === 0 ? (
          <div className="ov-card p-10 text-center text-[#4B5563]">
            <p className="text-lg font-bold text-[#1F2937]">
              找不到符合條件的合作里別
            </p>
            <p className="mt-1 text-sm">請嘗試清除篩選條件或更換關鍵字。</p>
            <button
              type="button"
              onClick={() => {
                setSelectedCity("");
                setSelectedDistrict("");
                setSearchText("");
              }}
              className="ov-btn ov-btn-secondary mt-4"
            >
              顯示全部里別
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredVillages.map((v) => (
              <Link
                key={v.id}
                href={`/v/${v.slug}`}
                onClick={() => handleSelectVillage(v)}
                className="ov-card group flex flex-col justify-between p-5 transition-all hover:border-[#1E6B52] hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg bg-[#E6F4EE] px-2.5 py-1 text-xs font-bold text-[#14503D]">
                      {v.city} · {v.district}
                    </span>
                    <span className="text-xs font-semibold text-[#6B7280]">
                      案號前綴 {v.casePrefix}
                    </span>
                  </div>
                  <h3 className="mt-3 text-xl font-extrabold text-[#1F2937] group-hover:text-[#1E6B52]">
                    {v.name}
                  </h3>
                  <p className="mt-2 line-clamp-2 text-sm text-[#4B5563]">
                    {v.description || "提供線上問題通報、處理進度公開追蹤與在地商家資訊。"}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#E2D9C8] pt-3 text-sm font-bold text-[#1E6B52]">
                  <span>進入本里服務看板</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 平台特色介紹 */}
      <section className="mt-12">
        <h2 className="text-2xl font-extrabold text-[#1F2937]">
          為什麼里民與里辦公室都愛用「咱的里」？
        </h2>
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="ov-card p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF0E6] text-[#C25517]">
              <Megaphone className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-lg font-extrabold text-[#1F2937]">
              手機拍照立即通報、進度透明
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
              路燈故障、路面坑洞、環境清潔隨手拍就能通報；處理中、已轉介、已結案與完工照完整留存。敏感事件也能勾選「不公開」安心反應。
            </p>
          </div>

          <div className="ov-card p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F4EE] text-[#1E6B52]">
              <MessageCircle className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-lg font-extrabold text-[#1F2937]">
              整合各里 LINE 官方帳號
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
              在 LINE 對話框輸入案號立即查進度；完成「一鍵通知碼綁定」後，里長回覆案件時手機自動收到進度提醒。
            </p>
          </div>

          <div className="ov-card p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FEF3C7] text-[#92400E]">
              <Store className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-lg font-extrabold text-[#1F2937]">
              在地工作室與商家黃頁
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
              水電修繕、在地餐飲、才藝教室都能由里民登錄、經里辦公室把關上架，讓好鄰居互相支持，享有里民專屬優惠。
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-2xl border border-[#E2D9C8] bg-[#F3EFE8] p-5 text-sm text-[#4B5563]">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1E6B52]" />
            <p>
              <strong className="text-[#1F2937]">長輩友善設計：</strong>
              覺得字太小？隨時點擊右上角的「A 標準 / A+ 大字」按鈕，全站立即放大字體且下次造訪自動記住您的偏好。
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
