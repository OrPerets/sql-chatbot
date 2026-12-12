"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight, GraduationCap } from "lucide-react";
import { getAdminBreadcrumbs, primaryRoutes, settingsRoute } from "./adminRoutes";
import styles from "./Sidebar.module.css";

interface SidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate?: () => void;
}

export default function Sidebar({ isCollapsed, onToggleCollapse, onNavigate }: SidebarProps) {
  const active = getAdminBreadcrumbs(usePathname())[0]?.id;
  function link(route: typeof settingsRoute) {
    const Icon = route.icon;
    return (
      <Link
        key={route.id}
        href={route.href}
        onClick={onNavigate}
        aria-label={route.label}
        title={isCollapsed ? route.label : undefined}
        aria-current={route.id === active ? "page" : undefined}
        className={styles.navLink}
      >
        <Icon size={20} aria-hidden="true" />
        {!isCollapsed && <span>{route.label}</span>}
      </Link>
    );
  }
  return (
    <aside className={styles.sidebar} data-collapsed={isCollapsed}>
      <div className={styles.brand}>
        <span className={styles.mark}>
          <GraduationCap size={23} />
        </span>
        {!isCollapsed && (
          <div>
            <strong>מייקל</strong>
            <small>מרחב המרצה</small>
          </div>
        )}
      </div>
      <nav className={styles.navigation} aria-label="ניווט מרצה">
        {primaryRoutes.map(link)}
      </nav>
      <div className={styles.footer}>
        {link(settingsRoute)}
        <button
          className={styles.collapse}
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? "הרחבת תפריט" : "צמצום תפריט"}
        >
          {isCollapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>
    </aside>
  );
}
