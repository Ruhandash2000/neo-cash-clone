export const ADMIN_VISIBLE_TABS = ["academic", "review", "applications"] as const;
export const HEAD_VISIBLE_TABS = ["students", "approvals"] as const;

export function showsAdminReviewPanel(tab: string): boolean {
  return tab === "review";
}

export function showsAdminAcademicOperations(tab: string): boolean {
  return tab !== "applications" && tab !== "review";
}

export function showsHeadAcademicOverview(tab: string): boolean {
  return tab !== "approvals";
}
