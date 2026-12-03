"use client";

import { Suspense } from "react";
import AdminShell from "./admin/AdminShell";
import CommandCenter from "./admin/CommandCenter";

export default function AdminPage() {
  return (
    <AdminShell>
      <Suspense fallback={<p role="status">טוען את תור הבדיקה…</p>}><CommandCenter /></Suspense>
    </AdminShell>
  );
}
