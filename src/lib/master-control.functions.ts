/**
 * Neo Cash AI — Master Platform Controller Server Functions
 * Enterprise / Banking-grade global oversight across all institutions, accounts,
 * wallets, fee ledgers, transactions, and platform-wide broadcasts.
 *
 * Security: Every handler enforces `requireSupabaseAuth` + server-side `profiles.role === 'provisioner'`.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const adminDb = supabaseAdmin as any;

async function requireMasterRole(userId: string): Promise<void> {
  const { data, error } = await adminDb
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();

  if (error || data?.role !== "provisioner") {
    throw new Error("Unauthorized: Master Platform Controller privileges required.");
  }
}

async function logMasterAudit(
  actorUserId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  summary: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    await adminDb.from("master_audit_logs").insert({
      actor_user_id: actorUserId,
      action,
      target_type: targetType,
      target_id: targetId,
      summary,
      details,
    });
  } catch {
    // Best-effort: never fail the primary action if audit table migration hasn't been run yet
  }
}

export type MasterInstitutionSummary = {
  id: string;
  name: string;
  type: string;
  location: string;
  website_url: string | null;
  is_active: boolean;
  is_verified: boolean;
  studentCount: number;
  adminCount: number;
  headCount: number;
  walletLiquidity: number;
  feesCollected: number;
  feesOutstanding: number;
};

export type MasterAccountRow = {
  id: string;
  email: string;
  fullName: string;
  username: string;
  role: string;
  institutionId: string | null;
  institutionName: string;
  studentId: string | null;
  admissionStatus: string | null;
  availableBalance: number;
  createdAt: string | null;
};

export type MasterTransactionRow = {
  id: string;
  userId: string;
  userName: string;
  institutionId: string | null;
  institutionName: string;
  title: string;
  amount: number;
  type: string;
  status: string;
  paymentMethod: string;
  receiptNumber: string | null;
  createdAt: string;
};

export type MasterFeeRow = {
  id: string;
  userId: string;
  userName: string;
  institutionId: string | null;
  institutionName: string;
  title: string;
  amount: number;
  status: string;
  dueDate: string | null;
};

export type MasterOverviewPayload = {
  kpis: {
    totalInstitutions: number;
    activeInstitutions: number;
    totalUsers: number;
    totalStudents: number;
    totalAdmins: number;
    totalHeads: number;
    totalWalletLiquidity: number;
    totalFeesCollected: number;
    totalFeesOutstanding: number;
    totalDonations: number;
    totalTransactions: number;
  };
  institutions: MasterInstitutionSummary[];
  recentTransactions: MasterTransactionRow[];
};

async function fetchAllAuthEmails(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  let page = 1;
  while (page <= 5) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email) map.set(u.id, u.email);
    }
    if (users.length < 1000) break;
    page += 1;
  }
  return map;
}

export const getMasterOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MasterOverviewPayload> => {
    await requireMasterRole(context.userId);

    const [instRes, profRes, walletRes, feeRes, txnRes, donRes] = await Promise.all([
      adminDb
        .from("institutions")
        .select("id, name, type, location, website_url, is_active, is_verified")
        .order("name"),
      adminDb
        .from("profiles")
        .select("id, full_name, role, institution_id"),
      adminDb
        .from("wallets")
        .select("user_id, available_balance"),
      adminDb
        .from("fees")
        .select("id, user_id, institution_id, amount, status"),
      adminDb
        .from("transactions")
        .select("id, user_id, institution_id, title, amount, type, kind, status, payment_method, receipt_number, occurred_at, created_at")
        .order("created_at", { ascending: false })
        .limit(120),
      adminDb
        .from("donations")
        .select("amount"),
    ]);

    const institutions = (instRes.data ?? []) as Array<{
      id: string;
      name: string;
      type: string;
      location: string | null;
      website_url: string | null;
      is_active: boolean;
      is_verified: boolean;
    }>;
    const profiles = (profRes.data ?? []) as Array<{
      id: string;
      full_name: string | null;
      role: string;
      institution_id: string | null;
    }>;
    const wallets = (walletRes.data ?? []) as Array<{
      user_id: string;
      available_balance: number | null;
      pending_balance: number | null;
    }>;
    const fees = (feeRes.data ?? []) as Array<{
      id: string;
      user_id: string;
      institution_id: string | null;
      amount: number | null;
      status: string | null;
    }>;
    const txns = (txnRes.data ?? []) as Array<Record<string, unknown>>;
    const donations = (donRes.data ?? []) as Array<{ amount: number | null }>;

    const instNameById = new Map(institutions.map((i) => [i.id, i.name]));
    const profById = new Map(profiles.map((p) => [p.id, p]));
    const walletByUser = new Map<string, number>();
    let totalWalletLiquidity = 0;

    for (const w of wallets) {
      const bal = Number(w.available_balance ?? 0);
      walletByUser.set(w.user_id, bal);
      totalWalletLiquidity += bal;
    }

    const summaryMap = new Map<string, MasterInstitutionSummary>();
    for (const inst of institutions) {
      summaryMap.set(inst.id, {
        id: inst.id,
        name: inst.name,
        type: inst.type || "Institution",
        location: inst.location || "Bangladesh",
        website_url: inst.website_url ?? null,
        is_active: Boolean(inst.is_active),
        is_verified: Boolean(inst.is_verified),
        studentCount: 0,
        adminCount: 0,
        headCount: 0,
        walletLiquidity: 0,
        feesCollected: 0,
        feesOutstanding: 0,
      });
    }

    let totalStudents = 0;
    let totalAdmins = 0;
    let totalHeads = 0;

    for (const p of profiles) {
      if (p.role === "student") totalStudents += 1;
      else if (p.role === "admin") totalAdmins += 1;
      else if (p.role === "head") totalHeads += 1;

      if (p.institution_id && summaryMap.has(p.institution_id)) {
        const s = summaryMap.get(p.institution_id)!;
        if (p.role === "student") s.studentCount += 1;
        else if (p.role === "admin") s.adminCount += 1;
        else if (p.role === "head") s.headCount += 1;
        s.walletLiquidity += walletByUser.get(p.id) ?? 0;
      }
    }

    let totalFeesCollected = 0;
    let totalFeesOutstanding = 0;
    for (const f of fees) {
      const amt = Number(f.amount ?? 0);
      const st = String(f.status ?? "").toLowerCase();
      const isPaid = st === "paid" || st === "completed";
      if (isPaid) totalFeesCollected += amt;
      else totalFeesOutstanding += amt;

      const instId = f.institution_id || profById.get(f.user_id)?.institution_id || null;
      if (instId && summaryMap.has(instId)) {
        const s = summaryMap.get(instId)!;
        if (isPaid) s.feesCollected += amt;
        else s.feesOutstanding += amt;
      }
    }

    const totalDonations = donations.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);

    const recentTransactions: MasterTransactionRow[] = txns.map((t) => {
      const uid = String(t["user_id"] ?? "");
      const prof = profById.get(uid);
      const instId = (t["institution_id"] as string | null) ?? prof?.institution_id ?? null;
      return {
        id: String(t["id"] ?? ""),
        userId: uid,
        userName: prof?.full_name || "Unknown User",
        institutionId: instId,
        institutionName: instId ? (instNameById.get(instId) ?? instId) : "Platform",
        title: String(t["title"] ?? "Transaction"),
        amount: Number(t["amount"] ?? 0),
        type: String(t["type"] ?? t["kind"] ?? "fee"),
        status: String(t["status"] ?? "completed"),
        paymentMethod: String(t["payment_method"] ?? "Neo Wallet"),
        receiptNumber: (t["receipt_number"] as string | null) ?? null,
        createdAt: String(t["occurred_at"] ?? t["created_at"] ?? new Date().toISOString()),
      };
    });

    return {
      kpis: {
        totalInstitutions: institutions.length,
        activeInstitutions: institutions.filter((i) => i.is_active).length,
        totalUsers: profiles.length,
        totalStudents,
        totalAdmins,
        totalHeads,
        totalWalletLiquidity,
        totalFeesCollected,
        totalFeesOutstanding,
        totalDonations,
        totalTransactions: txns.length,
      },
      institutions: Array.from(summaryMap.values()),
      recentTransactions,
    };
  });

export const getMasterAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MasterAccountRow[]> => {
    await requireMasterRole(context.userId);

    const [emailMap, profRes, instRes, walletRes] = await Promise.all([
      fetchAllAuthEmails(),
      adminDb
        .from("profiles")
        .select("id, full_name, username, role, institution_id, student_id, admission_status, created_at")
        .order("created_at", { ascending: false })
        .limit(1000),
      adminDb.from("institutions").select("id, name"),
      adminDb.from("wallets").select("user_id, available_balance"),
    ]);

    const instMap = new Map(
      ((instRes.data ?? []) as Array<{ id: string; name: string }>).map((i) => [i.id, i.name]),
    );
    const walletMap = new Map(
      ((walletRes.data ?? []) as Array<{ user_id: string; available_balance: number | null }>).map(
        (w) => [w.user_id, Number(w.available_balance ?? 0)],
      ),
    );

    return ((profRes.data ?? []) as Array<Record<string, unknown>>).map((p) => {
      const id = String(p["id"] ?? "");
      const instId = (p["institution_id"] as string | null) ?? null;
      return {
        id,
        email: emailMap.get(id) ?? "—",
        fullName: String(p["full_name"] ?? p["username"] ?? "Unnamed"),
        username: String(p["username"] ?? ""),
        role: String(p["role"] ?? "student"),
        institutionId: instId,
        institutionName: instId ? (instMap.get(instId) ?? instId) : "Platform-wide",
        studentId: (p["student_id"] as string | null) ?? null,
        admissionStatus: (p["admission_status"] as string | null) ?? null,
        availableBalance: walletMap.get(id) ?? 0,
        createdAt: (p["created_at"] as string | null) ?? null,
      };
    });
  });

export const getMasterFees = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MasterFeeRow[]> => {
    await requireMasterRole(context.userId);

    const [feeRes, profRes, instRes] = await Promise.all([
      adminDb
        .from("fees")
        .select("id, user_id, institution_id, title, amount, status, due_date")
        .order("due_date", { ascending: false })
        .limit(300),
      adminDb.from("profiles").select("id, full_name, institution_id"),
      adminDb.from("institutions").select("id, name"),
    ]);

    const profMap = new Map(
      ((profRes.data ?? []) as Array<{ id: string; full_name: string | null; institution_id: string | null }>).map(
        (p) => [p.id, p],
      ),
    );
    const instMap = new Map(
      ((instRes.data ?? []) as Array<{ id: string; name: string }>).map((i) => [i.id, i.name]),
    );

    return ((feeRes.data ?? []) as Array<Record<string, unknown>>).map((f) => {
      const uid = String(f["user_id"] ?? "");
      const prof = profMap.get(uid);
      const instId = (f["institution_id"] as string | null) ?? prof?.institution_id ?? null;
      return {
        id: String(f["id"] ?? ""),
        userId: uid,
        userName: prof?.full_name || "Unknown Student",
        institutionId: instId,
        institutionName: instId ? (instMap.get(instId) ?? instId) : "Unassigned",
        title: String(f["title"] ?? "Fee"),
        amount: Number(f["amount"] ?? 0),
        status: String(f["status"] ?? "unpaid"),
        dueDate: (f["due_date"] as string | null) ?? null,
      };
    });
  });

export const masterUpdateAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      userId: string;
      fullName: string;
      role: string;
      institutionId: string | null;
      admissionStatus: string | null;
      newPassword?: string;
    }) => d,
  )
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const allowedRoles = new Set(["student", "admin", "head", "provisioner"]);
    if (!allowedRoles.has(data.role)) {
      throw new Error("Invalid role selected.");
    }
    if (data.userId === context.userId && data.role !== "provisioner") {
      throw new Error("You cannot demote your own Master account.");
    }

    const { error: profErr } = await adminDb
      .from("profiles")
      .update({
        full_name: data.fullName.trim(),
        role: data.role,
        institution_id: data.institutionId || null,
        admission_status: data.admissionStatus || "approved",
      })
      .eq("id", data.userId);
    if (profErr) throw new Error("Failed to update user profile.");

    if (data.newPassword && data.newPassword.trim().length >= 6) {
      const { error: pwErr } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
        password: data.newPassword.trim(),
      });
      if (pwErr) throw new Error("Profile updated, but password reset failed.");
    }

    await logMasterAudit(
      context.userId,
      "UPDATE_ACCOUNT",
      "profile",
      data.userId,
      `Updated account ${data.fullName.trim()} (${data.role})`,
      { role: data.role, institutionId: data.institutionId, passwordChanged: Boolean(data.newPassword?.trim()) },
    );

    return { success: true };
  });

export const masterAdjustWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string; delta: number; reason: string }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const delta = Number(data.delta);
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 10_000_000) {
      throw new Error("Enter a valid non-zero adjustment amount.");
    }
    const reason = (data.reason || "Master Treasury Adjustment").trim().slice(0, 140);

    const { data: existingWallet } = await adminDb
      .from("wallets")
      .select("available_balance")
      .eq("user_id", data.userId)
      .maybeSingle();

    const currentBal = Number(existingWallet?.available_balance ?? 0);
    const nextBal = Math.max(0, currentBal + delta);

    const { error: wErr } = await adminDb.from("wallets").upsert(
      {
        user_id: data.userId,
        available_balance: nextBal,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (wErr) throw new Error("Failed to adjust wallet balance.");

    // Also sync profiles.wallet_balance if column exists
    await adminDb
      .from("profiles")
      .update({ wallet_balance: nextBal })
      .eq("id", data.userId);

    const { data: prof } = await adminDb
      .from("profiles")
      .select("institution_id")
      .eq("id", data.userId)
      .maybeSingle();

    await adminDb.from("transactions").insert({
      user_id: data.userId,
      institution_id: prof?.institution_id ?? null,
      title: delta > 0 ? `Treasury Credit — ${reason}` : `Treasury Debit — ${reason}`,
      amount: Math.abs(delta),
      type: delta > 0 ? "topup" : "fee",
      status: "completed",
      payment_method: "Master Treasury",
      occurred_at: new Date().toISOString(),
    });

    await adminDb.from("notifications").insert({
      user_id: data.userId,
      type: delta > 0 ? "payment_success" : "announcement",
      title: delta > 0 ? "Wallet Credited by Treasury" : "Wallet Adjusted by Treasury",
      body: `৳${Math.abs(delta).toLocaleString()} ${delta > 0 ? "added to" : "deducted from"} your wallet (${reason}). New balance: ৳${nextBal.toLocaleString()}.`,
      is_read: false,
    });

    await logMasterAudit(
      context.userId,
      "ADJUST_WALLET",
      "wallet",
      data.userId,
      `Adjusted wallet by ${delta > 0 ? "+" : ""}৳${delta} (${reason})`,
      { previousBalance: currentBal, nextBalance: nextBal, delta, reason },
    );

    return { success: true, newBalance: nextBal };
  });

export const masterDeleteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { userId: string }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    if (data.userId === context.userId) {
      throw new Error("You cannot delete your own Master account.");
    }

    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error("Failed to delete user account.");

    await logMasterAudit(
      context.userId,
      "DELETE_ACCOUNT",
      "user",
      data.userId,
      `Deleted user account ${data.userId}`,
    );

    return { success: true };
  });

export const masterUpsertInstitution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      id: string;
      name: string;
      type: string;
      location: string;
      websiteUrl?: string | null;
      isActive: boolean;
      isVerified: boolean;
    }) => d,
  )
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const id = data.id
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!id || !data.name.trim()) {
      throw new Error("Institution ID and name are required.");
    }

    const { error } = await adminDb.from("institutions").upsert(
      {
        id,
        name: data.name.trim(),
        type: data.type.trim() || "University",
        location: data.location.trim() || "Bangladesh",
        website_url: data.websiteUrl?.trim() || null,
        is_active: data.isActive,
        is_verified: data.isVerified,
      },
      { onConflict: "id" },
    );
    if (error) throw new Error("Failed to save institution.");

    await logMasterAudit(
      context.userId,
      "UPSERT_INSTITUTION",
      "institution",
      id,
      `Saved institution ${data.name.trim()} (active=${data.isActive})`,
    );

    return { success: true, id };
  });

export const masterDeleteInstitution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { institutionId: string }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const { error } = await adminDb.from("institutions").delete().eq("id", data.institutionId);
    if (error) {
      throw new Error(
        "Could not delete institution directly (it may have linked records). Try suspending it instead.",
      );
    }
    await logMasterAudit(
      context.userId,
      "DELETE_INSTITUTION",
      "institution",
      data.institutionId,
      `Deleted institution ${data.institutionId}`,
    );
    return { success: true };
  });

export const masterUpdateFee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { feeId: string; status?: string; amount?: number }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const updates: Record<string, unknown> = {};
    if (data.status) updates["status"] = data.status;
    if (typeof data.amount === "number" && Number.isFinite(data.amount) && data.amount >= 0) {
      updates["amount"] = data.amount;
    }
    const { error } = await adminDb.from("fees").update(updates).eq("id", data.feeId);
    if (error) throw new Error("Failed to update fee.");
    await logMasterAudit(
      context.userId,
      "UPDATE_FEE",
      "fee",
      data.feeId,
      `Updated fee ${data.feeId}`,
      updates,
    );
    return { success: true };
  });

export const masterDeleteFee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { feeId: string }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const { error } = await adminDb.from("fees").delete().eq("id", data.feeId);
    if (error) throw new Error("Failed to delete fee.");
    await logMasterAudit(context.userId, "DELETE_FEE", "fee", data.feeId, `Deleted fee ${data.feeId}`);
    return { success: true };
  });

export const masterDeleteTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { transactionId: string }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const { error } = await adminDb.from("transactions").delete().eq("id", data.transactionId);
    if (error) throw new Error("Failed to delete transaction.");
    await logMasterAudit(
      context.userId,
      "DELETE_TRANSACTION",
      "transaction",
      data.transactionId,
      `Deleted transaction ${data.transactionId}`,
    );
    return { success: true };
  });

export const masterBroadcastNotice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { title: string; body: string; institutionId?: string | null }) => d)
  .handler(async ({ context, data }) => {
    await requireMasterRole(context.userId);
    const title = data.title.trim();
    const body = data.body.trim();
    if (!title || !body) throw new Error("Title and message are required.");

    let query = adminDb.from("profiles").select("id").neq("role", "provisioner");
    if (data.institutionId) {
      query = query.eq("institution_id", data.institutionId);
    }
    const { data: targets, error: targetErr } = await query.limit(1000);
    if (targetErr) throw new Error("Failed to resolve broadcast recipients.");

    const rows = ((targets ?? []) as Array<{ id: string }>).map((t) => ({
      user_id: t.id,
      type: "announcement",
      title,
      body,
      is_read: false,
    }));

    for (let i = 0; i < rows.length; i += 200) {
      await adminDb.from("notifications").insert(rows.slice(i, i + 200));
    }

    await logMasterAudit(
      context.userId,
      "BROADCAST_NOTICE",
      "broadcast",
      data.institutionId || "ALL",
      `Broadcasted "${title}" to ${rows.length} user(s)`,
    );

    return { success: true, recipientCount: rows.length };
  });
