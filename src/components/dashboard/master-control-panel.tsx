/**
 * Neo Cash AI — Master Platform Command Center (role = 'provisioner')
 * Light Liquid Water-Glass executive console with the real Neo Cash logo,
 * searchable university selectors everywhere, live wallet liquidity telemetry,
 * and full CRUD control across all 207+ institutions, accounts, wallets, fees, and broadcasts.
 */

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  Building2,
  CheckCircle2,
  ChevronDown,
  Coins,
  CreditCard,
  Edit3,
  HeartHandshake,
  LayoutDashboard,
  Loader2,
  LogOut,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import neoLogo from "@/assets/neo-purple-logo.png";
import { formatTaka } from "@/components/design-system/tokens";
import {
  getMasterAccounts,
  getMasterFees,
  getMasterOverview,
  masterAdjustWallet,
  masterBroadcastNotice,
  masterDeleteAccount,
  masterDeleteFee,
  masterDeleteInstitution,
  masterDeleteTransaction,
  masterUpdateAccount,
  masterUpdateFee,
  masterUpsertInstitution,
  type MasterAccountRow,
  type MasterFeeRow,
  type MasterInstitutionSummary,
  type MasterOverviewPayload,
} from "@/lib/master-control.functions";

type MasterTab = "overview" | "institutions" | "accounts" | "ledger" | "fees" | "broadcast";

/* ─── Real Neo Cash Logo (dynamically theme-tinted) ──────────────────────── */
function MasterNeoLogo({ size = 28 }: { size?: number }) {
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <img
        src={neoLogo}
        alt="Neo Cash"
        style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "var(--theme-color-900, #D35400)",
          mixBlendMode: "color",
          maskImage: `url(${neoLogo})`,
          WebkitMaskImage: `url(${neoLogo})`,
          maskSize: "contain",
          WebkitMaskSize: "contain",
          maskRepeat: "no-repeat",
          WebkitMaskRepeat: "no-repeat",
          maskPosition: "center",
          WebkitMaskPosition: "center",
        }}
      />
    </div>
  );
}

