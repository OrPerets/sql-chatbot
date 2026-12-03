import AdminShell from "@/app/components/admin/AdminShell";
import StudentsWorkspace from "@/app/components/admin/StudentsWorkspace";

export default function AdminStudentsPage() {
  return <AdminShell><StudentsWorkspace accountRoute /></AdminShell>;
}
