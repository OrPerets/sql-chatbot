export function assignmentRosterHref(setId?: string, requested?: string | null) {
  const fallback =
    "/admin/homework?" + new URLSearchParams(setId ? { mode: "students", setId } : { mode: "students" });
  if (!requested) return fallback;
  try {
    const url = new URL(requested, "https://michael.local");
    if (url.origin === "https://michael.local" && url.pathname === "/admin/homework")
      return url.pathname + url.search;
  } catch {
    /* Invalid saved link. */
  }
  return fallback;
}