/* ─── Reusable Searchable University / Institution Selector ──────────────── */
function SearchableInstitutionSelect({
  institutions,
  value,
  onChange,
  emptyLabel = "All Institutions",
  placeholder = "Search university or district...",
  width = "100%",
}: {
  institutions: MasterInstitutionSummary[];
  value: string;
  onChange: (nextId: string) => void;
  emptyLabel?: string;
  placeholder?: string;
  width?: string | number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const selected = institutions.find((i) => i.id === value) ?? null;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return institutions.slice(0, 60);
    return institutions
      .filter((i) => `${i.name} ${i.id} ${i.location} ${i.type}`.toLowerCase().includes(q))
      .slice(0, 60);
  }, [institutions, query]);

  return (
    <div ref={ref} style={{ position: "relative", width, minWidth: 210 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: "100%",
          height: 38,
          padding: "0 12px",
          borderRadius: 11,
          border: open
            ? "1px solid var(--theme-color-900, #D35400)"
            : "1px solid rgba(196, 154, 108, 0.34)",
          background: "#FFFFFF",
          color: "#241A14",
          fontSize: "0.83rem",
          fontWeight: 600,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: selected ? "#241A14" : "#66564A",
          }}
        >
          {selected ? selected.name : emptyLabel}
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
          {selected && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear institution filter"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
                setQuery("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation();
                  onChange("");
                  setQuery("");
                }
              }}
              style={{
                width: 18,
                height: 18,
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                background: "rgba(196, 154, 108, 0.18)",
                color: "#66564A",
              }}
            >
              <X size={11} />
            </span>
          )}
          <ChevronDown
            size={14}
            style={{
              color: "#8C7A6A",
              transform: open ? "rotate(180deg)" : "none",
              transition: "transform 150ms ease",
            }}
          />
        </span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            minWidth: "min(320px, 90vw)",
            width: "100%",
            zIndex: 1200,
            background: "#FFFFFF",
            border: "1px solid rgba(196, 154, 108, 0.38)",
            borderRadius: 14,
            boxShadow: "0 20px 48px -12px rgba(24, 18, 14, 0.24), 0 4px 12px rgba(24, 18, 14, 0.08)",
            overflow: "hidden",
          }}
        >
          <div style={{ padding: 8, borderBottom: "1px solid rgba(196, 154, 108, 0.18)", position: "relative" }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: 18,
                top: "50%",
                transform: "translateY(-50%)",
                color: "#8C7A6A",
              }}
            />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              style={{
                width: "100%",
                height: 34,
                padding: "0 10px 0 30px",
                borderRadius: 8,
                border: "1px solid rgba(196, 154, 108, 0.3)",
                background: "#FDF9F3",
                color: "#241A14",
                fontSize: "0.8rem",
                outline: "none",
                boxSizing: "border-box",
              }}
            />
          </div>

          <div className="neo-master-scroll" style={{ maxHeight: 250, overflowY: "auto" }}>
            <button
              type="button"
              onClick={() => {
                onChange("");
                setQuery("");
                setOpen(false);
              }}
              style={{
                width: "100%",
                padding: "9px 12px",
                border: 0,
                borderBottom: "1px solid rgba(196, 154, 108, 0.12)",
                background: !value ? "var(--theme-transparent, rgba(211,84,0,0.08))" : "#FFFFFF",
                color: !value ? "var(--theme-color-900, #D35400)" : "#241A14",
                fontWeight: 700,
                fontSize: "0.8rem",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              {emptyLabel}
            </button>

            {matches.length === 0 ? (
              <div style={{ padding: 16, textAlign: "center", fontSize: "0.8rem", color: "#8C7A6A" }}>
                No matching university found
              </div>
            ) : (
              matches.map((inst) => {
                const isPicked = inst.id === value;
                return (
                  <button
                    key={inst.id}
                    type="button"
                    onClick={() => {
                      onChange(inst.id);
                      setQuery("");
                      setOpen(false);
                    }}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      border: 0,
                      borderBottom: "1px solid rgba(196, 154, 108, 0.1)",
                      background: isPicked
                        ? "var(--theme-transparent, rgba(211,84,0,0.09))"
                        : "#FFFFFF",
                      color: "#241A14",
                      textAlign: "left",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: isPicked ? 800 : 600,
                          fontSize: "0.81rem",
                          color: isPicked ? "var(--theme-color-900, #D35400)" : "#241A14",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {inst.name}
                      </div>
                      <div style={{ fontSize: "0.7rem", color: "#8C7A6A" }}>{inst.location}</div>
                    </div>
                    <span
                      style={{
                        fontSize: "0.66rem",
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 999,
                        background: "rgba(196, 154, 108, 0.14)",
                        color: "#66564A",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                      }}
                    >
                      {inst.type}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Main Master Control Console ────────────────────────────────────────── */
export function MasterControlPanel({ onSignOut }: { onSignOut: () => void }) {
  const [activeTab, setActiveTab] = useState<MasterTab>("overview");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [overview, setOverview] = useState<MasterOverviewPayload | null>(null);
  const [accounts, setAccounts] = useState<MasterAccountRow[]>([]);
  const [fees, setFees] = useState<MasterFeeRow[]>([]);

  // Filters
  const [instSearch, setInstSearch] = useState("");
  const [instTypeFilter, setInstTypeFilter] = useState("ALL");
  const [accSearch, setAccSearch] = useState("");
  const [accRoleFilter, setAccRoleFilter] = useState("ALL");
  const [accInstFilter, setAccInstFilter] = useState("");
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerInstFilter, setLedgerInstFilter] = useState("");
  const [feeSearch, setFeeSearch] = useState("");
  const [feeStatusFilter, setFeeStatusFilter] = useState("ALL");
  const [feeInstFilter, setFeeInstFilter] = useState("");

  // Modals
  const [editingAccount, setEditingAccount] = useState<{
    id: string;
    email: string;
    fullName: string;
    role: string;
    institutionId: string;
    admissionStatus: string;
    newPassword: string;
  } | null>(null);

  const [walletModal, setWalletModal] = useState<{
    userId: string;
    fullName: string;
    currentBalance: number;
    mode: "credit" | "debit";
    amount: string;
    reason: string;
  } | null>(null);

  const [instModal, setInstModal] = useState<{
    isNew: boolean;
    id: string;
    name: string;
    type: string;
    location: string;
    websiteUrl: string;
    isActive: boolean;
    isVerified: boolean;
  } | null>(null);

  // Broadcast
  const [bcTitle, setBcTitle] = useState("");
  const [bcBody, setBcBody] = useState("");
  const [bcInstId, setBcInstId] = useState("");

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, accs, feeList] = await Promise.all([
        getMasterOverview(),
        getMasterAccounts(),
        getMasterFees(),
      ]);
      setOverview(ov);
      setAccounts(accs);
      setFees(feeList);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load Master Command Center.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleWaterPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest("button") as HTMLButtonElement | null;
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    btn.style.setProperty("--wx", `${Math.round(((e.clientX - rect.left) / rect.width) * 100)}%`);
    btn.style.setProperty("--wy", `${Math.round(((e.clientY - rect.top) / rect.height) * 100)}%`);
  };

  const institutions = useMemo(() => overview?.institutions ?? [], [overview]);
  const recentTransactions = useMemo(() => overview?.recentTransactions ?? [], [overview]);

  const filteredInstitutions = useMemo(() => {
    const q = instSearch.trim().toLowerCase();
    return institutions.filter((i) => {
      if (instTypeFilter !== "ALL" && i.type !== instTypeFilter) return false;
      if (!q) return true;
      return `${i.name} ${i.id} ${i.location} ${i.type}`.toLowerCase().includes(q);
    });
  }, [institutions, instSearch, instTypeFilter]);

  const filteredAccounts = useMemo(() => {
    const q = accSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      if (accRoleFilter !== "ALL" && a.role !== accRoleFilter) return false;
      if (accInstFilter && (a.institutionId ?? "") !== accInstFilter) return false;
      if (!q) return true;
      return `${a.fullName} ${a.email} ${a.studentId ?? ""} ${a.institutionName} ${a.role}`
        .toLowerCase()
        .includes(q);
    });
  }, [accounts, accSearch, accRoleFilter, accInstFilter]);

  const filteredTransactions = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return recentTransactions.filter((t) => {
      if (ledgerInstFilter && (t.institutionId ?? "") !== ledgerInstFilter) return false;
      if (!q) return true;
      return `${t.title} ${t.userName} ${t.institutionName} ${t.paymentMethod} ${t.type} ${t.amount}`
        .toLowerCase()
        .includes(q);
    });
  }, [recentTransactions, ledgerSearch, ledgerInstFilter]);

  const filteredFees = useMemo(() => {
    const q = feeSearch.trim().toLowerCase();
    return fees.filter((f) => {
      if (feeStatusFilter !== "ALL" && f.status.toLowerCase() !== feeStatusFilter) return false;
      if (feeInstFilter && (f.institutionId ?? "") !== feeInstFilter) return false;
      if (!q) return true;
      return `${f.title} ${f.userName} ${f.institutionName} ${f.status}`.toLowerCase().includes(q);
    });
  }, [fees, feeSearch, feeStatusFilter, feeInstFilter]);

  const topInstitutions = useMemo(
    () =>
      [...institutions]
        .sort(
          (a, b) =>
            b.feesCollected + b.walletLiquidity + b.studentCount * 100 -
            (a.feesCollected + a.walletLiquidity + a.studentCount * 100),
        )
        .slice(0, 8),
    [institutions],
  );

  // Actions
  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setBusy(true);
    try {
      await masterUpdateAccount({
        data: {
          userId: editingAccount.id,
          fullName: editingAccount.fullName,
          role: editingAccount.role,
          institutionId: editingAccount.institutionId || null,
          admissionStatus: editingAccount.admissionStatus || "approved",
          ...(editingAccount.newPassword.trim()
            ? { newPassword: editingAccount.newPassword.trim() }
            : {}),
        },
      });
      toast.success("Account updated.");
      setEditingAccount(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update account.");
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustWallet = async (e: FormEvent) => {
    e.preventDefault();
    if (!walletModal) return;
    const raw = Number(walletModal.amount);
    if (!Number.isFinite(raw) || raw <= 0) {
      toast.error("Enter a positive amount.");
      return;
    }
    setBusy(true);
    try {
      const delta = walletModal.mode === "credit" ? raw : -raw;
      const res = await masterAdjustWallet({
        data: { userId: walletModal.userId, delta, reason: walletModal.reason },
      });
      toast.success(`Wallet updated! New balance: ${formatTaka(res.newBalance, false)}`);
      setWalletModal(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not adjust wallet.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (acc: MasterAccountRow) => {
    if (!window.confirm(`Permanently delete ${acc.fullName} (${acc.email})? This cannot be undone.`)) {
      return;
    }
    setBusy(true);
    try {
      await masterDeleteAccount({ data: { userId: acc.id } });
      toast.success("Account permanently deleted.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete account.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInstitution = async (e: FormEvent) => {
    e.preventDefault();
    if (!instModal) return;
    setBusy(true);
    try {
      await masterUpsertInstitution({
        data: {
          id: instModal.id,
          name: instModal.name,
          type: instModal.type,
          location: instModal.location,
          websiteUrl: instModal.websiteUrl || null,
          isActive: instModal.isActive,
          isVerified: instModal.isVerified,
        },
      });
      toast.success(instModal.isNew ? "Institution created." : "Institution updated.");
      setInstModal(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save institution.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleInstActive = async (inst: MasterInstitutionSummary) => {
    setBusy(true);
    try {
      await masterUpsertInstitution({
        data: {
          id: inst.id,
          name: inst.name,
          type: inst.type,
          location: inst.location,
          websiteUrl: inst.website_url,
          isActive: !inst.is_active,
          isVerified: inst.is_verified,
        },
      });
      toast.success(`${inst.name} is now ${!inst.is_active ? "Active" : "Suspended"}.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to toggle institution.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteInstitution = async (inst: MasterInstitutionSummary) => {
    if (!window.confirm(`Delete institution "${inst.name}"?`)) return;
    setBusy(true);
    try {
      await masterDeleteInstitution({ data: { institutionId: inst.id } });
      toast.success("Institution deleted.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete institution.");
    } finally {
      setBusy(false);
    }
  };

  const handleFeeStatusChange = async (fee: MasterFeeRow, status: string) => {
    setBusy(true);
    try {
      await masterUpdateFee({ data: { feeId: fee.id, status } });
      toast.success(`Fee marked as ${status}.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update fee.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFee = async (fee: MasterFeeRow) => {
    if (!window.confirm(`Delete fee "${fee.title}" for ${fee.userName}?`)) return;
    setBusy(true);
    try {
      await masterDeleteFee({ data: { feeId: fee.id } });
      toast.success("Fee deleted.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete fee.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTxn = async (txnId: string) => {
    if (!window.confirm("Delete this transaction record from the master ledger?")) return;
    setBusy(true);
    try {
      await masterDeleteTransaction({ data: { transactionId: txnId } });
      toast.success("Transaction deleted.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete transaction.");
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await masterBroadcastNotice({
        data: { title: bcTitle, body: bcBody, institutionId: bcInstId || null },
      });
      toast.success(`Broadcast delivered to ${res.recipientCount} account(s).`);
      setBcTitle("");
      setBcBody("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send broadcast.");
    } finally {
      setBusy(false);
    }
  };

  const glassCard: React.CSSProperties = {
    background: "rgba(255, 255, 255, 0.88)",
    backdropFilter: "blur(18px) saturate(165%)",
    WebkitBackdropFilter: "blur(18px) saturate(165%)",
    border: "1px solid rgba(196, 154, 108, 0.26)",
    borderRadius: 18,
    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.9), 0 8px 24px -14px rgba(36, 26, 20, 0.1)",
  };

  const inputStyle: React.CSSProperties = {
    height: 38,
    padding: "0 12px",
    borderRadius: 11,
    border: "1px solid rgba(196, 154, 108, 0.34)",
    background: "#FFFFFF",
    color: "#241A14",
    fontSize: "0.84rem",
    outline: "none",
    width: "100%",
    boxSizing: "border-box",
  };

  const calmBtn: React.CSSProperties = {
    padding: "6px 11px",
    borderRadius: 9,
    border: "1px solid rgba(196, 154, 108, 0.34)",
    background: "#FFFFFF",
    color: "#241A14",
    fontSize: "0.75rem",
    fontWeight: 700,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
  };

  const dangerIconBtn: React.CSSProperties = {
    padding: "6px 8px",
    borderRadius: 9,
    border: "1px solid rgba(220, 38, 38, 0.24)",
    background: "rgba(220, 38, 38, 0.06)",
    color: "#B91C1C",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  };

  const navItems: Array<{ id: MasterTab; label: string; icon: React.ReactNode; count?: number }> = [
    { id: "overview", label: "Command Overview", icon: <LayoutDashboard size={17} /> },
    { id: "institutions", label: "Institutions", icon: <Building2 size={17} />, count: institutions.length },
    { id: "accounts", label: "All Accounts", icon: <Users size={17} />, count: accounts.length },
    { id: "ledger", label: "Master Ledger", icon: <Activity size={17} />, count: recentTransactions.length },
    { id: "fees", label: "Fee Control", icon: <CreditCard size={17} />, count: fees.length },
    { id: "broadcast", label: "Global Broadcast", icon: <Megaphone size={17} /> },
  ];

  const kpis = overview?.kpis;

  return (
    <div
      className="neo-master-console"
      onPointerMove={handleWaterPointerMove}
      style={{
        display: "flex",
        minHeight: "100dvh",
        background:
          "radial-gradient(circle at 8% 6%, color-mix(in srgb, var(--theme-color-900, #D35400) 9%, #FFF8EE) 0%, #FFF7E8 45%, #F7F1E5 100%)",
        color: "#241A14",
      }}
    >
      <style>{`
        .neo-master-console button:not(:disabled) {
          position: relative;
          overflow: hidden;
          transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease, background 180ms ease, border-color 180ms ease;
        }
        .neo-master-console button:not(:disabled)::after {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: inherit;
          pointer-events: none;
          opacity: 0;
          background: radial-gradient(
            circle 85px at var(--wx, 50%) var(--wy, 50%),
            rgba(255, 255, 255, 0.5) 0%,
            color-mix(in srgb, var(--theme-color-500, #FF8C42) 16%, transparent) 46%,
            transparent 74%
          );
          transition: opacity 200ms ease;
        }
        .neo-master-console button:not(:disabled):hover {
          transform: translateY(-1px);
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 0 6px 16px -8px color-mix(in srgb, var(--theme-color-900, #D35400) 32%, rgba(36,26,20,0.12));
        }
        .neo-master-console button:not(:disabled):hover::after { opacity: 1; }
        .neo-master-console button:not(:disabled):active { transform: translateY(0) scale(0.978); }
        .neo-master-kpi-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }
        @media (max-width: 1020px) {
          .neo-master-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
        @media (max-width: 640px) {
          .neo-master-kpi-grid { grid-template-columns: 1fr; }
        }
        .neo-master-row { transition: background 120ms ease; }
        .neo-master-row:hover { background: rgba(211, 84, 0, 0.025); }
        .neo-master-scroll { scrollbar-width: thin; scrollbar-color: rgba(154,139,126,0.35) transparent; }
        .neo-master-scroll::-webkit-scrollbar { width: 5px; }
        .neo-master-scroll::-webkit-scrollbar-thumb { background: rgba(154,139,126,0.35); border-radius: 999px; }
      `}</style>

      {/* LIQUID WATER-GLASS SIDEBAR */}
      <aside
        style={{
          width: 256,
          flexShrink: 0,
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--theme-color-900, #D35400) 6%, rgba(255,255,255,0.94)) 0%, rgba(255,255,255,0.88) 100%)",
          backdropFilter: "blur(20px) saturate(170%)",
          WebkitBackdropFilter: "blur(20px) saturate(170%)",
          borderRight: "1px solid rgba(196, 154, 108, 0.22)",
          display: "flex",
          flexDirection: "column",
          padding: "18px 14px",
          gap: 16,
          position: "sticky",
          top: 0,
          height: "100dvh",
          boxSizing: "border-box",
        }}
      >
        {/* Real Neo Cash Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 11, padding: "4px 4px 12px", borderBottom: "1px solid rgba(196, 154, 108, 0.18)" }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 13,
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
              background:
                "linear-gradient(145deg, color-mix(in srgb, var(--theme-color-900, #D35400) 12%, #FFFFFF), #FFFFFF)",
              border: "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 22%, transparent)",
              boxShadow:
                "inset 0 1px 0 rgba(255,255,255,0.9), 0 6px 14px -6px color-mix(in srgb, var(--theme-color-900, #D35400) 32%, transparent)",
            }}
          >
            <MasterNeoLogo size={28} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.02rem", letterSpacing: "-0.02em", color: "#241A14" }}>
              Neo Cash
            </div>
            <span
              style={{
                display: "inline-block",
                fontSize: "0.62rem",
                fontWeight: 800,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--theme-color-900, #D35400)",
                background: "color-mix(in srgb, var(--theme-color-900, #D35400) 11%, transparent)",
                border: "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 22%, transparent)",
                padding: "2px 8px",
                borderRadius: 999,
                marginTop: 2,
              }}
            >
              Master Treasury
            </span>
          </div>
        </div>

        {/* Navigation */}
        <nav style={{ display: "flex", flexDirection: "column", gap: 5, flex: 1 }}>
          <div
            style={{
              fontSize: "0.64rem",
              fontWeight: 800,
              letterSpacing: "0.09em",
              textTransform: "uppercase",
              color: "#9A8B7E",
              padding: "2px 10px 6px",
            }}
          >
            Command Modules
          </div>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 12,
                  border: active
                    ? "1px solid color-mix(in srgb, var(--theme-color-900, #D35400) 26%, transparent)"
                    : "1px solid transparent",
                  background: active
                    ? "linear-gradient(135deg, color-mix(in srgb, var(--theme-color-900, #D35400) 13%, rgba(255,255,255,0.85)), rgba(255,255,255,0.65))"
                    : "transparent",
                  color: active ? "var(--theme-color-900, #D35400)" : "#52525B",
                  fontWeight: active ? 700 : 600,
                  fontSize: "0.85rem",
                  cursor: "pointer",
                  boxShadow: active
                    ? "inset 0 1px 0 rgba(255,255,255,0.85), 0 6px 14px -8px color-mix(in srgb, var(--theme-color-900, #D35400) 35%, transparent)"
                    : "none",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  {item.icon}
                  {item.label}
                </span>
                {typeof item.count === "number" && (
                  <span
                    style={{
                      fontSize: "0.69rem",
                      fontWeight: 800,
                      fontVariantNumeric: "tabular-nums",
                      padding: "2px 7px",
                      borderRadius: 999,
                      background: active
                        ? "var(--theme-color-900, #D35400)"
                        : "rgba(36, 26, 20, 0.07)",
                      color: active ? "#fff" : "#66564A",
                    }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Master Footer */}
        <div
          style={{
            borderTop: "1px solid rgba(196, 154, 108, 0.2)",
            paddingTop: 12,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ padding: "8px 10px", borderRadius: 11, background: "rgba(196, 154, 108, 0.08)" }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 800, color: "#241A14" }}>
              master@neocash.app
            </div>
            <div style={{ fontSize: "0.7rem", color: "#66564A", marginTop: 1 }}>
              Full Ecosystem Control
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 7,
              height: 38,
              borderRadius: 11,
              border: "1px solid rgba(220, 38, 38, 0.24)",
              background: "rgba(220, 38, 38, 0.06)",
              color: "#B91C1C",
              fontWeight: 700,
              fontSize: "0.82rem",
              cursor: "pointer",
            }}
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main style={{ flex: 1, minWidth: 0, padding: "22px 26px", display: "flex", flexDirection: "column", gap: 18 }}>
        {/* Top Action Bar */}
        <header
          style={{
            ...glassCard,
            padding: "16px 20px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 800, letterSpacing: "-0.02em", color: "#241A14" }}>
              {navItems.find((n) => n.id === activeTab)?.label}
            </h1>
            <p style={{ margin: "3px 0 0", fontSize: "0.82rem", color: "#66564A" }}>
              Real-time central control across all Bangladesh universities, wallets, fees, and staff accounts.
            </p>
          </div>
          <div style={{ display: "flex", gap: 9, alignItems: "center" }}>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading || busy}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                height: 38,
                padding: "0 14px",
                borderRadius: 11,
                border: "1px solid rgba(196, 154, 108, 0.34)",
                background: "#FFFFFF",
                color: "#241A14",
                fontWeight: 700,
                fontSize: "0.82rem",
                cursor: "pointer",
              }}
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Sync Live Data
            </button>
            <button
              type="button"
              onClick={() =>
                setInstModal({
                  isNew: true,
                  id: "",
                  name: "",
                  type: "Public University",
                  location: "Dhaka",
                  websiteUrl: "",
                  isActive: true,
                  isVerified: true,
                })
              }
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                height: 38,
                padding: "0 16px",
                borderRadius: 11,
                border: 0,
                background: "var(--theme-color-900, #D35400)",
                color: "#fff",
                fontWeight: 700,
                fontSize: "0.82rem",
                cursor: "pointer",
                boxShadow: "0 6px 14px -6px color-mix(in srgb, var(--theme-color-900, #D35400) 55%, transparent)",
              }}
            >
              <Plus size={15} /> Add Institution
            </button>
          </div>
        </header>

        {loading && !overview ? (
          <div style={{ ...glassCard, padding: 56, display: "flex", justifyContent: "center", alignItems: "center", gap: 10 }}>
            <Loader2 size={20} className="animate-spin" /> Loading ecosystem command telemetry...
          </div>
        ) : (
          <>
            {/* 1. OVERVIEW TAB (Balanced 3x2 KPI Grid) */}
            {activeTab === "overview" && kpis && (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <div className="neo-master-kpi-grid">
                  {[
                    {
                      label: "Ecosystem Wallet Liquidity",
                      value: formatTaka(kpis.totalWalletLiquidity, false),
                      sub: "Combined student balances",
                      color: "#047857",
                      bg: "rgba(16, 185, 129, 0.12)",
                      icon: <Wallet size={17} />,
                    },
                    {
                      label: "Total Fees Collected",
                      value: formatTaka(kpis.totalFeesCollected, false),
                      sub: "Settled across all institutions",
                      color: "#1D4ED8",
                      bg: "rgba(37, 99, 235, 0.1)",
                      icon: <CheckCircle2 size={17} />,
                    },
                    {
                      label: "Total Outstanding Dues",
                      value: formatTaka(kpis.totalFeesOutstanding, false),
                      sub: "Pending & unpaid obligations",
                      color: "#B91C1C",
                      bg: "rgba(220, 38, 38, 0.1)",
                      icon: <Coins size={17} />,
                    },
                    {
                      label: "Active Institutions",
                      value: `${kpis.activeInstitutions} / ${kpis.totalInstitutions}`,
                      sub: "Universities, colleges & polytechnics",
                      color: "var(--theme-color-900, #D35400)",
                      bg: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
                      icon: <Building2 size={17} />,
                    },
                    {
                      label: "Total Platform Accounts",
                      value: `${kpis.totalUsers}`,
                      sub: `${kpis.totalStudents} Students · ${kpis.totalAdmins} Admins · ${kpis.totalHeads} Heads`,
                      color: "#6D28D9",
                      bg: "rgba(124, 58, 237, 0.1)",
                      icon: <Users size={17} />,
                    },
                    {
                      label: "Welfare Donations",
                      value: formatTaka(kpis.totalDonations, false),
                      sub: "Social impact pool across campuses",
                      color: "#B45309",
                      bg: "rgba(217, 119, 6, 0.12)",
                      icon: <HeartHandshake size={17} />,
                    },
                  ].map((m) => (
                    <div
                      key={m.label}
                      style={{
                        ...glassCard,
                        padding: "18px 20px",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "space-between",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span
                          style={{
                            fontSize: "0.71rem",
                            fontWeight: 800,
                            letterSpacing: "0.06em",
                            textTransform: "uppercase",
                            color: "#66564A",
                          }}
                        >
                          {m.label}
                        </span>
                        <span
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            display: "grid",
                            placeItems: "center",
                            background: m.bg,
                            color: m.color,
                          }}
                        >
                          {m.icon}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: "1.65rem",
                          fontWeight: 800,
                          color: m.color,
                          fontVariantNumeric: "tabular-nums",
                          lineHeight: 1.1,
                        }}
                      >
                        {m.value}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "#66564A" }}>{m.sub}</div>
                    </div>
                  ))}
                </div>

                {/* Top Institutions Financial Rollup */}
                <div style={{ ...glassCard, overflow: "hidden" }}>
                  <div
                    style={{
                      padding: "15px 18px",
                      borderBottom: "1px solid rgba(196, 154, 108, 0.2)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <strong style={{ fontSize: "0.95rem", color: "#241A14" }}>
                      Top Active Institutions by Activity
                    </strong>
                    <button
                      type="button"
                      onClick={() => setActiveTab("institutions")}
                      style={calmBtn}
                    >
                      View all {institutions.length} →
                    </button>
                  </div>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", minWidth: 740 }}>
                      <thead>
                        <tr style={{ background: "rgba(196, 154, 108, 0.08)", textAlign: "left", fontSize: "0.71rem", textTransform: "uppercase", color: "#66564A" }}>
                          <th style={{ padding: "11px 16px" }}>Institution</th>
                          <th style={{ padding: "11px 16px" }}>Students</th>
                          <th style={{ padding: "11px 16px", textAlign: "right" }}>Wallet Liquidity</th>
                          <th style={{ padding: "11px 16px", textAlign: "right" }}>Fees Collected</th>
                          <th style={{ padding: "11px 16px", textAlign: "right" }}>Outstanding Due</th>
                          <th style={{ padding: "11px 16px" }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topInstitutions.map((inst) => (
                          <tr key={inst.id} className="neo-master-row" style={{ borderTop: "1px solid rgba(196, 154, 108, 0.16)" }}>
                            <td style={{ padding: "12px 16px" }}>
                              <div style={{ fontWeight: 700, color: "#241A14" }}>{inst.name}</div>
                              <div style={{ fontSize: "0.74rem", color: "#8C7A6A" }}>
                                {inst.type} · {inst.location}
                              </div>
                            </td>
                            <td style={{ padding: "12px 16px", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                              {inst.studentCount}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 700, color: "#047857", fontVariantNumeric: "tabular-nums" }}>
                              {formatTaka(inst.walletLiquidity, false)}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 700, color: "#1D4ED8", fontVariantNumeric: "tabular-nums" }}>
                              {formatTaka(inst.feesCollected, false)}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 700, color: inst.feesOutstanding > 0 ? "#B91C1C" : "#8C7A6A", fontVariantNumeric: "tabular-nums" }}>
                              {formatTaka(inst.feesOutstanding, false)}
                            </td>
                            <td style={{ padding: "12px 16px" }}>
                              <span
                                style={{
                                  padding: "3px 10px",
                                  borderRadius: 999,
                                  fontSize: "0.72rem",
                                  fontWeight: 700,
                                  background: inst.is_active ? "rgba(16, 185, 129, 0.12)" : "rgba(220, 38, 38, 0.1)",
                                  color: inst.is_active ? "#047857" : "#B91C1C",
                                }}
                              >
                                {inst.is_active ? "Active" : "Suspended"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 2. INSTITUTIONS TAB */}
            {activeTab === "institutions" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ ...glassCard, padding: "14px 16px", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {["ALL", "Public University", "Private University", "Engineering College", "Polytechnic", "College"].map(
                      (type) => {
                        const active = instTypeFilter === type;
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => setInstTypeFilter(type)}
                            style={{
                              padding: "6px 13px",
                              borderRadius: 999,
                              border: active
                                ? "1px solid var(--theme-color-900, #D35400)"
                                : "1px solid rgba(196, 154, 108, 0.3)",
                              background: active ? "var(--theme-color-900, #D35400)" : "#FDF9F3",
                              color: active ? "#FFFFFF" : "#3E3229",
                              fontSize: "0.76rem",
                              fontWeight: 700,
                              cursor: "pointer",
                            }}
                          >
                            {type === "ALL" ? `All (${institutions.length})` : type}
                          </button>
                        );
                      },
                    )}
                  </div>
                  <div style={{ position: "relative", minWidth: 250, flex: "1 1 250px", maxWidth: 340 }}>
                    <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#8C7A6A" }} />
                    <input
                      value={instSearch}
                      onChange={(e) => setInstSearch(e.target.value)}
                      placeholder="Search 207+ universities or districts..."
                      style={{ ...inputStyle, paddingLeft: 34 }}
                    />
                  </div>
                </div>

                <div style={{ ...glassCard, overflow: "hidden" }}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", minWidth: 860 }}>
                      <thead>
                        <tr style={{ background: "rgba(196, 154, 108, 0.08)", textAlign: "left", fontSize: "0.71rem", textTransform: "uppercase", color: "#66564A" }}>
                          <th style={{ padding: "12px 16px" }}>Institution</th>
                          <th style={{ padding: "12px 16px" }}>Staff</th>
                          <th style={{ padding: "12px 16px" }}>Students</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Collected</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Due</th>
                          <th style={{ padding: "12px 16px" }}>Status</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Control</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredInstitutions.slice(0, 120).map((inst) => (
                          <tr key={inst.id} className="neo-master-row" style={{ borderTop: "1px solid rgba(196, 154, 108, 0.16)" }}>
                            <td style={{ padding: "12px 16px" }}>
                              <div style={{ fontWeight: 700, color: "#241A14" }}>{inst.name}</div>
                              <div style={{ fontSize: "0.73rem", color: "#8C7A6A" }}>
                                {inst.type} · {inst.location} · <code>{inst.id}</code>
                              </div>
                            </td>
                            <td style={{ padding: "12px 16px", fontSize: "0.76rem", color: "#66564A", fontWeight: 600 }}>
                              {inst.adminCount}A · {inst.headCount}H
                            </td>
                            <td style={{ padding: "12px 16px", fontWeight: 700 }}>{inst.studentCount}</td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 700, color: "#047857" }}>
                              {formatTaka(inst.feesCollected, false)}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 700, color: inst.feesOutstanding > 0 ? "#B91C1C" : "#8C7A6A" }}>
                              {formatTaka(inst.feesOutstanding, false)}
                            </td>
                            <td style={{ padding: "12px 16px" }}>
                              <span
                                style={{
                                  padding: "3px 10px",
                                  borderRadius: 999,
                                  fontSize: "0.72rem",
                                  fontWeight: 700,
                                  background: inst.is_active ? "rgba(16, 185, 129, 0.12)" : "rgba(220, 38, 38, 0.1)",
                                  color: inst.is_active ? "#047857" : "#B91C1C",
                                }}
                              >
                                {inst.is_active ? "Active" : "Suspended"}
                              </span>
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", whiteSpace: "nowrap" }}>
                              <div style={{ display: "inline-flex", gap: 6 }}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInstModal({
                                      isNew: false,
                                      id: inst.id,
                                      name: inst.name,
                                      type: inst.type,
                                      location: inst.location,
                                      websiteUrl: inst.website_url ?? "",
                                      isActive: inst.is_active,
                                      isVerified: inst.is_verified,
                                    })
                                  }
                                  style={calmBtn}
                                >
                                  <Edit3 size={12} /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleInstActive(inst)}
                                  style={{
                                    ...calmBtn,
                                    color: inst.is_active ? "#B45309" : "#047857",
                                    background: inst.is_active ? "rgba(217,119,6,0.07)" : "rgba(16,185,129,0.08)",
                                    borderColor: inst.is_active ? "rgba(217,119,6,0.28)" : "rgba(16,185,129,0.28)",
                                  }}
                                >
                                  {inst.is_active ? "Suspend" : "Activate"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteInstitution(inst)}
                                  style={dangerIconBtn}
                                  title="Delete institution"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 3. ALL ACCOUNTS TAB (with Searchable University Picker) */}
            {activeTab === "accounts" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div
                  style={{
                    ...glassCard,
                    position: "relative",
                    zIndex: 40,
                    padding: "14px 16px",
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <div style={{ position: "relative", flex: "1 1 240px" }}>
                    <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#8C7A6A" }} />
                    <input
                      value={accSearch}
                      onChange={(e) => setAccSearch(e.target.value)}
                      placeholder="Search student, admin, head, email, or ID..."
                      style={{ ...inputStyle, paddingLeft: 34 }}
                    />
                  </div>
                  <select value={accRoleFilter} onChange={(e) => setAccRoleFilter(e.target.value)} style={{ ...inputStyle, width: 150 }}>
                    <option value="ALL">All Roles</option>
                    <option value="head">Heads</option>
                    <option value="admin">Admins</option>
                    <option value="student">Students</option>
                    <option value="provisioner">Master</option>
                  </select>
                  <SearchableInstitutionSelect
                    institutions={institutions}
                    value={accInstFilter}
                    onChange={setAccInstFilter}
                    emptyLabel="All Institutions"
                    placeholder="Search university to filter..."
                    width={280}
                  />
                </div>

                <div style={{ ...glassCard, overflow: "hidden" }}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", minWidth: 880 }}>
                      <thead>
                        <tr style={{ background: "rgba(196, 154, 108, 0.08)", textAlign: "left", fontSize: "0.71rem", textTransform: "uppercase", color: "#66564A" }}>
                          <th style={{ padding: "12px 16px" }}>Account</th>
                          <th style={{ padding: "12px 16px" }}>Role</th>
                          <th style={{ padding: "12px 16px" }}>Institution</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Wallet Balance</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Master Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAccounts.slice(0, 100).map((acc) => (
                          <tr key={acc.id} className="neo-master-row" style={{ borderTop: "1px solid rgba(196, 154, 108, 0.16)" }}>
                            <td style={{ padding: "12px 16px" }}>
                              <div style={{ fontWeight: 700, color: "#241A14" }}>{acc.fullName}</div>
                              <div style={{ fontSize: "0.74rem", color: "#8C7A6A" }}>
                                {acc.email} {acc.studentId ? `· ID: ${acc.studentId}` : ""}
                              </div>
                            </td>
                            <td style={{ padding: "12px 16px" }}>
                              <span
                                style={{
                                  padding: "3px 9px",
                                  borderRadius: 999,
                                  fontSize: "0.72rem",
                                  fontWeight: 800,
                                  textTransform: "uppercase",
                                  background:
                                    acc.role === "provisioner"
                                      ? "rgba(211, 84, 0, 0.14)"
                                      : acc.role === "head"
                                        ? "rgba(124, 58, 237, 0.12)"
                                        : acc.role === "admin"
                                          ? "rgba(37, 99, 235, 0.12)"
                                          : "rgba(16, 185, 129, 0.12)",
                                  color:
                                    acc.role === "provisioner"
                                      ? "#D35400"
                                      : acc.role === "head"
                                        ? "#6D28D9"
                                        : acc.role === "admin"
                                          ? "#1D4ED8"
                                          : "#047857",
                                }}
                              >
                                {acc.role === "provisioner" ? "Master" : acc.role}
                              </span>
                            </td>
                            <td style={{ padding: "12px 16px", fontSize: "0.82rem", color: "#574A40" }}>
                              {acc.institutionName}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 800, color: "#047857", fontVariantNumeric: "tabular-nums" }}>
                              {formatTaka(acc.availableBalance, false)}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", whiteSpace: "nowrap" }}>
                              <div style={{ display: "inline-flex", gap: 6 }}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setWalletModal({
                                      userId: acc.id,
                                      fullName: acc.fullName,
                                      currentBalance: acc.availableBalance,
                                      mode: "credit",
                                      amount: "1000",
                                      reason: "Treasury adjustment",
                                    })
                                  }
                                  style={{
                                    ...calmBtn,
                                    borderColor: "rgba(16,185,129,0.32)",
                                    background: "rgba(16,185,129,0.08)",
                                    color: "#047857",
                                  }}
                                >
                                  <Wallet size={12} /> Wallet
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingAccount({
                                      id: acc.id,
                                      email: acc.email,
                                      fullName: acc.fullName,
                                      role: acc.role,
                                      institutionId: acc.institutionId ?? "",
                                      admissionStatus: acc.admissionStatus ?? "approved",
                                      newPassword: "",
                                    })
                                  }
                                  style={calmBtn}
                                >
                                  <Edit3 size={12} /> Edit
                                </button>
                                {acc.role !== "provisioner" && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteAccount(acc)}
                                    style={dangerIconBtn}
                                    title="Delete account"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 4. MASTER LEDGER TAB (with Searchable University Picker) */}
            {activeTab === "ledger" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div
                  style={{
                    ...glassCard,
                    position: "relative",
                    zIndex: 40,
                    padding: "14px 16px",
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 380 }}>
                    <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#8C7A6A" }} />
                    <input
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      placeholder="Search transactions across all universities..."
                      style={{ ...inputStyle, paddingLeft: 34 }}
                    />
                  </div>
                  <SearchableInstitutionSelect
                    institutions={institutions}
                    value={ledgerInstFilter}
                    onChange={setLedgerInstFilter}
                    emptyLabel="All Institutions"
                    placeholder="Filter ledger by university..."
                    width={280}
                  />
                </div>
                <div style={{ ...glassCard, overflow: "hidden" }}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", minWidth: 840 }}>
                      <thead>
                        <tr style={{ background: "rgba(196, 154, 108, 0.08)", textAlign: "left", fontSize: "0.71rem", textTransform: "uppercase", color: "#66564A" }}>
                          <th style={{ padding: "12px 16px" }}>Date</th>
                          <th style={{ padding: "12px 16px" }}>User &amp; Institution</th>
                          <th style={{ padding: "12px 16px" }}>Description</th>
                          <th style={{ padding: "12px 16px" }}>Method</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Amount</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTransactions.map((t) => (
                          <tr key={t.id} className="neo-master-row" style={{ borderTop: "1px solid rgba(196, 154, 108, 0.16)" }}>
                            <td style={{ padding: "12px 16px", whiteSpace: "nowrap", fontSize: "0.78rem", color: "#66564A" }}>
                              {new Date(t.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                            </td>
                            <td style={{ padding: "12px 16px" }}>
                              <div style={{ fontWeight: 700 }}>{t.userName}</div>
                              <div style={{ fontSize: "0.74rem", color: "#8C7A6A" }}>{t.institutionName}</div>
                            </td>
                            <td style={{ padding: "12px 16px", fontWeight: 600 }}>{t.title}</td>
                            <td style={{ padding: "12px 16px", color: "#66564A" }}>{t.paymentMethod}</td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 800, color: "#047857", fontVariantNumeric: "tabular-nums" }}>
                              {formatTaka(t.amount, false)}
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right" }}>
                              <button type="button" onClick={() => void handleDeleteTxn(t.id)} style={dangerIconBtn}>
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 5. FEE CONTROL TAB (with Searchable University Picker) */}
            {activeTab === "fees" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div
                  style={{
                    ...glassCard,
                    position: "relative",
                    zIndex: 40,
                    padding: "14px 16px",
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                    alignItems: "center",
                  }}
                >
                  <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 340 }}>
                    <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "#8C7A6A" }} />
                    <input
                      value={feeSearch}
                      onChange={(e) => setFeeSearch(e.target.value)}
                      placeholder="Search fees by student or title..."
                      style={{ ...inputStyle, paddingLeft: 34 }}
                    />
                  </div>
                  <select value={feeStatusFilter} onChange={(e) => setFeeStatusFilter(e.target.value)} style={{ ...inputStyle, width: 150 }}>
                    <option value="ALL">All Statuses</option>
                    <option value="unpaid">Unpaid</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                  </select>
                  <SearchableInstitutionSelect
                    institutions={institutions}
                    value={feeInstFilter}
                    onChange={setFeeInstFilter}
                    emptyLabel="All Institutions"
                    placeholder="Filter fees by university..."
                    width={280}
                  />
                </div>

                <div style={{ ...glassCard, overflow: "hidden" }}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", minWidth: 840 }}>
                      <thead>
                        <tr style={{ background: "rgba(196, 154, 108, 0.08)", textAlign: "left", fontSize: "0.71rem", textTransform: "uppercase", color: "#66564A" }}>
                          <th style={{ padding: "12px 16px" }}>Student &amp; Institution</th>
                          <th style={{ padding: "12px 16px" }}>Fee Title</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Amount</th>
                          <th style={{ padding: "12px 16px" }}>Status</th>
                          <th style={{ padding: "12px 16px", textAlign: "right" }}>Override</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredFees.slice(0, 100).map((f) => (
                          <tr key={f.id} className="neo-master-row" style={{ borderTop: "1px solid rgba(196, 154, 108, 0.16)" }}>
                            <td style={{ padding: "12px 16px" }}>
                              <div style={{ fontWeight: 700 }}>{f.userName}</div>
                              <div style={{ fontSize: "0.74rem", color: "#8C7A6A" }}>{f.institutionName}</div>
                            </td>
                            <td style={{ padding: "12px 16px", fontWeight: 600 }}>{f.title}</td>
                            <td style={{ padding: "12px 16px", textAlign: "right", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                              {formatTaka(f.amount, false)}
                            </td>
                            <td style={{ padding: "12px 16px" }}>
                              <span
                                style={{
                                  padding: "3px 10px",
                                  borderRadius: 999,
                                  fontSize: "0.72rem",
                                  fontWeight: 700,
                                  textTransform: "capitalize",
                                  background: f.status === "paid" ? "rgba(16,185,129,0.12)" : "rgba(217,119,6,0.12)",
                                  color: f.status === "paid" ? "#047857" : "#B45309",
                                }}
                              >
                                {f.status}
                              </span>
                            </td>
                            <td style={{ padding: "12px 16px", textAlign: "right", whiteSpace: "nowrap" }}>
                              <div style={{ display: "inline-flex", gap: 6 }}>
                                {f.status !== "paid" ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleFeeStatusChange(f, "paid")}
                                    style={{
                                      ...calmBtn,
                                      borderColor: "rgba(16,185,129,0.32)",
                                      background: "rgba(16,185,129,0.08)",
                                      color: "#047857",
                                    }}
                                  >
                                    Mark Paid
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void handleFeeStatusChange(f, "unpaid")}
                                    style={calmBtn}
                                  >
                                    Mark Unpaid
                                  </button>
                                )}
                                <button type="button" onClick={() => void handleDeleteFee(f)} style={dangerIconBtn}>
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 6. GLOBAL BROADCAST TAB (with Searchable University Picker) */}
            {activeTab === "broadcast" && (
              <form
                onSubmit={handleBroadcast}
                style={{ ...glassCard, padding: 24, maxWidth: 620, display: "flex", flexDirection: "column", gap: 14 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <ShieldCheck size={20} color="var(--theme-color-900, #D35400)" />
                  <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800 }}>
                    Platform-Wide or University Broadcast
                  </h3>
                </div>
                <div style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>
                  <span>Target Scope</span>
                  <SearchableInstitutionSelect
                    institutions={institutions}
                    value={bcInstId}
                    onChange={setBcInstId}
                    emptyLabel="All Institutions (Entire Platform)"
                    placeholder="Search a specific university..."
                  />
                </div>
                <label style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>
                  Notice Title
                  <input
                    required
                    value={bcTitle}
                    onChange={(e) => setBcTitle(e.target.value)}
                    placeholder="e.g. Scheduled Treasury Maintenance Window"
                    style={inputStyle}
                  />
                </label>
                <label style={{ display: "grid", gap: 6, fontSize: "0.8rem", fontWeight: 700 }}>
                  Message Body
                  <textarea
                    required
                    rows={4}
                    value={bcBody}
                    onChange={(e) => setBcBody(e.target.value)}
                    placeholder="Write the official broadcast message..."
                    style={{ ...inputStyle, height: "auto", padding: 12, fontFamily: "inherit" }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  style={{
                    height: 42,
                    borderRadius: 11,
                    border: 0,
                    background: "var(--theme-color-900, #D35400)",
                    color: "#fff",
                    fontWeight: 700,
                    fontSize: "0.88rem",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  <Send size={15} /> Dispatch Official Broadcast
                </button>
              </form>
            )}
          </>
        )}
      </main>

      {/* EDIT ACCOUNT MODAL (with Searchable University Picker) */}
      {editingAccount && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(17,14,12,0.52)", backdropFilter: "blur(6px)", display: "grid", placeItems: "center", padding: 16 }}
          onClick={(e) => e.target === e.currentTarget && setEditingAccount(null)}
        >
          <form onSubmit={handleSaveAccount} style={{ ...glassCard, background: "#fff", width: "min(100%, 450px)", padding: 22, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Edit Account</h3>
              <button type="button" onClick={() => setEditingAccount(null)} style={{ border: 0, background: "transparent", cursor: "pointer", color: "#66564A" }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ fontSize: "0.78rem", color: "#66564A" }}>{editingAccount.email}</div>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Full Name
              <input required value={editingAccount.fullName} onChange={(e) => setEditingAccount({ ...editingAccount, fullName: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Role
              <select value={editingAccount.role} onChange={(e) => setEditingAccount({ ...editingAccount, role: e.target.value })} style={inputStyle}>
                <option value="student">Student</option>
                <option value="admin">Institution Admin</option>
                <option value="head">Institution Head</option>
                <option value="provisioner">Master Controller</option>
              </select>
            </label>
            <div style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              <span>Institution</span>
              <SearchableInstitutionSelect
                institutions={institutions}
                value={editingAccount.institutionId}
                onChange={(nextId) => setEditingAccount({ ...editingAccount, institutionId: nextId })}
                emptyLabel="Platform-wide (None)"
                placeholder="Search university to assign..."
              />
            </div>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Reset Password (optional, min 6 chars)
              <input type="text" placeholder="Leave blank to keep current password" value={editingAccount.newPassword} onChange={(e) => setEditingAccount({ ...editingAccount, newPassword: e.target.value })} style={inputStyle} />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button type="button" onClick={() => setEditingAccount(null)} style={{ ...calmBtn, height: 36, padding: "0 14px" }}>
                Cancel
              </button>
              <button type="submit" disabled={busy} style={{ height: 36, padding: "0 16px", borderRadius: 9, border: 0, background: "var(--theme-color-900, #D35400)", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WALLET CREDIT / DEBIT MODAL */}
      {walletModal && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(17,14,12,0.52)", backdropFilter: "blur(6px)", display: "grid", placeItems: "center", padding: 16 }}
          onClick={(e) => e.target === e.currentTarget && setWalletModal(null)}
        >
          <form onSubmit={handleAdjustWallet} style={{ ...glassCard, background: "#fff", width: "min(100%, 420px)", padding: 22, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Treasury Wallet Adjustment</h3>
              <button type="button" onClick={() => setWalletModal(null)} style={{ border: 0, background: "transparent", cursor: "pointer", color: "#66564A" }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ fontSize: "0.82rem", color: "#66564A" }}>
              <strong>{walletModal.fullName}</strong> · Current: {formatTaka(walletModal.currentBalance, false)}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["credit", "debit"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setWalletModal({ ...walletModal, mode: m })}
                  style={{
                    height: 36,
                    borderRadius: 9,
                    border: walletModal.mode === m ? "1.5px solid var(--theme-color-900)" : "1px solid rgba(196,154,108,0.35)",
                    background: walletModal.mode === m ? "var(--theme-transparent)" : "#fff",
                    color: walletModal.mode === m ? "var(--theme-color-900)" : "#52525B",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {m === "credit" ? "+ Credit Balance" : "− Debit Balance"}
                </button>
              ))}
            </div>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Amount (BDT)
              <input type="number" min={1} required value={walletModal.amount} onChange={(e) => setWalletModal({ ...walletModal, amount: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Audit Reason
              <input required value={walletModal.reason} onChange={(e) => setWalletModal({ ...walletModal, reason: e.target.value })} style={inputStyle} />
            </label>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setWalletModal(null)} style={{ ...calmBtn, height: 36, padding: "0 14px" }}>
                Cancel
              </button>
              <button type="submit" disabled={busy} style={{ height: 36, padding: "0 16px", borderRadius: 9, border: 0, background: "var(--theme-color-900, #D35400)", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
                Apply Adjustment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* UPSERT INSTITUTION MODAL */}
      {instModal && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(17,14,12,0.52)", backdropFilter: "blur(6px)", display: "grid", placeItems: "center", padding: 16 }}
          onClick={(e) => e.target === e.currentTarget && setInstModal(null)}
        >
          <form onSubmit={handleSaveInstitution} style={{ ...glassCard, background: "#fff", width: "min(100%, 440px)", padding: 22, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>
                {instModal.isNew ? "Add New Institution" : "Edit Institution"}
              </h3>
              <button type="button" onClick={() => setInstModal(null)} style={{ border: 0, background: "transparent", cursor: "pointer", color: "#66564A" }}>
                <X size={18} />
              </button>
            </div>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Institution Slug ID
              <input
                required
                disabled={!instModal.isNew}
                value={instModal.id}
                onChange={(e) => setInstModal({ ...instModal, id: e.target.value })}
                placeholder="e.g. dhaka-medical-college"
                style={{ ...inputStyle, opacity: instModal.isNew ? 1 : 0.65 }}
              />
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Institution Name
              <input required value={instModal.name} onChange={(e) => setInstModal({ ...instModal, name: e.target.value })} style={inputStyle} />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
                Type
                <select value={instModal.type} onChange={(e) => setInstModal({ ...instModal, type: e.target.value })} style={inputStyle}>
                  <option value="Public University">Public University</option>
                  <option value="Private University">Private University</option>
                  <option value="Engineering College">Engineering College</option>
                  <option value="Polytechnic">Polytechnic</option>
                  <option value="College">College</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
                District / Location
                <input required value={instModal.location} onChange={(e) => setInstModal({ ...instModal, location: e.target.value })} style={inputStyle} />
              </label>
            </div>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 700 }}>
              Official Website (optional)
              <input value={instModal.websiteUrl} onChange={(e) => setInstModal({ ...instModal, websiteUrl: e.target.value })} placeholder="https://..." style={inputStyle} />
            </label>
            <div style={{ display: "flex", gap: 14, fontSize: "0.82rem", fontWeight: 600 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={instModal.isActive} onChange={(e) => setInstModal({ ...instModal, isActive: e.target.checked })} />
                Active
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={instModal.isVerified} onChange={(e) => setInstModal({ ...instModal, isVerified: e.target.checked })} />
                Verified
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setInstModal(null)} style={{ ...calmBtn, height: 36, padding: "0 14px" }}>
                Cancel
              </button>
              <button type="submit" disabled={busy} style={{ height: 36, padding: "0 16px", borderRadius: 9, border: 0, background: "var(--theme-color-900, #D35400)", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
                Save Institution
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
