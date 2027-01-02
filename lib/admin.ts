import { adminEmails } from "@/lib/admin-emails";
import { getSession } from "@/lib/auth";

// Admin gate: a comma-separated ADMIN_EMAILS allowlist. The signed-in session email
// (server-derived, unspoofable) must be on it. No env set → no admins (fail closed).
export { adminEmails };

export async function isAdmin(): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  const allow = adminEmails();
  return allow.includes(session.email.toLowerCase());
}
