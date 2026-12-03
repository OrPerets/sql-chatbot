"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brain, Bot, ChevronLeft, Coins, FileUp, RefreshCw, Sparkles } from "lucide-react";

import { useAdminShell } from "./AdminShell";
import styles from "./SystemSettingsPage.module.css";

type AdminOverview = {
  generatedAt: string;
  statuses: {
    michaelEnabled: boolean;
    coinsVisible: boolean;
    coinsModules?: {
      mainChat: boolean;
      homeworkHints: boolean;
      sqlPractice: boolean;
    };
    coinsActiveModules?: number;
    runtimeModel: string;
    totalUsers: number;
    extraTimeUploads: number;
  };
};

type UploadResult = {
  message: string;
  summary?: {
    totalRecords: number;
    inserted: number;
    updated: number;
    errors: number;
  };
};

function getCoinModules(overview: AdminOverview | null) {
  return (
    overview?.statuses.coinsModules ?? {
      mainChat: overview?.statuses.coinsVisible === true,
      homeworkHints: false,
      sqlPractice: false,
    }
  );
}

export default function SystemSettingsPage() {
  const { currentAdminEmail, academicPeriodQuery } = useAdminShell();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [togglingMichael, setTogglingMichael] = useState(false);
  const [togglingCoins, setTogglingCoins] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResult | null>(null);

  const getAdminHeaders = (baseHeaders: Record<string, string> = {}) => ({
    ...baseHeaders,
    ...(currentAdminEmail ? { "x-user-email": currentAdminEmail } : {}),
  });

  const loadOverview = async () => {
    if (!currentAdminEmail) return;
    try {
      setError(null);
      const response = await fetch(`/api/admin/overview?${academicPeriodQuery}`, {
        headers: getAdminHeaders(),
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`טעינת ההגדרות נכשלה (${response.status})`);
      }
      const data = (await response.json()) as AdminOverview;
      setOverview(data);
    } catch (loadError) {
      console.error("Failed to load admin overview:", loadError);
      setError(loadError instanceof Error ? loadError.message : "טעינת מסך ההגדרות נכשלה.");
    }
  };

  useEffect(() => {
    void loadOverview();
  }, [academicPeriodQuery, currentAdminEmail]);

  const toggleMichael = async () => {
    if (!overview) return;
    setError(null);
    setTogglingMichael(true);
    try {
      const nextEnabled = !overview.statuses.michaelEnabled;
      const response = await fetch("/api/admin/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAdminHeaders(),
        },
        body: JSON.stringify({ newStatus: nextEnabled ? "ON" : "OFF" }),
      });

      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(result?.error || `עדכון מצב Michael נכשל (${response.status})`);
      }

      setOverview((current) =>
        current
          ? {
              ...current,
              statuses: {
                ...current.statuses,
                michaelEnabled: nextEnabled,
              },
            }
          : current,
      );
      await loadOverview();
    } catch (toggleError) {
      console.error("Failed to toggle Michael:", toggleError);
      setError(toggleError instanceof Error ? toggleError.message : "עדכון מצב Michael נכשל.");
    } finally {
      setTogglingMichael(false);
    }
  };

  const toggleMainChatBilling = async () => {
    if (!overview) return;
    setError(null);
    setTogglingCoins(true);
    try {
      const modules = getCoinModules(overview);
      const nextEnabled = !modules.mainChat;
      const response = await fetch("/api/users/coins", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAdminHeaders(),
        },
        body: JSON.stringify({
          config: {
            modules: {
              mainChat: nextEnabled,
            },
          },
        }),
      });

      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(result?.error || `עדכון מצב המטבעות נכשל (${response.status})`);
      }

      setOverview((current) =>
        current
          ? {
              ...current,
              statuses: {
                ...current.statuses,
                coinsVisible: nextEnabled,
                coinsModules: {
                  ...getCoinModules(current),
                  mainChat: nextEnabled,
                },
              },
            }
          : current,
      );
      await loadOverview();
    } catch (toggleError) {
      console.error("Failed to toggle main chat billing:", toggleError);
      setError(toggleError instanceof Error ? toggleError.message : "עדכון מצב המטבעות נכשל.");
    } finally {
      setTogglingCoins(false);
    }
  };

  const handleUploadExtraTime = async () => {
    if (!selectedFile) {
      setError("יש לבחור קובץ לפני העלאה.");
      return;
    }

    setUploading(true);
    setError(null);
    setUploadResult(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const response = await fetch("/api/admin/uploadExtraTime", {
        method: "POST",
        headers: getAdminHeaders(),
        body: formData,
      });

      const result = (await response.json()) as UploadResult & { error?: string };
      if (!response.ok) {
        throw new Error(result.error || "העלאת הקובץ נכשלה.");
      }

      setUploadResult(result);
      setSelectedFile(null);
      await loadOverview();
    } catch (uploadError) {
      console.error("Failed to upload extra time file:", uploadError);
      setError(uploadError instanceof Error ? uploadError.message : "העלאת הקובץ נכשלה.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>הגדרות</h1>
        <button
          type="button"
          className={styles.refresh}
          onClick={() => void loadOverview()}
          aria-label="רענון ההגדרות"
        >
          <RefreshCw size={18} />
        </button>
      </header>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <section className={styles.panel} aria-labelledby="scope-title">
        <h2 id="scope-title">הגדרות לכל הקורסים</h2>
        <div className={styles.row}>
          <Bot aria-hidden="true" />
          <div className={styles.label}>
            <strong>זמינות מייקל</strong>
            <small>גישה של סטודנטים לצ׳אט</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="זמינות מייקל לכל הקורסים"
            aria-checked={Boolean(overview?.statuses.michaelEnabled)}
            disabled={!overview || togglingMichael}
            className={styles.switch}
            onClick={toggleMichael}
          >
            <span className={styles.track} />
            {!overview || togglingMichael
              ? "מעדכן…"
              : overview.statuses.michaelEnabled
                ? "פעיל"
                : "כבוי"}
          </button>
        </div>
        <div className={styles.row}>
          <Coins aria-hidden="true" />
          <div className={styles.label}>
            <strong>חיוב במטבעות</strong>
            <small>הודעות בצ׳אט הראשי</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="חיוב הצ׳אט הראשי בכל הקורסים"
            aria-checked={getCoinModules(overview).mainChat}
            disabled={!overview || togglingCoins}
            className={styles.switch}
            onClick={toggleMainChatBilling}
          >
            <span className={styles.track} />
            {!overview || togglingCoins
              ? "מעדכן…"
              : getCoinModules(overview).mainChat
                ? "פעיל"
                : "כבוי"}
          </button>
        </div>
      </section>
      <section className={styles.panel} aria-labelledby="tools-title">
        <h2 id="tools-title">כלי מערכת</h2>
        {[
          { href: "/admin/coins", label: "תמחור ויתרות", icon: Coins },
          { href: "/admin/model-management", label: "ניהול מודלים", icon: Brain },
          { href: "/admin/test-gpt", label: "בדיקות GPT", icon: Sparkles },
        ].map((tool) => (
          <Link key={tool.href} href={tool.href} className={styles.row}>
            <tool.icon size={20} />
            <strong className={styles.label}>{tool.label}</strong>
            {tool.href === "/admin/model-management" && (
              <small dir="ltr">{overview?.statuses.runtimeModel}</small>
            )}
            <ChevronLeft size={17} />
          </Link>
        ))}
      </section>
      <section className={styles.panel} id="extra-time">
        <h2>התאמות זמן לבחינה</h2>
        <div className={styles.importForm}>
          <label htmlFor="extra-time-file">
            קובץ Excel או CSV עם העמודות <bdi>ID</bdi> ו־<bdi>PERCENTAGE</bdi> (0–100)
          </label>
          <input
            id="extra-time-file"
            type="file"
            accept=".xlsx,.csv"
            key={uploadResult ? "uploaded" : "choose"}
            onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
          />
          <button
            className={styles.upload}
            disabled={uploading || !selectedFile}
            onClick={handleUploadExtraTime}
          >
            <FileUp size={16} />
            {uploading ? "מעלה…" : "העלאת התאמות"}
          </button>
          {uploadResult && (
            <div role="status">
              {uploadResult.message}
              {uploadResult.summary && (
                <p>
                  נוספו {uploadResult.summary.inserted} · עודכנו {uploadResult.summary.updated} ·
                  שגיאות {uploadResult.summary.errors}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
