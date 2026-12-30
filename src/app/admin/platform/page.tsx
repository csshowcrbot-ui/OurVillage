"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { VillageAdminRole } from "@prisma/client";
import {
  Building2,
  CheckCircle2,
  Loader2,
  PlusCircle,
  Power,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { VILLAGE_ADMIN_ROLE_LABELS } from "@/lib/constants";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, type VillageSummary } from "@/components/api-client";

interface VillageAdminRow {
  id: string;
  userId: string;
  adminRole: VillageAdminRole;
  title: string;
  isActive: boolean;
  user?: {
    id: string;
    email: string | null;
    displayName: string;
  };
}

export default function PlatformAdminPage() {
  const { user, isSuperAdmin, loading: authLoading } = useAuth();

  const [villages, setVillages] = useState<VillageSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // 建立新里別表單
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [casePrefix, setCasePrefix] = useState("");
  const [description, setDescription] = useState("");
  const [officeAddress, setOfficeAddress] = useState("");
  const [officePhone, setOfficePhone] = useState("");
  const [creatingVillage, setCreatingVillage] = useState(false);

  // 指派管理員面板
  const [selectedVillageId, setSelectedVillageId] = useState<string | null>(null);
  const [admins, setAdmins] = useState<VillageAdminRow[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminDisplayName, setAdminDisplayName] = useState("");
  const [adminTempPassword, setAdminTempPassword] = useState("");
  const [adminRole, setAdminRole] = useState<VillageAdminRole>("VILLAGE_CHIEF");
  const [adminTitle, setAdminTitle] = useState("里長");
  const [assigning, setAssigning] = useState(false);

  const loadVillages = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<VillageSummary[]>(
      "/api/admin/platform/villages?pageSize=50",
      { cache: "no-store" }
    );
    if (res.ok && Array.isArray(res.data)) {
      setVillages(res.data);
    }
    setLoading(false);
  }, []);

  const loadAdmins = useCallback(async (vId: string) => {
    setLoadingAdmins(true);
    const res = await apiFetch<VillageAdminRow[]>(
      `/api/admin/platform/villages/${vId}/admins`,
      { cache: "no-store" }
    );
    if (res.ok && Array.isArray(res.data)) {
      setAdmins(res.data);
    } else {
      setAdmins([]);
    }
    setLoadingAdmins(false);
  }, []);

  useEffect(() => {
    if (!authLoading && isSuperAdmin) {
      void loadVillages();
    }
  }, [authLoading, isSuperAdmin, loadVillages]);

  if (authLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 text-center text-[#4B5563]">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
      </main>
    );
  }

  if (!user || !isSuperAdmin) {
    return (
      <main className="mx-auto max-w-lg px-4 py-12">
        <div className="ov-card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-[#B91C1C]" />
          <h1 className="mt-3 text-2xl font-extrabold text-[#1F2937]">
            僅限平台總管理員存取
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            此後台僅供平台總管理員開通合作里別與指派各里管理員。
          </p>
          <div className="mt-6 flex flex-col gap-3">
            {!user && (
              <Link
                href="/login?callbackUrl=/admin/platform"
                className="ov-btn ov-btn-primary w-full"
              >
                前往登入
              </Link>
            )}
            <Link href="/" className="ov-btn ov-btn-secondary w-full">
              回到平台首頁
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const handleCreateVillage = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setCreatingVillage(true);

    const res = await apiFetch<{ village?: VillageSummary }>(
      "/api/admin/platform/villages",
      {
        method: "POST",
        body: JSON.stringify({
          city: city.trim(),
          district: district.trim(),
          name: name.trim(),
          slug: slug.trim().toLowerCase(),
          casePrefix: casePrefix.trim().toUpperCase(),
          description: description.trim() || undefined,
          officeAddress: officeAddress.trim() || undefined,
          officePhone: officePhone.trim() || undefined,
        }),
      }
    );
    setCreatingVillage(false);

    if (res.ok) {
      setCity("");
      setDistrict("");
      setName("");
      setSlug("");
      setCasePrefix("");
      setDescription("");
      setOfficeAddress("");
      setOfficePhone("");
      setNotice({ type: "ok", text: "新合作里別建立成功！" });
      await loadVillages();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "建立合作里別失敗，請檢查 slug 與案號前綴是否重複。",
      });
    }
  };

  const handleToggleActive = async (v: VillageSummary) => {
    setNotice(null);
    const res = await apiFetch(`/api/admin/platform/villages/${v.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: !v.isActive }),
    });
    if (res.ok) {
      setNotice({
        type: "ok",
        text: `已${v.isActive ? "停用" : "啟用"}「${v.city}${v.district} ${v.name}」。`,
      });
      await loadVillages();
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "更新啟用狀態失敗。",
      });
    }
  };

  const handleSelectVillageForAdmins = (vId: string) => {
    if (selectedVillageId === vId) {
      setSelectedVillageId(null);
      return;
    }
    setSelectedVillageId(vId);
    void loadAdmins(vId);
  };

  const handleAssignAdmin = async (e: React.FormEvent, vId: string) => {
    e.preventDefault();
    setNotice(null);
    setAssigning(true);

    const res = await apiFetch(
      `/api/admin/platform/villages/${vId}/admins`,
      {
        method: "POST",
        body: JSON.stringify({
          email: adminEmail.trim(),
          displayName: adminDisplayName.trim() || undefined,
          tempPassword: adminTempPassword || undefined,
          adminRole,
          title: adminTitle.trim() || VILLAGE_ADMIN_ROLE_LABELS[adminRole],
        }),
      }
    );
    setAssigning(false);

    if (res.ok) {
      setAdminEmail("");
      setAdminDisplayName("");
      setAdminTempPassword("");
      setNotice({ type: "ok", text: "已指派里管理員！" });
      await loadAdmins(vId);
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "指派管理員失敗，請確認 Email 或密碼格式。",
      });
    }
  };

  const handleRemoveAdmin = async (vId: string, adminRow: VillageAdminRow) => {
    if (!window.confirm("確定要移除此里管理員權限嗎？")) return;
    setNotice(null);
    const res = await apiFetch(
      `/api/admin/platform/villages/${vId}/admins/${adminRow.id}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setNotice({ type: "ok", text: "已移除該里管理員權限。" });
      await loadAdmins(vId);
    } else {
      setNotice({
        type: "err",
        text: res.error?.message ?? "移除管理員失敗。",
      });
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-8 space-y-6">
      <section className="ov-card p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#1E6B52] text-white">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-2xl font-extrabold text-[#1F2937]">
              平台總管理員後台
            </h1>
            <p className="text-sm text-[#4B5563]">
              手動開通合作里別、控制啟用狀態，並指派或移除各里管理員（里長／里幹事）。
            </p>
          </div>
        </div>
      </section>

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

      {/* 建立新合作里別 */}
      <section className="ov-card p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <PlusCircle className="h-5 w-5 text-[#1E6B52]" />
          <h2 className="text-xl font-extrabold text-[#1F2937]">
            開通新合作里別
          </h2>
        </div>

        <form onSubmit={handleCreateVillage} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                縣市 *
              </label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="例如：台北市"
                className="ov-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                行政區 *
              </label>
              <input
                type="text"
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="例如：信義區"
                className="ov-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                里名 *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：松仁里"
                className="ov-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                網址代稱 slug（小寫英數與連字號）*
              </label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="例如：xinyi-songren"
                className="ov-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                案號前綴 casePrefix（2~8 碼大寫英數）*
              </label>
              <input
                type="text"
                required
                maxLength={8}
                value={casePrefix}
                onChange={(e) => setCasePrefix(e.target.value.toUpperCase())}
                placeholder="例如：TPXY01"
                className="ov-input font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                里辦公處地址（選填）
              </label>
              <input
                type="text"
                value={officeAddress}
                onChange={(e) => setOfficeAddress(e.target.value)}
                className="ov-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold text-[#1F2937]">
                里辦公處電話（選填）
              </label>
              <input
                type="tel"
                value={officePhone}
                onChange={(e) => setOfficePhone(e.target.value)}
                className="ov-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-bold text-[#1F2937]">
              里別簡介（選填）
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="顯示於該里看板橫幅的歡迎詞"
              className="ov-input"
            />
          </div>

          <button
            type="submit"
            disabled={creatingVillage}
            className="ov-btn ov-btn-primary"
          >
            {creatingVillage ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                建立中…
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                建立合作里別
              </>
            )}
          </button>
        </form>
      </section>

      {/* 合作里別清單與管理員指派 */}
      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-[#1F2937]">
          現有合作里別（{villages.length}）
        </h2>

        {loading ? (
          <div className="ov-card p-10 text-center text-[#4B5563]">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1E6B52]" />
          </div>
        ) : (
          villages.map((v) => {
            const expanded = selectedVillageId === v.id;
            return (
              <div key={v.id} className="ov-card p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                          v.isActive
                            ? "bg-[#D1FAE5] text-[#065F46]"
                            : "bg-gray-200 text-gray-700"
                        }`}
                      >
                        {v.isActive ? "啟用中" : "已停用"}
                      </span>
                      <span className="font-mono text-xs font-bold text-[#14503D]">
                        /v/{v.slug} · {v.casePrefix}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-xl font-extrabold text-[#1F2937]">
                      {v.city} {v.district} {v.name}
                    </h3>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/admin/village/${v.id}`}
                      className="ov-btn ov-btn-secondary text-sm"
                    >
                      <Building2 className="h-4 w-4 text-[#1E6B52]" />
                      里管理後台
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleSelectVillageForAdmins(v.id)}
                      className="ov-btn ov-btn-primary text-sm"
                    >
                      <Users className="h-4 w-4" />
                      {expanded ? "收合管理員" : "管理里長／幹事"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(v)}
                      className="ov-btn ov-btn-secondary text-sm"
                    >
                      <Power className="h-4 w-4" />
                      {v.isActive ? "停用" : "啟用"}
                    </button>
                  </div>
                </div>

                {/* 管理員指派面板 */}
                {expanded && (
                  <div className="rounded-2xl border-2 border-[#CBE4D8] bg-[#FAF8F5] p-4 sm:p-5 space-y-5">
                    <div>
                      <h4 className="font-extrabold text-[#1F2937]">
                        已指派之里管理員
                      </h4>
                      {loadingAdmins ? (
                        <div className="mt-2 flex items-center gap-2 text-sm text-[#4B5563]">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          載入中…
                        </div>
                      ) : admins.length === 0 ? (
                        <p className="mt-2 text-sm text-[#4B5563]">
                          此里尚未指派任何管理員。
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {admins.map((a) => (
                            <div
                              key={a.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2D9C8] bg-white px-4 py-3"
                            >
                              <div>
                                <p className="font-bold text-[#1F2937]">
                                  {a.user?.displayName || a.userId}
                                  <span className="ml-2 rounded-md bg-[#E6F4EE] px-2 py-0.5 text-xs text-[#14503D]">
                                    {a.title ||
                                      VILLAGE_ADMIN_ROLE_LABELS[a.adminRole]}
                                  </span>
                                </p>
                                <p className="text-xs text-[#6B7280]">
                                  {a.user?.email || "無 Email"}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveAdmin(v.id, a)}
                                className="ov-btn ov-btn-secondary text-xs text-[#B91C1C]"
                              >
                                <Trash2 className="h-4 w-4" />
                                移除權限
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <form
                      onSubmit={(e) => handleAssignAdmin(e, v.id)}
                      className="border-t border-[#E2D9C8] pt-4 space-y-3"
                    >
                      <h4 className="flex items-center gap-1.5 font-extrabold text-[#1F2937]">
                        <UserPlus className="h-4 w-4 text-[#1E6B52]" />
                        新增／指派里管理員（輸入既有帳號 Email 或建立新帳號）
                      </h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <input
                          type="email"
                          required
                          value={adminEmail}
                          onChange={(e) => setAdminEmail(e.target.value)}
                          placeholder="管理員 Email *"
                          className="ov-input"
                        />
                        <input
                          type="text"
                          value={adminDisplayName}
                          onChange={(e) => setAdminDisplayName(e.target.value)}
                          placeholder="顯示名稱（新帳號必填，例：陳里長）"
                          className="ov-input"
                        />
                        <input
                          type="password"
                          value={adminTempPassword}
                          onChange={(e) => setAdminTempPassword(e.target.value)}
                          placeholder="臨時密碼（新帳號至少 8 碼）"
                          className="ov-input"
                        />
                        <div className="flex gap-2">
                          <select
                            value={adminRole}
                            onChange={(e) => {
                              const r = e.target.value as VillageAdminRole;
                              setAdminRole(r);
                              setAdminTitle(VILLAGE_ADMIN_ROLE_LABELS[r]);
                            }}
                            className="ov-input"
                          >
                            <option value="VILLAGE_CHIEF">里長</option>
                            <option value="VILLAGE_STAFF">里幹事</option>
                          </select>
                          <input
                            type="text"
                            value={adminTitle}
                            onChange={(e) => setAdminTitle(e.target.value)}
                            placeholder="職稱"
                            className="ov-input"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={assigning}
                        className="ov-btn ov-btn-primary text-sm"
                      >
                        {assigning ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            指派中…
                          </>
                        ) : (
                          <>
                            <UserPlus className="h-4 w-4" />
                            確認指派管理員
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </main>
  );
}
