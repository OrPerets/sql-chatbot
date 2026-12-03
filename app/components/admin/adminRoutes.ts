import {
  BookOpen,
  Brain,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  Coins,
  Database,
  FileText,
  GraduationCap,
  Home,
  LibraryBig,
  ListChecks,
  Settings2,
  Sparkles,
  Table2,
  UserRoundCog,
  Users,
  type LucideIcon,
} from "lucide-react";

interface AdminRoute {
  id: string;
  href: string;
  label: string;
  icon: LucideIcon;
  keywords?: string[];
  parentId?: string;
}

export const primaryRoutes: AdminRoute[] = [
  {
    id: "today",
    href: "/admin",
    label: "היום",
    icon: Home,
    keywords: ["בית", "לוח בקרה", "dashboard"],
  },
  {
    id: "assignments",
    href: "/admin/homework",
    label: "מטלות",
    icon: ClipboardList,
    keywords: ["הגשות", "ציונים", "בדיקה", "homework"],
  },
  {
    id: "students",
    href: "/admin/students",
    label: "סטודנטים",
    icon: Users,
    keywords: ["פרופילים", "ראיות", "מעקב", "students"],
  },
  {
    id: "library",
    href: "/admin/library",
    label: "ספריית הקורס",
    icon: LibraryBig,
    keywords: ["תוכן", "שאלות", "library"],
  },
  {
    id: "insights",
    href: "/admin/weekly-analytics",
    label: "תובנות",
    icon: ChartNoAxesCombined,
    keywords: ["אנליטיקה שבועית", "analytics", "דוחות"],
  },
];
export const settingsRoute: AdminRoute = {
  id: "settings",
  href: "/admin/settings",
  label: "הגדרות",
  icon: Settings2,
  keywords: ["מערכת", "settings"],
};
const routes: AdminRoute[] = [
  ...primaryRoutes,
  settingsRoute,
  {
    id: "accounts",
    parentId: "students",
    href: "/admin/users",
    label: "גישה וחשבונות",
    icon: UserRoundCog,
    keywords: ["ניהול משתמשים", "סיסמה", "users"],
  },
  {
    id: "builder",
    parentId: "assignments",
    href: "/homework/builder",
    label: "בניית מטלה",
    icon: ClipboardList,
    keywords: ["builder"],
  },
  {
    id: "exam",
    parentId: "assignments",
    href: "/admin/exam-generator",
    label: "יצירת מבחן",
    icon: GraduationCap,
    keywords: ["PDF", "exam"],
  },
  {
    id: "questions",
    parentId: "library",
    href: "/homework/questions",
    label: "בנק שאלות",
    icon: ListChecks,
    keywords: ["questions"],
  },
  {
    id: "templates",
    parentId: "library",
    href: "/admin/templates",
    label: "תבניות שאלות",
    icon: FileText,
    keywords: ["templates"],
  },
  {
    id: "new-template",
    parentId: "templates",
    href: "/admin/templates/new",
    label: "יצירת תבנית",
    icon: FileText,
  },
  {
    id: "schema",
    parentId: "library",
    href: "/admin/databases",
    label: "מבנה הטבלאות",
    icon: Database,
    keywords: ["סכמות SQL", "database", "schema"],
  },
  {
    id: "data",
    parentId: "library",
    href: "/admin/datasets",
    label: "נתונים לדוגמה",
    icon: Table2,
    keywords: ["דאטה-סטים", "datasets"],
  },
  {
    id: "weeks",
    parentId: "library",
    href: "/admin/mcp-michael",
    label: "מה מייקל מלמד השבוע",
    icon: BookOpen,
    keywords: ["MCP Michael", "הקשר", "שבועי", "סמסטר"],
  },
  {
    id: "coins",
    parentId: "settings",
    href: "/admin/coins",
    label: "מטבעות וחיובים",
    icon: Coins,
    keywords: ["תמחור", "יתרות", "coins"],
  },
  {
    id: "models",
    parentId: "settings",
    href: "/admin/model-management",
    label: "מודלי AI",
    icon: Brain,
    keywords: ["מודלים", "runtime"],
  },
  { id: "gpt", parentId: "settings", href: "/admin/test-gpt", label: "בדיקות GPT", icon: Sparkles },
];

export function getAdminRouteMatch(pathname?: string | null) {
  const path = (pathname || "/admin").replace(/\/$/, "");
  return routes
    .filter(
      (item) => path === item.href || (item.href !== "/admin" && path.startsWith(item.href + "/")),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export function getAdminBreadcrumbs(pathname?: string | null): AdminRoute[] {
  let route: AdminRoute | undefined = getAdminRouteMatch(pathname);
  const chain: AdminRoute[] = [];
  while (route) {
    chain.unshift(route);
    const parentId: string | undefined = route.parentId;
    route = parentId ? routes.find((item) => item.id === parentId) : undefined;
  }
  return chain;
}

export function getAdminCommandItems() {
  return [
    ...routes,
    ...[
      {
        id: "pending",
        href: "/admin?queue=awaiting_review",
        label: "הגשות לבדיקה",
        icon: ClipboardList,
        keywords: ["ממתינות", "בדוק הגשות"],
      },
      { id: "account", href: "/admin/users?panel=add", label: "הוספת משתמש", icon: Users },
      {
        id: "extra-time",
        href: "/admin/settings#extra-time",
        label: "העלאת התאמות זמן",
        icon: CalendarDays,
      },
      {
        id: "override",
        href: "/admin/homework?mode=students&view=override",
        label: "פתיחות אישיות",
        icon: CalendarClock,
      },
    ],
  ].map((item) => ({ ...item, description: item.label, keywords: item.keywords || [] }));
}
