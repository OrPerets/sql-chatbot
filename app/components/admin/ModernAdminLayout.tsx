"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { useAdminShell } from "./AdminShell";
import ModernHeader from "./ModernHeader";
import Sidebar from "./Sidebar";
import styles from "./ModernAdminLayout.module.css";

interface ModernAdminLayoutProps {
  children: React.ReactNode;
  currentUser?: string | null;
  onLogout: () => void;
}

export default function ModernAdminLayout({
  children,
  currentUser,
  onLogout,
}: ModernAdminLayoutProps) {
  const pathname = usePathname();
  const { academicPeriod, setAcademicPeriod } = useAdminShell();
  const sidebarContainerRef = useRef<HTMLDivElement | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);

      if (!mobile) {
        setIsMobileMenuOpen(false);
      }
    };

    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isMobileMenuOpen) {
      document.body.style.overflow = "";
      return;
    }

    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileMenuOpen]);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const panel = sidebarContainerRef.current;
    const firstLink = panel?.querySelector<HTMLElement>("a");
    firstLink?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileMenuOpen(false);
      if (event.key !== "Tab" || !panel) return;
      const links = [...panel.querySelectorAll<HTMLElement>("a, button")].filter(item => item.offsetWidth > 0);
      const first = links[0], last = links[links.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.getElementById("lecturer-menu-trigger")?.focus();
    };
  }, [isMobileMenuOpen]);

  const handleToggleSidebar = () => {
    if (isMobile) {
      setIsMobileMenuOpen((current) => !current);
      return;
    }
    setIsSidebarCollapsed((current) => !current);
  };

  return (
    <div data-lecturer-theme className={styles.layout} dir="rtl">
      {isMobile && isMobileMenuOpen ? (
        <button
          type="button"
          className={styles.mobileOverlay}
          onClick={() => setIsMobileMenuOpen(false)}
          aria-label="סגור תפריט"
        />
      ) : null}

      <div
        id="lecturer-sidebar" ref={sidebarContainerRef}
        role={isMobile && isMobileMenuOpen ? "dialog" : undefined}
        aria-modal={isMobile && isMobileMenuOpen ? true : undefined}
        aria-label={isMobile && isMobileMenuOpen ? "ניווט מרצה" : undefined}
        className={`${styles.sidebarContainer} ${
          isMobileMenuOpen ? styles.sidebarContainerOpen : ""
        }`}
      >
        {isMobile && isMobileMenuOpen && <button type="button" className={styles.closeMenu} onClick={() => setIsMobileMenuOpen(false)}>סגירה</button>}
        <Sidebar
          isCollapsed={!isMobile && isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          onNavigate={() => setIsMobileMenuOpen(false)}
        />
      </div>

      <div
        className={`${styles.mainContent} ${
          !isMobile && isSidebarCollapsed ? styles.mainContentCollapsed : ""
        }`}
      >
        <ModernHeader
          currentUser={currentUser}
          academicPeriod={academicPeriod}
          onAcademicPeriodChange={setAcademicPeriod}
          onLogout={onLogout}
          isSidebarCollapsed={!isMobile && isSidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          showMobileMenu={isMobileMenuOpen}
          onToggleMobileMenu={() => setIsMobileMenuOpen((current) => !current)}
        />

        <main className={styles.contentWrapper}>
          <div className={styles.pageContent}>{children}</div>
        </main>
      </div>
    </div>
  );
}
