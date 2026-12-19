import { describe, expect, it } from "vitest";
import {
  classifyStudentPaymentStatus,
  computeScopeStats,
  enrichStudentsWithFinancials,
  type ReviewFee,
  type ReviewPartialApp,
  type ReviewStudent,
} from "@/lib/admin-review-tree";

const NOW = new Date("2026-12-19T12:00:00Z");

describe("admin review hierarchy aggregation", () => {
  it("classifies student payment statuses accurately", () => {
    expect(classifyStudentPaymentStatus([], [], NOW)).toBe("no_fees");

    expect(
      classifyStudentPaymentStatus(
        [{ id: "f1", user_id: "u1", title: "Tuition", amount: 5000, status: "paid" }],
        [],
        NOW,
      ),
    ).toBe("paid");

    expect(
      classifyStudentPaymentStatus(
        [
          {
            id: "f2",
            user_id: "u1",
            title: "Tuition",
            amount: 5000,
            status: "due",
            due_date: "2026-12-25T00:00:00Z",
          },
        ],
        [],
        NOW,
      ),
    ).toBe("unpaid");

    expect(
      classifyStudentPaymentStatus(
        [
          {
            id: "f3",
            user_id: "u1",
            title: "Tuition",
            amount: 5000,
            status: "due",
            due_date: "2026-12-10T00:00:00Z",
          },
        ],
        [],
        NOW,
      ),
    ).toBe("overdue");

    expect(
      classifyStudentPaymentStatus(
        [{ id: "f4", user_id: "u1", title: "Tuition", amount: 5000, status: "due" }],
        [{ id: "a1", student_id: "u1", status: "pending_admin" }],
        NOW,
      ),
    ).toBe("partial_pending");

    expect(
      classifyStudentPaymentStatus(
        [{ id: "f5", user_id: "u1", title: "Tuition", amount: 5000, status: "partial_approved" }],
        [],
        NOW,
      ),
    ).toBe("partial_approved");
  });

  it("enriches students and computes accurate scope financial stats", () => {
    const students: ReviewStudent[] = [
      {
        id: "s1",
        email: "s1@example.com",
        full_name: "Student One",
        student_id: "101",
        department_id: "d1",
        class_id: "c1",
        section_id: "sec1",
        semester: "8th",
        session_year: "2026",
        admission_status: "approved",
      },
      {
        id: "s2",
        email: "s2@example.com",
        full_name: "Student Two",
        student_id: "102",
        department_id: "d1",
        class_id: "c1",
        section_id: "sec1",
        semester: "8th",
        session_year: "2026",
        admission_status: "approved",
      },
      {
        id: "s3",
        email: "s3@example.com",
        full_name: "Student Three",
        student_id: "103",
        department_id: "d1",
        class_id: "c1",
        section_id: "sec1",
        semester: "8th",
        session_year: "2026",
        admission_status: "approved",
      },
    ];

    const fees: ReviewFee[] = [
      { id: "f1", user_id: "s1", title: "Exam", amount: 6000, status: "paid" },
      {
        id: "f2",
        user_id: "s2",
        title: "Exam",
        amount: 6000,
        status: "due",
        due_date: "2026-12-01T00:00:00Z",
      },
      { id: "f3", user_id: "s3", title: "Exam", amount: 6000, status: "due" },
    ];

    const apps: ReviewPartialApp[] = [{ id: "a1", student_id: "s3", status: "submitted" }];

    const enriched = enrichStudentsWithFinancials(students, fees, [], apps, NOW);
    const stats = computeScopeStats(enriched);

    expect(stats).toEqual({
      studentCount: 3,
      paidCount: 1,
      partialCount: 1,
      unpaidCount: 0,
      overdueCount: 1,
      noFeesCount: 0,
      totalBilled: 18000,
      totalCollected: 6000,
      totalOutstanding: 12000,
      collectionRate: 33,
    });
    expect(enriched[2]?.hasPendingPartial).toBe(true);
  });
});
