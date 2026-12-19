import { describe, expect, it } from "vitest";
import {
  ADMIN_VISIBLE_TABS,
  HEAD_VISIBLE_TABS,
  showsAdminAcademicOperations,
  showsAdminReviewPanel,
  showsHeadAcademicOverview,
} from "../src/lib/dashboard-navigation";

describe("database-backed role navigation", () => {
  it("exposes Admin academic operations, section review, and partial payments queue", () => {
    expect(ADMIN_VISIBLE_TABS).toEqual(["academic", "review", "applications"]);
    expect(showsAdminAcademicOperations("academic")).toBe(true);
    expect(showsAdminAcademicOperations("students")).toBe(true);
    expect(showsAdminAcademicOperations("bulk")).toBe(true);
    expect(showsAdminAcademicOperations("analytics")).toBe(true);
    expect(showsAdminAcademicOperations("applications")).toBe(false);
    expect(showsAdminAcademicOperations("review")).toBe(false);
    expect(showsAdminReviewPanel("review")).toBe(true);
    expect(showsAdminReviewPanel("academic")).toBe(false);
  });

  it("exposes the Head's read-only academic overview and payment approvals", () => {
    expect(HEAD_VISIBLE_TABS).toEqual(["students", "approvals"]);
    expect(showsHeadAcademicOverview("students")).toBe(true);
    expect(showsHeadAcademicOverview("financial")).toBe(true);
    expect(showsHeadAcademicOverview("trophy")).toBe(true);
    expect(showsHeadAcademicOverview("approvals")).toBe(false);
  });
});
