/** The owner's addresses, from ADMIN_EMAILS. Apart from lib/admin so code without a session can ask. */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}
