import { Suspense, type ReactNode } from "react";
import { BuilderShell } from "./components/BuilderShell";

export default function BuilderLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p>טוען מטלה…</p>}><BuilderShell>{children}</BuilderShell></Suspense>;
}
