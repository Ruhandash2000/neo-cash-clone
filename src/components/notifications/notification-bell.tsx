/**
 * Notification Bell — Executive Notification Center
 * Merges demo store notifications (in demo mode) with live Supabase Realtime notifications,
 * deduplicates duplicate alerts, persists read/clear state reliably, and renders semantic icon badges.
 */

import { useState, useEffect, useRef, useMemo } from "react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  CreditCard,
  Megaphone,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useNeoStore } from "@/lib/neo-cash-store";
import type { NotificationItem } from "@/lib/neo-cash-store";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SupabaseNotif {
  id: string;
  type: string;
  title: string;
  body: string;
  icon?: string | null;
  action_url?: string | null;
  is_read: boolean;
  created_at: string;
}

type UnifiedNotif = {
  id: string;
  rawId: string;
  title: string;
  body: string;
  type: string;
  is_read: boolean;
  created_at: string;
  source: "local" | "supabase";
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgo(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "just now";
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function cleanNotifTitle(raw: string): string {
  // Remove noisy raw emojis so our crisp Lucide semantic icon badges carry the visual weight
  return raw
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\uFE0F/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function getNotifVisual(type: string, title: string) {
  const t = `${type} ${title}`.toLowerCase();
  if (t.includes("overdue") || t.includes("red_alert") || t.includes("rejected") || t.includes("failed") || t.includes("error")) {
    return {
      kind: "danger" as const,
      bg: "rgba(220, 38, 38, 0.1)",
      unreadBg: "rgba(220, 38, 38, 0.05)",
      color: "#B91C1C",
      border: "rgba(220, 38, 38, 0.25)",
      Icon: AlertTriangle,
    };
  }
  if (t.includes("top-up") || t.includes("topup") || t.includes("wallet")) {
    return {
      kind: "wallet" as const,
      bg: "rgba(16, 185, 129, 0.12)",
      unreadBg: "rgba(16, 185, 129, 0.05)",
      color: "#047857",
      border: "rgba(16, 185, 129, 0.25)",
      Icon: Wallet,
    };
  }
  if (t.includes("success") || t.includes("approved") || t.includes("paid") || t.includes("payment_success")) {
    return {
      kind: "success" as const,
      bg: "rgba(16, 185, 129, 0.12)",
      unreadBg: "rgba(16, 185, 129, 0.05)",
      color: "#047857",
      border: "rgba(16, 185, 129, 0.25)",
      Icon: CheckCircle2,
    };
  }
  if (t.includes("fee") || t.includes("partial") || t.includes("reminder") || t.includes("warning")) {
    return {
      kind: "fee" as const,
      bg: "rgba(217, 119, 6, 0.12)",
      unreadBg: "rgba(217, 119, 6, 0.05)",
      color: "#B45309",
      border: "rgba(217, 119, 6, 0.25)",
      Icon: CreditCard,
    };
  }
  if (t.includes("announcement") || t.includes("alert") || t.includes("notice")) {
    return {
      kind: "notice" as const,
      bg: "rgba(37, 99, 235, 0.1)",
      unreadBg: "rgba(37, 99, 235, 0.04)",
      color: "#1D4ED8",
      border: "rgba(37, 99, 235, 0.22)",
      Icon: Megaphone,
    };
  }
  return {
    kind: "default" as const,
    bg: "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
    unreadBg: "rgba(211, 84, 0, 0.04)",
    color: "var(--theme-color-900, #D35400)",
    border: "rgba(211, 84, 0, 0.22)",
    Icon: Bell,
  };
}

function deduplicateNotifs(list: UnifiedNotif[]): UnifiedNotif[] {
  const seenIds = new Set<string>();
  const seenFingerprints = new Map<string, number>();
  const result: UnifiedNotif[] = [];

  for (const item of list) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);

    // Collapse identical title+body duplicates fired within 90 seconds (e.g. webhook + return double-fire)
    const fp = `${cleanNotifTitle(item.title).toLowerCase()}|${item.body.trim().toLowerCase()}`;
    const ts = new Date(item.created_at).getTime() || 0;
    const prevTs = seenFingerprints.get(fp);
    if (prevTs !== undefined && Math.abs(prevTs - ts) < 90_000) {
      continue;
    }
    seenFingerprints.set(fp, ts);
    result.push(item);
  }
  return result;
}

function fromLocal(n: NotificationItem): UnifiedNotif {
  return {
    id: n.id,
    rawId: n.id,
    title: n.title,
    body: n.message,
    type: n.type,
    is_read: n.read,
    created_at: new Date().toISOString(),
    source: "local",
  };
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  userId: string;
}

export function NotificationBell({ userId }: Props) {
  const [store, actions] = useNeoStore();
  const [supabaseNotifs, setSupabaseNotifs] = useState<SupabaseNotif[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [filterTab, setFilterTab] = useState<"all" | "unread">("all");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const dropRef = useRef<HTMLDivElement>(null);

  const isDemoMode = store.currentSessionUser?.id.startsWith("demo");

  const all = useMemo(() => {
    const localNotifs: UnifiedNotif[] =
      isDemoMode || !userId ? (store.notifications ?? []).map(fromLocal) : [];

    const supabaseUnified: UnifiedNotif[] = supabaseNotifs.map((n) => ({
      id: `sb-${n.id}`,
      rawId: n.id,
      title: n.title,
      body: n.body,
      type: n.type,
      is_read: n.is_read,
      created_at: n.created_at,
      source: "supabase",
    }));

    return deduplicateNotifs([...localNotifs, ...supabaseUnified])
      .filter((n) => !dismissedIds.has(n.id))
      .slice(0, 40);
  }, [isDemoMode, userId, store.notifications, supabaseNotifs, dismissedIds]);

  const unreadCount = useMemo(() => all.filter((n) => !n.is_read).length, [all]);
  const readCount = all.length - unreadCount;
  const visibleList = useMemo(
    () => (filterTab === "unread" ? all.filter((n) => !n.is_read) : all),
    [all, filterTab],
  );

  // ── Fetch & live Realtime sync (clears immediately on userId switch!) ──────
  useEffect(() => {
    // Always reset state when switching accounts or logging out
    setSupabaseNotifs([]);
    setDismissedIds(new Set());
    if (!userId || isDemoMode) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any)
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(35)
      .then(({ data }: { data: SupabaseNotif[] | null }) => {
        if (cancelled) return;
        setSupabaseNotifs(data ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const channel = (supabase as any)
      .channel(`notif-bell-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload: { new: SupabaseNotif }) => {
          setSupabaseNotifs((prev) => {
            if (prev.some((x) => x.id === payload.new.id)) return prev;
            return [payload.new, ...prev.slice(0, 34)];
          });
          if (
            "Notification" in window &&
            window.Notification.permission === "granted" &&
            document.hidden
          ) {
            new window.Notification(cleanNotifTitle(payload.new.title), {
              body: payload.new.body,
              icon: "/favicon.ico",
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload: { new: SupabaseNotif }) => {
          setSupabaseNotifs((prev) =>
            prev.map((x) => (x.id === payload.new.id ? { ...x, ...payload.new } : x)),
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload: { old: { id?: string } }) => {
          if (!payload.old?.id) return;
          setSupabaseNotifs((prev) => prev.filter((x) => x.id !== payload.old.id));
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      void (supabase as unknown as { removeChannel: (c: unknown) => void }).removeChannel(channel);
    };
  }, [userId, isDemoMode]);

  // ── Close on outside click or Escape ───────────────────────────────────────
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (dropRef.current && !dropRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleOpen = () => {
    setOpen((prev) => !prev);
    if ("Notification" in window && window.Notification.permission === "default") {
      void window.Notification.requestPermission();
    }
  };

  // Persist mark-all-read reliably (RPC + direct RLS table fallback)
  const markAllRead = async () => {
    actions.markAllNotificationsRead?.();
    setSupabaseNotifs((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (userId && !isDemoMode) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { error: rpcErr } = await db.rpc("mark_notifications_read", {
        p_notification_ids: null,
      });
      if (rpcErr) {
        await db
          .from("notifications")
          .update({ is_read: true })
          .eq("user_id", userId)
          .eq("is_read", false);
      }
    }
  };

  const markOneRead = async (notif: UnifiedNotif) => {
    if (notif.is_read) return;
    if (notif.source === "local") {
      actions.markNotificationRead?.(notif.id);
      return;
    }
    const realId = notif.rawId;
    setSupabaseNotifs((prev) => prev.map((n) => (n.id === realId ? { ...n, is_read: true } : n)));
    if (userId && !isDemoMode) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { error: rpcErr } = await db.rpc("mark_notifications_read", {
        p_notification_ids: [realId],
      });
      if (rpcErr) {
        await db.from("notifications").update({ is_read: true }).eq("id", realId).eq("user_id", userId);
      }
    }
  };

  const clearReadNotifs = async () => {
    const readItems = all.filter((n) => n.is_read);
    if (readItems.length === 0) return;

    setDismissedIds((prev) => {
      const next = new Set(prev);
      for (const r of readItems) next.add(r.id);
      return next;
    });
    setSupabaseNotifs((prev) => prev.filter((n) => !n.is_read));

    if (userId && !isDemoMode) {
      // Best-effort DB cleanup of read rows for this user
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as any)
        .from("notifications")
        .delete()
        .eq("user_id", userId)
        .eq("is_read", true);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div ref={dropRef} style={{ position: "relative" }}>
      {/* Bell trigger */}
      <button
        type="button"
        data-no-water="true"
        className={unreadCount > 0 && !open ? "neo-notif-bell-blink" : undefined}
        onClick={handleOpen}
        style={{
          position: "relative",
          width: 40,
          height: 40,
          borderRadius: "12px",
          overflow: "visible",
          border:
            unreadCount > 0 && !open
              ? "1.5px solid #DC2626"
              : open
                ? "1.5px solid var(--theme-color-500, rgba(211,84,0,0.45))"
                : "1px solid var(--ms-border, rgba(196,154,108,0.28))",
          background:
            unreadCount > 0 && !open
              ? "rgba(220, 38, 38, 0.14)"
              : open
                ? "var(--theme-transparent, rgba(211,84,0,0.14))"
                : "var(--ms-surface-muted, rgba(196,154,108,0.1))",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "all 0.2s ease",
        }}
        aria-label={`Notifications (${unreadCount} unread)`}
      >
        <Bell
          size={18}
          className={unreadCount > 0 && !open ? "neo-notif-bell-icon-ring" : undefined}
          style={{
            color:
              unreadCount > 0 && !open
                ? "#EF4444"
                : open
                  ? "var(--theme-color-900, #D35400)"
                  : "var(--ms-text-muted, #66564A)",
            transition: "color 0.2s ease",
          }}
        />
        {unreadCount > 0 && (
          <span
            className="neo-notif-badge-pulse"
            style={{
              position: "absolute",
              top: "-6px",
              right: "-6px",
              minWidth: 20,
              height: 20,
              borderRadius: "999px",
              background: "linear-gradient(135deg, #EF4444, #DC2626)",
              color: "#fff",
              fontSize: "0.64rem",
              fontWeight: 800,
              fontVariantNumeric: "tabular-nums",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0 5px",
              border: "2px solid var(--ms-surface, #FFFFFF)",
              boxShadow: "0 3px 10px rgba(220, 38, 38, 0.55)",
              lineHeight: 1,
              zIndex: 5,
              pointerEvents: "none",
            }}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {/* Executive Notification Center Popover */}
      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          style={{
            position: "absolute",
            top: "calc(100% + 10px)",
            right: 0,
            width: "min(388px, calc(100vw - 24px))",
            maxHeight: "520px",
            background: "var(--ms-surface, #FFFFFF)",
            borderRadius: "20px",
            border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.28))",
            boxShadow:
              "0 22px 54px -14px rgba(15, 10, 6, 0.34), 0 0 0 1px rgba(255, 255, 255, 0.04) inset",
            backdropFilter: "blur(18px)",
            WebkitBackdropFilter: "blur(18px)",
            zIndex: 9999,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            animation: "notifSlideIn 0.16s cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: "14px 16px 12px",
              borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "9px",
                  background: unreadCount > 0 ? "rgba(220, 38, 38, 0.12)" : "var(--theme-transparent, rgba(211, 84, 0, 0.1))",
                  display: "grid",
                  placeItems: "center",
                  color: unreadCount > 0 ? "#DC2626" : "var(--theme-color-900, #D35400)",
                  flexShrink: 0,
                }}
              >
                <Bell size={14} />
              </span>
              <span
                style={{
                  fontWeight: 800,
                  fontSize: "0.96rem",
                  color: "var(--ms-text-main, #1C140E)",
                  letterSpacing: "-0.01em",
                }}
              >
                Notifications
              </span>
              {unreadCount > 0 && (
                <span
                  style={{
                    background: "linear-gradient(135deg, #EF4444, #DC2626)",
                    color: "#fff",
                    borderRadius: "999px",
                    padding: "2px 8px",
                    fontSize: "0.68rem",
                    fontWeight: 800,
                    fontVariantNumeric: "tabular-nums",
                    boxShadow: "0 2px 8px rgba(220, 38, 38, 0.35)",
                  }}
                >
                  {unreadCount} new
                </span>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    background: "var(--theme-transparent, rgba(211, 84, 0, 0.08))",
                    color: "var(--theme-color-900, #D35400)",
                    border: "none",
                    cursor: "pointer",
                    padding: "5px 9px",
                    borderRadius: "8px",
                    fontSize: "0.72rem",
                    fontWeight: 700,
                  }}
                >
                  <CheckCheck size={13} /> Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: "rgba(120, 113, 108, 0.08)",
                  border: "none",
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                  color: "var(--ms-text-muted, #66564A)",
                }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Segmented Filter Tabs */}
          <div
            style={{
              padding: "8px 14px",
              borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.16))",
              background: "var(--ms-bg-subtle, rgba(196, 154, 108, 0.05))",
              display: "flex",
              gap: "6px",
              flexShrink: 0,
            }}
          >
            {(
              [
                { id: "all", label: "All", count: all.length },
                { id: "unread", label: "Unread", count: unreadCount },
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  style={{
                    padding: "4px 11px",
                    borderRadius: "999px",
                    border: active
                      ? "1px solid var(--theme-color-500, rgba(211, 84, 0, 0.32))"
                      : "1px solid transparent",
                    background: active ? "var(--ms-surface, #FFFFFF)" : "transparent",
                    color: active
                      ? "var(--theme-color-900, #D35400)"
                      : "var(--ms-text-muted, #66564A)",
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    boxShadow: active ? "0 1px 2px rgba(0,0,0,0.05)" : "none",
                  }}
                >
                  {tab.label}
                  <span
                    style={{
                      fontSize: "0.68rem",
                      opacity: 0.8,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Scrollable List */}
          <div className="neo-notif-scroll" style={{ overflowY: "auto", flex: 1 }}>
            {loading && all.length === 0 ? (
              <div
                style={{
                  padding: "36px 16px",
                  textAlign: "center",
                  color: "var(--ms-text-muted, #8C7A6A)",
                  fontSize: "0.84rem",
                }}
              >
                Loading notifications…
              </div>
            ) : visibleList.length === 0 ? (
              <div
                style={{
                  padding: "42px 20px",
                  textAlign: "center",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: "50%",
                    display: "grid",
                    placeItems: "center",
                    background: "rgba(16, 185, 129, 0.1)",
                    color: "#047857",
                  }}
                >
                  <CheckCircle2 size={20} />
                </div>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "0.88rem",
                    color: "var(--ms-text-main, #241A14)",
                  }}
                >
                  {filterTab === "unread" ? "All caught up!" : "No notifications yet"}
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: "0.76rem",
                    color: "var(--ms-text-muted, #8C7A6A)",
                    maxWidth: "240px",
                  }}
                >
                  {filterTab === "unread"
                    ? "You have read all your recent alerts."
                    : "Payment receipts, fee updates, and campus alerts will show up here."}
                </p>
              </div>
            ) : (
              visibleList.map((n) => {
                const visual = getNotifVisual(n.type, n.title);
                const IconComp = visual.Icon;
                const displayTitle = cleanNotifTitle(n.title) || n.title;
                const isRedAlert =
                  n.type.includes("overdue") || n.type.includes("red_alert");

                return (
                  <div
                    key={n.id}
                    className="neo-notif-item"
                    onClick={() => void markOneRead(n)}
                    style={{
                      padding: "13px 16px",
                      background: n.is_read ? "transparent" : visual.unreadBg,
                      borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.14))",
                      borderLeft: isRedAlert
                        ? "3px solid #DC2626"
                        : n.is_read
                          ? "3px solid transparent"
                          : `3px solid ${visual.color}`,
                      cursor: n.is_read ? "default" : "pointer",
                      display: "flex",
                      gap: "12px",
                      alignItems: "flex-start",
                    }}
                  >
                    {/* Semantic Icon Badge */}
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 11,
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        background: visual.bg,
                        color: visual.color,
                        border: `1px solid ${visual.border}`,
                        marginTop: 1,
                      }}
                    >
                      <IconComp size={16} />
                    </div>

                    {/* Text Content */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                          marginBottom: "2px",
                        }}
                      >
                        <div
                          style={{
                            fontWeight: n.is_read ? 600 : 800,
                            fontSize: "0.84rem",
                            color: isRedAlert ? "#B91C1C" : "var(--ms-text-main, #1C140E)",
                            lineHeight: 1.3,
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            flexWrap: "wrap",
                          }}
                        >
                          <span>{displayTitle}</span>
                          {isRedAlert && (
                            <span
                              style={{
                                background: "rgba(220, 38, 38, 0.14)",
                                color: "#B91C1C",
                                padding: "1px 6px",
                                borderRadius: "999px",
                                fontSize: "0.62rem",
                                fontWeight: 800,
                                textTransform: "uppercase",
                              }}
                            >
                              Urgent
                            </span>
                          )}
                        </div>

                        {!n.is_read && (
                          <span
                            title="Unread"
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: "50%",
                              background: visual.color,
                              flexShrink: 0,
                            }}
                          />
                        )}
                      </div>

                      <div
                        style={{
                          fontSize: "0.78rem",
                          color: "var(--ms-text-muted, #574A40)",
                          lineHeight: 1.45,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {n.body}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginTop: "6px",
                        }}
                      >
                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 600,
                            color: "var(--ms-text-dim, #9A8B7E)",
                          }}
                        >
                          {timeAgo(n.created_at)}
                        </span>

                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              void markOneRead(n);
                            }}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "3px",
                              background: "transparent",
                              border: "none",
                              cursor: "pointer",
                              padding: "2px 6px",
                              borderRadius: "6px",
                              fontSize: "0.7rem",
                              fontWeight: 700,
                              color: visual.color,
                            }}
                          >
                            <Check size={12} /> Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          {all.length > 0 && (
            <div
              style={{
                padding: "10px 16px",
                borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
                background: "var(--ms-bg-subtle, rgba(196, 154, 108, 0.04))",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  color: "var(--ms-text-muted, #8C7A6A)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {visibleList.length} of {all.length} notification{all.length !== 1 ? "s" : ""}
              </span>
              {readCount > 0 && (
                <button
                  type="button"
                  onClick={() => void clearReadNotifs()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.73rem",
                    fontWeight: 700,
                    color: "var(--ms-text-muted, #66564A)",
                    padding: "3px 6px",
                    borderRadius: "6px",
                  }}
                >
                  <Trash2 size={12} /> Clear read ({readCount})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <style>{`
        @keyframes notifSlideIn {
          from { opacity: 0; transform: translateY(-6px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes notifBellRedBlink {
          0%, 100% {
            box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.72), 0 4px 16px rgba(220, 38, 38, 0.38);
            background-color: rgba(220, 38, 38, 0.14);
            border-color: #DC2626;
          }
          50% {
            box-shadow: 0 0 0 9px rgba(220, 38, 38, 0), 0 6px 22px rgba(239, 68, 68, 0.65);
            background-color: rgba(239, 68, 68, 0.28);
            border-color: #EF4444;
          }
        }
        @keyframes notifBadgePulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.12); }
        }
        @keyframes notifBellRing {
          0%, 62%, 100% { transform: rotate(0deg); }
          68% { transform: rotate(12deg); }
          74% { transform: rotate(-11deg); }
          80% { transform: rotate(8deg); }
          86% { transform: rotate(-6deg); }
          92% { transform: rotate(0deg); }
        }
        .neo-notif-bell-blink {
          animation: notifBellRedBlink 1.25s ease-in-out infinite !important;
        }
        .neo-notif-badge-pulse {
          animation: notifBadgePulse 1.25s ease-in-out infinite;
        }
        .neo-notif-bell-icon-ring {
          transform-origin: 50% 18%;
          animation: notifBellRing 2.6s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .neo-notif-bell-blink,
          .neo-notif-badge-pulse,
          .neo-notif-bell-icon-ring {
            animation: none !important;
          }
        }
        .neo-notif-item { transition: background 140ms ease; }
        .neo-notif-item:hover { background: rgba(196, 154, 108, 0.09) !important; }
        .neo-notif-scroll { scrollbar-width: thin; scrollbar-color: rgba(154, 139, 126, 0.35) transparent; }
        .neo-notif-scroll::-webkit-scrollbar { width: 5px; }
        .neo-notif-scroll::-webkit-scrollbar-track { background: transparent; }
        .neo-notif-scroll::-webkit-scrollbar-thumb { background: rgba(154, 139, 126, 0.35); border-radius: 999px; }
      `}</style>
    </div>
  );
}
