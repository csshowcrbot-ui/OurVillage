"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, LogIn, Mail, MessageCircle, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/components/api-client";

function getSafeCallbackUrl(raw: string | null): string {
  if (!raw) return "/me";
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) {
    return raw;
  }
  return "/me";
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refresh } = useAuth();

  const callbackUrl = getSafeCallbackUrl(
    searchParams.get("callbackUrl") ?? searchParams.get("redirect")
  );
  const oauthError = searchParams.get("error");

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    oauthError ? "LINE 登入未能完成，請重新嘗試或改用 Email 登入。" : null
  );

  const handleLineLogin = () => {
    window.location.href = `/api/auth/line/start?callbackUrl=${encodeURIComponent(callbackUrl)}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    if (mode === "login") {
      const res = await apiFetch<{ user: { homeVillageId?: string | null } }>(
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email: email.trim(), password }),
        }
      );
      setSubmitting(false);

      if (!res.ok) {
        setErrorMsg(res.error?.message ?? "帳號或密碼錯誤，請再試一次。");
        return;
      }

      await refresh();
      if (!res.data?.user?.homeVillageId && callbackUrl === "/me") {
        router.push("/onboarding");
      } else {
        router.push(callbackUrl);
      }
      router.refresh();
    } else {
      if (password.length < 8) {
        setSubmitting(false);
        setErrorMsg("密碼至少需要 8 個字元。");
        return;
      }

      const res = await apiFetch<{ user: { id: string } }>(
        "/api/auth/register",
        {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            password,
            displayName: displayName.trim(),
          }),
        }
      );
      setSubmitting(false);

      if (!res.ok) {
        setErrorMsg(res.error?.message ?? "註冊失敗，請檢查輸入資料後再試。");
        return;
      }

      await refresh();
      router.push(
        `/onboarding?callbackUrl=${encodeURIComponent(callbackUrl)}`
      );
      router.refresh();
    }
  };

  return (
    <main className="mx-auto max-w-md px-4 py-8 sm:py-12">
      <div className="ov-card p-6 sm:p-8">
        <div className="text-center">
          <h1 className="text-2xl font-extrabold text-[#1F2937]">
            登入咱的里
          </h1>
          <p className="mt-1.5 text-sm text-[#4B5563]">
            登入後即可通報社區問題、追蹤處理進度與刊登在地商家。
          </p>
        </div>

        {/* LINE 一鍵登入主按鈕 */}
        <div className="mt-6">
          <button
            type="button"
            onClick={handleLineLogin}
            className="ov-btn ov-btn-line w-full text-base shadow-sm"
          >
            <MessageCircle className="h-5 w-5" />
            使用 LINE 帳號一鍵登入
          </button>
          <p className="mt-2 text-center text-xs text-[#6B7280]">
            免記密碼，最適合手機與長輩快速登入
          </p>
        </div>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-[#E2D9C8]" />
          <span className="text-xs font-bold text-[#6B7280]">
            或使用 Email 帳號
          </span>
          <div className="h-px flex-1 bg-[#E2D9C8]" />
        </div>

        {/* 登入 / 註冊頁籤切換 */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F3EFE8] p-1">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
            className={`min-h-[44px] rounded-lg text-sm font-bold transition-colors cursor-pointer ${
              mode === "login"
                ? "bg-white text-[#1E6B52] shadow-sm"
                : "text-[#4B5563] hover:text-[#1F2937]"
            }`}
          >
            Email 登入
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMsg(null);
            }}
            className={`min-h-[44px] rounded-lg text-sm font-bold transition-colors cursor-pointer ${
              mode === "register"
                ? "bg-white text-[#1E6B52] shadow-sm"
                : "text-[#4B5563] hover:text-[#1F2937]"
            }`}
          >
            註冊新帳號
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === "register" && (
            <div>
              <label
                htmlFor="auth-display-name"
                className="mb-1.5 block text-sm font-bold text-[#1F2937]"
              >
                顯示暱稱 <span className="text-[#B91C1C]">*</span>
              </label>
              <input
                id="auth-display-name"
                type="text"
                required
                maxLength={64}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="例如：大安林媽媽、阿明"
                className="ov-input"
              />
              <p className="mt-1 text-xs text-[#6B7280]">
                公開案件僅顯示此暱稱，不會顯示您的真實姓名或電話。
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-sm font-bold text-[#1F2937]"
            >
              Email 電子信箱 <span className="text-[#B91C1C]">*</span>
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#6B7280]" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="ov-input pl-10"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-sm font-bold text-[#1F2937]"
            >
              密碼 <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === "register" ? "請輸入至少 8 碼密碼" : "請輸入您的密碼"
              }
              className="ov-input"
            />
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
            disabled={submitting}
            className="ov-btn ov-btn-primary w-full"
          >
            {submitting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                處理中…
              </>
            ) : mode === "login" ? (
              <>
                <LogIn className="h-5 w-5" />
                登入帳號
              </>
            ) : (
              <>
                <UserPlus className="h-5 w-5" />
                完成註冊並選擇里別
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-md px-4 py-12 text-center text-[#4B5563]">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
        </main>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
