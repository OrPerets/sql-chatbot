"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { GraduationCap, KeyRound } from "lucide-react";
import { useState } from "react";
import { useAdminShell } from "./AdminShell";
import StudentProfiles from "./StudentProfiles";
import UsersManagementPage from "./UsersManagementPage";
import styles from "./LecturerPages.module.css";

export default function StudentsWorkspace({
  accountRoute = false,
}: {
  accountRoute?: boolean;
}) {
  const params = useSearchParams();
  const { academicPeriodQuery } = useAdminShell();
  const accounts = accountRoute || params.get("view") === "accounts";
  const [search, setSearch] = useState(params.get("search") || "");
  function viewLink(access: boolean) {
    const q = new URLSearchParams();
    if (access) q.set("view", "accounts");
    if (search.trim()) q.set("search", search.trim());
    return q.size ? `/admin/students?${q}` : "/admin/students";
  }
  return (
    <div className={styles.page} dir="rtl">
      <header className={styles.heading}>
        <h1>סטודנטים</h1>
      </header>
      <nav className={styles.tabs} aria-label="תצוגת סטודנטים">
        <Link
          href={viewLink(false)}
          aria-current={!accounts ? "page" : undefined}
        >
          <GraduationCap size={17} />
          למידה
        </Link>
        <Link
          href={viewLink(true)}
          aria-current={accounts ? "page" : undefined}
        >
          <KeyRound size={17} />
          גישה לחשבון
        </Link>
      </nav>
      {accounts ? (
        <UsersManagementPage
          key={academicPeriodQuery}
          sharedSearch={search}
          onSearch={setSearch}
        />
      ) : (
        <StudentProfiles
          key={academicPeriodQuery}
          sharedSearch={search}
          onSearch={setSearch}
        />
      )}
    </div>
  );
}
