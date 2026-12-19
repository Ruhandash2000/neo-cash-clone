export const YEAR_OPTIONS = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year",
] as const;

export const SEMESTER_OPTIONS = [
  "1st Semester",
  "2nd Semester",
  "3rd Semester",
  "4th Semester",
  "5th Semester",
  "6th Semester",
  "7th Semester",
  "8th Semester",
  "9th Semester",
  "10th Semester",
] as const;

export const SESSION_OPTIONS = [
  "2024–2025",
  "2025–2026",
  "2026–2027",
  "2027–2028",
] as const;

export const MAX_SECTIONS_PER_SEMESTER = 6;

const ORDINAL_MAP: Record<string, number> = {
  "1st": 1,
  "2nd": 2,
  "3rd": 3,
  "4th": 4,
  "5th": 5,
  "6th": 6,
  "7th": 7,
  "8th": 8,
  "9th": 9,
  "10th": 10,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};

export function extractOrdinalRank(label: string | null | undefined): number {
  if (!label) return 999;
  const lower = label.toLowerCase();
  for (const [token, rank] of Object.entries(ORDINAL_MAP)) {
    if (lower.includes(token)) return rank;
  }
  const numMatch = lower.match(/\d+/);
  if (numMatch) return Number(numMatch[0]);
  return 999;
}

export function sortByOrdinalThenAlpha(a: string, b: string): number {
  const ra = extractOrdinalRank(a);
  const rb = extractOrdinalRank(b);
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b);
}

export function defaultSemesterForYear(year: string): string {
  const rank = extractOrdinalRank(year);
  if (rank >= 1 && rank <= 5) {
    const semIndex = (rank - 1) * 2;
    return SEMESTER_OPTIONS[semIndex] ?? "1st Semester";
  }
  return "1st Semester";
}

export interface ScopeFilterLike {
  departmentId: string;
  classId: string;
  sectionId: string;
  sessionYear: string;
  semester: string;
}

export interface StudentScopeLike {
  id: string;
  department_id: string | null;
  class_id: string | null;
  section_id: string | null;
  semester: string | null;
  session_year: string | null;
  admission_status: string | null;
}

export function matchApprovedStudentsForScope<T extends StudentScopeLike>(
  students: T[],
  scope: ScopeFilterLike,
): T[] {
  return students.filter((s) => {
    if (s.admission_status !== "approved") return false;
    if (scope.departmentId && s.department_id !== scope.departmentId) return false;
    if (scope.classId && s.class_id !== scope.classId) return false;
    if (scope.sectionId && s.section_id !== scope.sectionId) return false;
    if (scope.sessionYear && (s.session_year ?? "") !== scope.sessionYear) return false;
    if (scope.semester && (s.semester ?? "") !== scope.semester) return false;
    return true;
  });
}
