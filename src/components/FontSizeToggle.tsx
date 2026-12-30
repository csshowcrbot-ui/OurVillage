"use client";

import React, { useEffect, useState } from "react";
import { Type } from "lucide-react";

const STORAGE_KEY = "ourvillage-font-scale";

export function FontSizeToggle({ compact = false }: { compact?: boolean }) {
  const [scale, setScale] = useState<"normal" | "large">("normal");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "large") {
        setScale("large");
        document.documentElement.setAttribute("data-font-scale", "large");
      } else {
        setScale("normal");
        document.documentElement.setAttribute("data-font-scale", "normal");
      }
    } catch {
      // ignore
    }
  }, []);

  const toggle = () => {
    const next = scale === "large" ? "normal" : "large";
    setScale(next);
    document.documentElement.setAttribute("data-font-scale", next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const isLarge = scale === "large";

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={isLarge}
      aria-label={isLarge ? "切換為標準字體" : "切換為大字體"}
      title={isLarge ? "目前為大字體，點擊切回標準字體" : "點擊切換為長輩友善大字體"}
      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-sm font-bold transition-colors cursor-pointer ${
        isLarge
          ? "border-[#1E6B52] bg-[#E6F4EE] text-[#14503D]"
          : "border-[#C8BCA6] bg-white text-[#1F2937] hover:bg-[#F3EFE8]"
      }`}
    >
      <Type className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{compact ? (isLarge ? "A+ 大字" : "A 標準") : isLarge ? "大字體：開" : "標準字體"}</span>
    </button>
  );
}
