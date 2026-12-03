"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import {
  DEFAULT_ACADEMIC_PERIOD,
  buildAcademicPeriodSearchParams,
  type AcademicPeriod,
} from "@/lib/academic-period";

import ModernAdminLayout from "./ModernAdminLayout";
import { getAdminRouteMatch } from "./adminRoutes";
import styles from "./AdminShell.module.css";

type AdminShellContextValue = {
  currentUser: string | null;
  currentAdminEmail: string | null;
  academicPeriod: AcademicPeriod;
  academicPeriodQuery: string;
  setAcademicPeriod: (period: AcademicPeriod) => void;
  logout: () => void;
};

const RECENT_ROUTES_STORAGE_KEY = "admin_recent_routes";
const ACADEMIC_PERIOD_STORAGE_KEY = "admin_academic_period";
const LOGIN_PATH = "/";
const AdminShellContext = createContext<AdminShellContextValue | null>(null);

function readStoredUser() {
  const stored = localStorage.getItem("currentUser");
  if (!stored) return null;
  try {
    return JSON.parse(stored) as { name?: string; email?: string };
  } catch (error) {
    console.error("Failed to parse currentUser from localStorage:", error);
    return null;
  }
}

function recordRecentRoute(pathname: string) {
  const route = getAdminRouteMatch(pathname);
  if (!route || route.id === "today") return;

  const previous = localStorage.getItem(RECENT_ROUTES_STORAGE_KEY);
  const items = previous ? (JSON.parse(previous) as Array<{ href: string; at: string }>) : [];
  const next = [{ href: route.href, at: new Date().toISOString() }, ...items.filter((item) => item.href !== route.href)]
    .slice(0, 6);
  localStorage.setItem(RECENT_ROUTES_STORAGE_KEY, JSON.stringify(next));
}

function readStoredAcademicPeriod(): AcademicPeriod {
  const stored = localStorage.getItem(ACADEMIC_PERIOD_STORAGE_KEY);
  if (!stored) return DEFAULT_ACADEMIC_PERIOD;

  try {
    const parsed = JSON.parse(stored) as Partial<AcademicPeriod>;
    const year = Number(parsed.year);
    const semester = Number(parsed.semester);
    if (Number.isFinite(year) && Number.isFinite(semester) && year > 0 && semester > 0) {
      return { year: Math.trunc(year), semester: Math.trunc(semester) };
    }
  } catch (error) {
    console.error("Failed to parse admin academic period from localStorage:", error);
  }

  return DEFAULT_ACADEMIC_PERIOD;
}

export function useOptionalAdminShell() {
  return useContext(AdminShellContext);
}

export function useAdminShell() {
  const context = useOptionalAdminShell();
  if (!context) {
    throw new Error("useAdminShell must be used within AdminShell.");
  }
  return context;
}

interface AdminShellProps {
  children: React.ReactNode;
}

export default function AdminShell({ children }: AdminShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [currentAdminEmail, setCurrentAdminEmail] = useState<string | null>(null);
  const [academicPeriod, setAcademicPeriodState] = useState<AcademicPeriod>(DEFAULT_ACADEMIC_PERIOD);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setAcademicPeriodState(readStoredAcademicPeriod());
    async function loadSession() {
      try {
        const response = await fetch("/api/admin/session", { cache: "no-store", signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          router.replace(LOGIN_PATH);
          return;
        }
        if (!response.ok) throw new Error();
        const payload = await response.json() as { email: string };
        const email = payload.email.trim().toLowerCase();
        const stored = readStoredUser();
        if (controller.signal.aborted) return;
        setCurrentAdminEmail(email);
        setCurrentUser(stored?.email?.trim().toLowerCase() === email ? stored.name || email : email);
        setAuthChecked(true);
      } catch {
        if (!controller.signal.aborted) {
          setError("לא ניתן לטעון את סביבת המרצה.");
          setAuthChecked(true);
        }
      }
    }
    void loadSession();
    return () => controller.abort();
  }, [router]);

  useEffect(() => {
    if (!authChecked || !currentAdminEmail || !pathname) return;
    recordRecentRoute(pathname);
  }, [authChecked, currentAdminEmail, pathname]);

  const logout = useCallback(() => {
    localStorage.removeItem("currentUser");
    void fetch("/api/users/logout", { method: "POST" });
    router.push("/");
  }, [router]);

  const setAcademicPeriod = useCallback((period: AcademicPeriod) => {
    setAcademicPeriodState(period);
    localStorage.setItem(ACADEMIC_PERIOD_STORAGE_KEY, JSON.stringify(period));
  }, []);

  const academicPeriodQuery = useMemo(
    () => buildAcademicPeriodSearchParams(academicPeriod),
    [academicPeriod],
  );

  const contextValue = useMemo<AdminShellContextValue>(
    () => ({
      currentUser,
      currentAdminEmail,
      academicPeriod,
      academicPeriodQuery,
      setAcademicPeriod,
      logout,
    }),
    [academicPeriod, academicPeriodQuery, currentAdminEmail, currentUser, logout, setAcademicPeriod]
  );

  if (!authChecked) {
    return (
      <div data-lecturer-theme className={styles.bootstrapState}>
        <div className={styles.bootstrapCard}>
          <h1 className={styles.bootstrapTitle}>טוען את מרחב המרצה</h1>
        </div>
      </div>
    );
  }

  if (!currentAdminEmail) {
    return (
      <div data-lecturer-theme className={styles.bootstrapState}>
        <div className={styles.bootstrapCard}>
          <h1 className={styles.bootstrapTitle}>מרחב המרצה</h1>
          <p className={styles.bootstrapText}>{error || "נדרשת התחברות מחדש."}</p>
          <button onClick={() => window.location.reload()}>נסה שוב</button>
        </div>
      </div>
    );
  }

  return (
    <AdminShellContext.Provider value={contextValue}>
      <ModernAdminLayout currentUser={currentUser} onLogout={logout}>
        {children}
      </ModernAdminLayout>
    </AdminShellContext.Provider>
  );
}
