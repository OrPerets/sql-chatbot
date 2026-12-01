import type { Viewport } from "next";
import { GradeHomeworkClient } from "./GradeHomeworkClient";

export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 10, userScalable: true };

interface GradePageProps {
  params: Promise<{ setId: string }>;
}

export default async function GradeHomeworkPage({ params }: GradePageProps) {
  const { setId } = await params;
  return <GradeHomeworkClient setId={setId} />;
}
