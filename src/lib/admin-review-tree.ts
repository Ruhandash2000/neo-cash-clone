/**
 * Pure hierarchy aggregation & payment-status classification helpers
 * for the Admin Section Review Panel.
 */

export type ReviewDepartment = {
  id: string;
  name: string;
  is_archived?: boolean;
};

export type ReviewClass = {
  id: string;
  department_id: string | null;
  name: string;
  semester: string | null;
  session_year: string | null;
  is_archived?: boolean;
};

export type ReviewSection = {
  id: string;
  class_id: string;
  name: string;
  is_archived?: boolean;
};

export type ReviewStudent = {
  id: string;
  email: string | null;
  full_name: string | null;
  student_id: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  department?: string | null;
  department_id: string | null;
  class_year?: string | null;
  class_id: string | null;
  section?: string | null;
  section_id: string | null;
  semester: string | null;
  session_year: string | null;
  admission_status: string | null;
};

export type ReviewFee = {
  id: string;
  user_id: string;
  title: string;
  amount: number | string;
  category?: string | null;
  status: string;
  due_date?: string | null;
  paid_date?: string | null;
  approved_partial_amt?: number | string | null;
};

export type ReviewTransaction = {
  id: string;
  user_id: string;
  title?: string | null;
  amount: number | string;
  type?: string | null;
  kind?: string | null;
  status?: string | null;
  payment_method?: string | null;
  receipt_number?: string | null;
  occurred_at?: string | null;
  created_at?: string | null;
};

export type ReviewPartialApp = {
  id: string;
  user_id?: string | null;
  student_id: string;
  fee_id?: string | null;
  fee_title?: string | null;
  requested_amount?: number | string | null;
  approved_amount?: number | string | null;
  status: string;
  new_deadline?: string | null;
  approval_source?: string | null;
  ai_match_score?: number | null;
  guardian_name?: string | null;
  guardian_phone?: string | null;
  created_at?: string | null;
};

export type StudentPaymentStatus =
  | "paid"
  | "partial_pending"
  | "partial_approved"
  | "overdue"
  | "unpaid"
  | "no_fees";

export type EnrichedReviewStudent = ReviewStudent & {
  fees: ReviewFee[];
  transactions: ReviewTransaction[];
  partialApps: ReviewPartialApp[];
  totalBilled: number;
  totalPaid: number;
  totalDue: number;
  paymentStatus: StudentPaymentStatus;
  hasPendingPartial: boolean;
};

export type ScopeFinancialStats = {
  studentCount: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  overdueCount: number;
  noFeesCount: number;
  totalBilled: number;
  totalCollected: number;
  totalOutstanding: number;
  collectionRate: number;
};

const PENDING_PARTIAL_STATUSES = new Set(["submitted", "pending_admin", "forwarded_head", "pending"]);
const APPROVED_PARTIAL_STATUSES = new Set(["approved", "head_approved", "partial_approved"]);

export function classifyStudentPaymentStatus(
  fees: ReviewFee[],
  partialApps: ReviewPartialApp[],
  now: Date = new Date(),
): StudentPaymentStatus {
  if (partialApps.some((app) => PENDING_PARTIAL_STATUSES.has(String(app.status).toLowerCase()))) {
    return "partial_pending";
  }

  const hasUnpaidFee = fees.some((f) => String(f.status).toLowerCase() !== "paid");
  if (
    fees.some((f) => String(f.status).toLowerCase() === "partial_approved") ||
    (hasUnpaidFee &&
      partialApps.some((app) => APPROVED_PARTIAL_STATUSES.has(String(app.status).toLowerCase())))
  ) {
    return "partial_approved";
  }

  const nowMs = now.getTime();
  const isOverdue = fees.some((f) => {
    const status = String(f.status).toLowerCase();
    if (status === "paid") return false;
    if (status === "overdue") return true;
    if (f.due_date) {
      const dueMs = new Date(f.due_date).getTime();
      if (!Number.isNaN(dueMs) && dueMs < nowMs) return true;
    }
    return false;
  });

  if (isOverdue) return "overdue";
  if (hasUnpaidFee) return "unpaid";
  if (fees.length > 0) return "paid";
  return "no_fees";
}

export function enrichStudentsWithFinancials(
  students: ReviewStudent[],
  fees: ReviewFee[],
  transactions: ReviewTransaction[],
  partialApps: ReviewPartialApp[],
  now: Date = new Date(),
): EnrichedReviewStudent[] {
  const feesByUser = new Map<string, ReviewFee[]>();
  for (const fee of fees) {
    const list = feesByUser.get(fee.user_id) ?? [];
    list.push(fee);
    feesByUser.set(fee.user_id, list);
  }

  const txnsByUser = new Map<string, ReviewTransaction[]>();
  for (const txn of transactions) {
    const list = txnsByUser.get(txn.user_id) ?? [];
    list.push(txn);
    txnsByUser.set(txn.user_id, list);
  }

  const appsByUser = new Map<string, ReviewPartialApp[]>();
  for (const app of partialApps) {
    const ownerId = app.user_id || app.student_id;
    if (!ownerId) continue;
    const list = appsByUser.get(ownerId) ?? [];
    list.push(app);
    appsByUser.set(ownerId, list);
  }

  return students.map((student) => {
    const studentFees = feesByUser.get(student.id) ?? [];
    const studentTxns = txnsByUser.get(student.id) ?? [];
    const studentApps = appsByUser.get(student.id) ?? [];

    let totalBilled = 0;
    let totalPaid = 0;
    let totalDue = 0;

    for (const fee of studentFees) {
      const amount = Number(fee.amount) || 0;
      totalBilled += amount;
      if (String(fee.status).toLowerCase() === "paid") {
        totalPaid += amount;
      } else {
        totalDue += amount;
      }
    }

    const paymentStatus = classifyStudentPaymentStatus(studentFees, studentApps, now);
    const hasPendingPartial = studentApps.some((app) =>
      PENDING_PARTIAL_STATUSES.has(String(app.status).toLowerCase()),
    );

    return {
      ...student,
      fees: studentFees,
      transactions: studentTxns,
      partialApps: studentApps,
      totalBilled,
      totalPaid,
      totalDue,
      paymentStatus,
      hasPendingPartial,
    };
  });
}

export function computeScopeStats(students: EnrichedReviewStudent[]): ScopeFinancialStats {
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let overdueCount = 0;
  let noFeesCount = 0;
  let totalBilled = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;

  for (const student of students) {
    totalBilled += student.totalBilled;
    totalCollected += student.totalPaid;
    totalOutstanding += student.totalDue;

    switch (student.paymentStatus) {
      case "paid":
        paidCount += 1;
        break;
      case "partial_pending":
      case "partial_approved":
        partialCount += 1;
        break;
      case "overdue":
        overdueCount += 1;
        break;
      case "unpaid":
        unpaidCount += 1;
        break;
      default:
        noFeesCount += 1;
        break;
    }
  }

  const collectionRate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 0;

  return {
    studentCount: students.length,
    paidCount,
    partialCount,
    unpaidCount,
    overdueCount,
    noFeesCount,
    totalBilled,
    totalCollected,
    totalOutstanding,
    collectionRate,
  };
}
