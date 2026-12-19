import { describe, it, expect } from "vitest";
import {
  defaultSemesterForYear,
  extractOrdinalRank,
  matchApprovedStudentsForScope,
  sortByOrdinalThenAlpha,
} from "../src/lib/academic-hierarchy";

describe("academic-hierarchy helpers", () => {
  it("extracts ordinal ranks and sorts semesters 1st through 10th cleanly", () => {
    const unsorted = ["10th Semester", "2nd Semester", "1st Semester", "8th Semester", "3rd Semester"];
    expect([...unsorted].sort(sortByOrdinalThenAlpha)).toEqual([
      "1st Semester",
      "2nd Semester",
      "3rd Semester",
      "8th Semester",
      "10th Semester",
    ]);
    expect(extractOrdinalRank("4th Year")).toBe(4);
  });

  it("suggests the right starting semester for each academic year", () => {
    expect(defaultSemesterForYear("1st Year")).toBe("1st Semester");
    expect(defaultSemesterForYear("2nd Year")).toBe("3rd Semester");
    expect(defaultSemesterForYear("4th Year")).toBe("7th Semester");
  });

  it("matches only approved students within a cascading scope", () => {
    const students = [
      {
        id: "s1",
        department_id: "d-cse",
        class_id: "c-1",
        section_id: "sec-a",
        semester: "1st Semester",
        session_year: "2026–2027",
        admission_status: "approved",
      },
      {
        id: "s2",
        department_id: "d-cse",
        class_id: "c-1",
        section_id: "sec-a",
        semester: "1st Semester",
        session_year: "2026–2027",
        admission_status: "pending",
      },
      {
        id: "s3",
        department_id: "d-bba",
        class_id: "c-2",
        section_id: "sec-b",
        semester: "1st Semester",
        session_year: "2026–2027",
        admission_status: "approved",
      },
    ];

    expect(
      matchApprovedStudentsForScope(students, {
        departmentId: "d-cse",
        classId: "",
        sectionId: "",
        sessionYear: "",
        semester: "",
      }).map((s) => s.id),
    ).toEqual(["s1"]);
  });
});
