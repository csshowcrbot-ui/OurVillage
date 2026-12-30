import React from "react";
import Link from "next/link";
import { HeartHandshake } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-12 border-t border-[#E2D9C8] bg-[#F3EFE8] text-[#4B5563] ov-safe-bottom">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 font-extrabold text-[#1F2937]">
              <HeartHandshake className="h-5 w-5 text-[#1E6B52]" />
              <span>咱的里 OurVillage</span>
            </div>
            <p className="mt-1 text-sm text-[#4B5563]">
              讓每一件里民小事都被看見，打造透明溫暖的在地社區生活圈。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
            <Link href="/" className="hover:text-[#1E6B52] hover:underline">
              合作里別總覽
            </Link>
            <Link href="/me" className="hover:text-[#1E6B52] hover:underline">
              個人中心
            </Link>
            <Link href="/login" className="hover:text-[#1E6B52] hover:underline">
              登入 / 註冊
            </Link>
          </div>
        </div>
        <p className="mt-6 border-t border-[#E2D9C8] pt-4 text-xs text-[#6B7280]">
          © {new Date().getFullYear()} 咱的里 OurVillage。公開案件自動遮罩報案人真實姓名與電話，保護里民隱私。
        </p>
      </div>
    </footer>
  );
}
