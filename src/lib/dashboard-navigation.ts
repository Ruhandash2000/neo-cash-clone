export const ADMIN_VISIBLE_TABS = ["academic", "applications"] as const;
export const HEAD_VISIBLE_TABS = ["students", "approvals"] as const;

export function showsAdminAcademicOperations(tab: string): boolean {
  return tab !== "applications";
}

export function showsHeadAcademicOverview(tab: string): boolean {
  return tab !== "approvals";
}
