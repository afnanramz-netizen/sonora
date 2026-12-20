import { redirect } from "next/navigation";

/** /admin goes to the dashboard, whose own check sends strangers to sign in. */
export default function AdminIndex() {
  redirect("/admin/dashboard");
}
