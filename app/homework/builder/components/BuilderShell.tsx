"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { PropsWithChildren } from "react";
import { BookOpen, LayoutDashboard, PlusSquare } from "lucide-react";
import { useHomeworkLocale } from "@/app/homework/context/HomeworkLocaleProvider";
import { assignmentRosterHref } from "./roster-navigation";
import styles from "./BuilderShell.module.css";

type BuilderShellProps = PropsWithChildren<{ activePath?: string }>;

const navLinks = [
  { href: "/homework/builder", labelKey: "builder.nav.dashboard", icon: LayoutDashboard },
  { href: "/homework/builder/create", labelKey: "builder.nav.create", icon: PlusSquare },
  { href: "/homework", labelKey: "builder.nav.home", icon: BookOpen },
];

export function BuilderShell({ children, activePath }: BuilderShellProps) {
  const pathname = usePathname();
  const { t, direction } = useHomeworkLocale();
  const currentPath = activePath ?? pathname;
  const params = useSearchParams();
  const setId = currentPath?.match(/^\/homework\/builder\/([^/]+)\//)?.[1];
  const back = assignmentRosterHref(setId, params.get("returnTo"));

  const isGradePage = currentPath?.includes("/grade");
  const isPreviewPage = currentPath?.includes("/preview");
  const isFullBleed = isGradePage || isPreviewPage;


  const isLinkActive = (href: string) => {
    if (!currentPath) return false;
    if (href === "/homework") return currentPath === href;
    return currentPath === href || currentPath.startsWith(`${href}/`);
  };

  return (
    <div className={styles.container} dir={direction} data-hide-sidebar={isFullBleed || undefined} data-full-bleed={isPreviewPage || undefined}>
      {!isFullBleed && (
        <aside className={styles.sidebar}>
          <div className={styles.brand}>
            <div className={styles.brandBadge}>
              <BookOpen size={20} />
            </div>
            <div>
              <div className={styles.brandEyebrow}>{t("builder.logo")}</div>
              <div className={styles.brandTitle}>{t("builder.shell.title")}</div>

            </div>
          </div>
          <nav className={styles.nav}>
            {navLinks.map((link) => {
              const Icon = link.icon;
              const isActive = isLinkActive(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href === "/homework/builder" ? back : link.href}
                  className={isActive ? `${styles.navLink} ${styles.active}` : styles.navLink}
                >
                  <Icon size={18} />
                  {link.href === "/homework/builder" ? "מטלות והגשות" : t(link.labelKey)}
                </Link>
              );
            })}
          </nav>

        </aside>
      )}
      <section className={styles.content}>{children}</section>
    </div>
  );
}
