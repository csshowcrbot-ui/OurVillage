"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  apiFetch,
  type ManagedVillageInfo,
  type MePayload,
  type UserProfile,
} from "./api-client";

interface AuthContextValue {
  user: UserProfile | null;
  managedVillages: ManagedVillageInfo[];
  lineBindings: NonNullable<MePayload["lineBindings"]>;
  loading: boolean;
  isSuperAdmin: boolean;
  isVillageAdminFor: (villageId: string) => boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  managedVillages: [],
  lineBindings: [],
  loading: true,
  isSuperAdmin: false,
  isVillageAdminFor: () => false,
  refresh: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [managedVillages, setManagedVillages] = useState<ManagedVillageInfo[]>(
    []
  );
  const [lineBindings, setLineBindings] = useState<
    NonNullable<MePayload["lineBindings"]>
  >([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const res = await apiFetch<MePayload>("/api/me", { cache: "no-store" });
    if (res.ok && res.data?.user) {
      setUser(res.data.user);
      setManagedVillages(res.data.managedVillages ?? []);
      setLineBindings(res.data.lineBindings ?? []);
    } else {
      setUser(null);
      setManagedVillages([]);
      setLineBindings([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setManagedVillages([]);
    setLineBindings([]);
  }, []);

  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  const isVillageAdminFor = useCallback(
    (villageId: string) => {
      if (isSuperAdmin) return true;
      return managedVillages.some((v) => v.villageId === villageId);
    },
    [isSuperAdmin, managedVillages]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        managedVillages,
        lineBindings,
        loading,
        isSuperAdmin,
        isVillageAdminFor,
        refresh,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
