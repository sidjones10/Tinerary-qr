/**
 * Story 79: report something only the browser sees (signing in to admin,
 * opening a user) to the audit log. The server records it as the signed-in
 * admin and accepts only the actions in CLIENT_REPORTED_ACTIONS.
 * Never throws: a failed report must not break the admin page.
 */
export function reportAdminAction(
  action: "admin_sign_in" | "user_viewed",
  target?: { type: "user" | "trip"; id: string; label?: string | null },
): void {
  try {
    void fetch("/api/admin/audit-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, target }),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // ignore
  }
}

/** Once per browser session per admin. */
export function reportAdminSignIn(userId: string): void {
  try {
    const key = `tinerary-admin-signed-in:${userId}`
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, new Date().toISOString())
  } catch {
    // no sessionStorage: report anyway
  }
  reportAdminAction("admin_sign_in")
}
