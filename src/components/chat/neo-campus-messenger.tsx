/**
 * NeoCampusMessenger — Authentic Meta Messenger UI/UX for Campus Classmates
 *
 * Matches real Messenger layout:
 *   • Minimal clean header with Red Neo logo (`neo-maroon-logo.png`) & bold title
 *   • Pill search bar
 *   • Always-visible horizontal Active Status avatar rail (green active dots)
 *   • Clean chat list (left circular photo, right name + preview + time, hidden scrollbar)
 *   • 2-tab bottom navigation bar: Chats & Active (no Notifications tab)
 *   • Clean 1-on-1 chat thread with rounded bubbles, read receipts, and pill composer
 */
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  X,
  Search,
  Send,
  Check,
  CheckCheck,
  Loader2,
  MessageCircle,
  Users,
  ImagePlus,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useNeoStore } from "@/lib/neo-cash-store";
import maroonLogo from "@/assets/neo-chat-logo.png";
import {
  getCampusPeers,
  getCampusThread,
  sendCampusMessage,
  uploadCampusChatImage,
  markCampusThreadRead,
  type CampusMessage,
} from "@/lib/campus-chat.functions";
import {
  compressChatImageToHalfMb,
  validateChatImageFile,
  type CompressedChatImage,
} from "@/lib/chat-image-compress";
import {
  filterPeersByScope,
  sortPeersForMessenger,
  type CampusPeer,
  type CampusScope,
  type MyCampusMeta,
} from "@/lib/campus-chat-utils";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onUnreadChange: (count: number) => void;
  onRequestOpen?: () => void;
}

const ACCENT = "#B91C1C"; // Crisp Red/Maroon matching neo-maroon-logo.png
const ACTIVE_GREEN = "#31A24C"; // Authentic Messenger Active Status green

const AVATAR_BG = [
  "#9F1239",
  "#1D4ED8",
  "#047857",
  "#6D28D9",
  "#B45309",
  "#0F766E",
];

function avatarColorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_BG[Math.abs(hash) % AVATAR_BG.length]!;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

function formatShortTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function PeerAvatar({
  peer,
  size = 48,
  online = false,
}: {
  peer: { id: string; fullName: string; avatarUrl: string | null };
  size?: number;
  online?: boolean;
}) {
  const dotSize = Math.max(11, Math.round(size * 0.27));
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <div
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          overflow: "hidden",
          background: peer.avatarUrl ? "transparent" : avatarColorFor(peer.id),
          color: "#FFFFFF",
          display: "grid",
          placeItems: "center",
          fontWeight: 700,
          fontSize: Math.max(11, Math.round(size * 0.34)),
        }}
      >
        {peer.avatarUrl ? (
          <img
            src={peer.avatarUrl}
            alt={peer.fullName}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        ) : (
          getInitials(peer.fullName)
        )}
      </div>
      {online && (
        <span
          aria-label="Active now"
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            width: dotSize,
            height: dotSize,
            borderRadius: "50%",
            background: ACTIVE_GREEN,
            border: "2.5px solid var(--ms-surface, #FFFFFF)",
          }}
        />
      )}
    </div>
  );
}

export function NeoCampusMessenger({ isOpen, onClose, onUnreadChange, onRequestOpen }: Props) {
  const [store] = useNeoStore();
  const myUserId = store.currentSessionUser?.id ?? "";
  const isDemoUser = store.currentSessionUser?.isDemoUser;

  const [institutionId, setInstitutionId] = useState(
    store.currentSessionUser?.institutionId ?? "",
  );
  const [myMeta, setMyMeta] = useState<MyCampusMeta>({
    department: store.currentSessionUser?.department ?? null,
    semester: store.currentSessionUser?.semester ?? null,
    section: null,
  });
  const [peers, setPeers] = useState<CampusPeer[]>([]);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [loadingPeers, setLoadingPeers] = useState(false);

  const [bottomTab, setBottomTab] = useState<"chats" | "active">("chats");
  const [scope, setScope] = useState<CampusScope>("all");
  const [search, setSearch] = useState("");
  const [activePeer, setActivePeer] = useState<CampusPeer | null>(null);
  const [messages, setMessages] = useState<CampusMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingImage, setPendingImage] = useState<CompressedChatImage | null>(null);
  const [compressingImage, setCompressingImage] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const railDragRef = useRef({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const [railCanScrollLeft, setRailCanScrollLeft] = useState(false);
  const [railCanScrollRight, setRailCanScrollRight] = useState(false);
  const activePeerRef = useRef<CampusPeer | null>(null);
  const peersRef = useRef<CampusPeer[]>([]);
  const isOpenRef = useRef(isOpen);

  useEffect(() => {
    activePeerRef.current = activePeer;
  }, [activePeer]);

  useEffect(() => {
    peersRef.current = peers;
  }, [peers]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  const updateRailScrollState = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setRailCanScrollLeft(el.scrollLeft > 4);
    setRailCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const scrollRailBy = (delta: number) => {
    const el = railRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  const loadPeers = useCallback(async () => {
    if (!myUserId || isDemoUser) return;
    setLoadingPeers(true);
    try {
      const res = await getCampusPeers();
      setInstitutionId(res.institutionId);
      setMyMeta(res.myMeta);
      setPeers(res.peers);
      onUnreadChange(res.totalUnread);
    } catch {
      // Non-fatal
    } finally {
      setLoadingPeers(false);
    }
  }, [myUserId, isDemoUser, onUnreadChange]);

  useEffect(() => {
    if (!myUserId || isDemoUser) return;
    void loadPeers();
  }, [myUserId, isDemoUser, loadPeers]);

  useEffect(() => {
    if (isOpen && myUserId && !isDemoUser) {
      void loadPeers();
      if (activePeer) inputRef.current?.focus();
    }
  }, [isOpen, myUserId, isDemoUser, loadPeers, activePeer]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activePeer]);

  // Live Presence (Active Status)
  useEffect(() => {
    if (!institutionId || !myUserId || isDemoUser) return;
    const channel = supabase.channel(`campus-presence:${institutionId}`, {
      config: { presence: { key: myUserId } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const ids = new Set<string>();
        for (const key of Object.keys(state)) {
          if (key && key !== myUserId) ids.add(key);
        }
        setOnlineIds(ids);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void channel.track({ user_id: myUserId, online_at: new Date().toISOString() });
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [institutionId, myUserId, isDemoUser]);

  // Live Incoming/Outgoing Messages
  useEffect(() => {
    if (!myUserId || isDemoUser) return;
    const channel = supabase
      .channel(`campus-messages:${myUserId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "campus_messages",
          filter: `recipient_id=eq.${myUserId}`,
        },
        (payload) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const row = payload.new as any;
          const incoming: CampusMessage = {
            id: String(row.id),
            senderId: String(row.sender_id),
            recipientId: String(row.recipient_id),
            body: String(row.body ?? ""),
            readAt: typeof row.read_at === "string" ? row.read_at : null,
            createdAt: String(row.created_at ?? new Date().toISOString()),
          };
          const viewingSender =
            isOpenRef.current && activePeerRef.current?.id === incoming.senderId;
          if (viewingSender) {
            if (row.attachment_path) {
              void getCampusThread({ data: { peerId: incoming.senderId } }).then((thread) =>
                setMessages(thread),
              );
            } else {
              setMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming],
              );
            }
            void markCampusThreadRead({ data: { peerId: incoming.senderId } });
          } else {
            const senderPeer = peersRef.current.find((p) => p.id === incoming.senderId);
            const previewText = incoming.body.trim() || (row.attachment_path ? "Sent a photo" : "New message");
            toast.info(`${senderPeer?.fullName || "Classmate"}: ${previewText.slice(0, 60)}`, {
              duration: 5000,
              action: onRequestOpen
                ? {
                    label: "Open Chat",
                    onClick: () => {
                      onRequestOpen();
                      if (senderPeer) {
                        void openThread(senderPeer);
                      }
                    },
                  }
                : undefined,
            });
          }
          void loadPeers();
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "campus_messages",
          filter: `sender_id=eq.${myUserId}`,
        },
        (payload) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const row = payload.new as any;
          const updatedId = String(row.id);
          const readAt = typeof row.read_at === "string" ? row.read_at : null;
          setMessages((prev) => prev.map((m) => (m.id === updatedId ? { ...m, readAt } : m)));
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [myUserId, isDemoUser, loadPeers, peers]);

  const openThread = async (peer: CampusPeer) => {
    setActivePeer(peer);
    setLoadingThread(true);
    setMessages([]);
    try {
      const thread = await getCampusThread({ data: { peerId: peer.id } });
      setMessages(thread);
      setPeers((prev) => {
        const next = prev.map((p) => (p.id === peer.id ? { ...p, unreadCount: 0 } : p));
        onUnreadChange(next.reduce((sum, p) => sum + p.unreadCount, 0));
        return next;
      });
    } catch {
      toast.error("Could not load conversation.");
    } finally {
      setLoadingThread(false);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  const clearPendingImage = () => {
    if (pendingImage?.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage(null);
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    const check = validateChatImageFile(file);
    if (!check.ok) {
      toast.error(check.error);
      return;
    }
    setCompressingImage(true);
    try {
      const compressed = await compressChatImageToHalfMb(file);
      if (pendingImage?.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
      setPendingImage(compressed);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not compress image.");
    } finally {
      setCompressingImage(false);
    }
  };

  const handleSend = async () => {
    if (!activePeer || sending || compressingImage) return;
    const text = draft.trim();
    if (!text && !pendingImage) return;
    const imageToSend = pendingImage;
    setDraft("");
    setPendingImage(null);
    setSending(true);
    try {
      let attachmentPath: string | undefined;
      let attachmentMime: string | undefined;
      if (imageToSend) {
        const uploaded = await uploadCampusChatImage({
          data: { base64Data: imageToSend.base64, mimeType: imageToSend.mimeType },
        });
        if (!uploaded.ok || !uploaded.storagePath) {
          throw new Error(uploaded.error || "Photo upload failed.");
        }
        attachmentPath = uploaded.storagePath;
        attachmentMime = imageToSend.mimeType;
      }

      const sent = await sendCampusMessage({
        data: {
          peerId: activePeer.id,
          body: text,
          ...(attachmentPath ? { attachmentPath, attachmentMime } : {}),
        },
      });
      if (imageToSend?.previewUrl) URL.revokeObjectURL(imageToSend.previewUrl);
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setPeers((prev) =>
        prev.map((p) =>
          p.id === activePeer.id
            ? {
                ...p,
                lastMessage: sent.body || (sent.attachmentUrl ? "Sent a photo" : ""),
                lastMessageAt: sent.createdAt,
              }
            : p,
        ),
      );
    } catch (err) {
      setDraft(text);
      if (imageToSend) setPendingImage(imageToSend);
      toast.error(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  };

  const filteredPeers = useMemo(
    () => sortPeersForMessenger(filterPeersByScope(peers, myMeta, scope, search), onlineIds),
    [peers, myMeta, scope, search, onlineIds],
  );

  const onlinePeers = useMemo(
    () => filteredPeers.filter((p) => onlineIds.has(p.id)),
    [filteredPeers, onlineIds],
  );

  const offlinePeers = useMemo(
    () => filteredPeers.filter((p) => !onlineIds.has(p.id)),
    [filteredPeers, onlineIds],
  );

  // Horizontal rail always stays populated like Messenger (online first, then peers)
  const railPeers = useMemo(
    () => [...onlinePeers, ...offlinePeers],
    [onlinePeers, offlinePeers],
  );

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    updateRailScrollState();
    const ro = new ResizeObserver(updateRailScrollState);
    ro.observe(el);
    return () => ro.disconnect();
  }, [railPeers.length, isOpen, bottomTab, activePeer, updateRailScrollState]);

  const totalUnread = useMemo(
    () => peers.reduce((sum, p) => sum + p.unreadCount, 0),
    [peers],
  );

  const cycleScope = () => {
    setScope((prev) => (prev === "all" ? "semester" : prev === "semester" ? "department" : "all"));
  };

  const scopeLabel =
    scope === "semester" ? "My Sem" : scope === "department" ? "My Dept" : "All";

  return (
    <div
      role="dialog"
      aria-label="Neo Connect Messenger"
      style={{
        position: "fixed",
        bottom: "calc(72px + 8px + env(safe-area-inset-bottom, 0px))",
        right: "16px",
        left: "auto",
        zIndex: 1001,
        width: "clamp(320px, 92vw, 390px)",
        height: "min(610px, 84dvh)",
        borderRadius: "18px",
        background: "var(--ms-surface, #FFFFFF)",
        border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.1))",
        boxShadow: "0 18px 48px rgba(0, 0, 0, 0.2), 0 2px 8px rgba(0, 0, 0, 0.08)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        transformOrigin: "bottom right",
        opacity: isOpen ? 1 : 0,
        transform: isOpen ? "scale(1) translateY(0)" : "scale(0.88) translateY(24px)",
        pointerEvents: isOpen ? "auto" : "none",
        visibility: isOpen ? "visible" : "hidden",
        transition: "all 0.28s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {/* MINIMAL MESSENGER HEADER */}
      <div
        style={{
          padding: "12px 14px 10px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          background: "var(--ms-surface, #FFFFFF)",
          borderBottom: activePeer ? "1px solid var(--ms-border, rgba(0, 0, 0, 0.08))" : "none",
          flexShrink: 0,
        }}
      >
        {activePeer ? (
          <>
            <button
              type="button"
              aria-label="Back to chats"
              onClick={() => setActivePeer(null)}
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "50%",
                border: "none",
                background: "transparent",
                color: ACCENT,
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={20} />
            </button>
            <PeerAvatar peer={activePeer} size={36} online={onlineIds.has(activePeer.id)} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  color: "var(--ms-text-main, #050505)",
                  fontWeight: 700,
                  fontSize: "0.9rem",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {activePeer.fullName}
              </div>
              <div
                style={{
                  fontSize: "0.7rem",
                  color: onlineIds.has(activePeer.id)
                    ? ACTIVE_GREEN
                    : "var(--ms-text-muted, #65676B)",
                  fontWeight: 600,
                }}
              >
                {onlineIds.has(activePeer.id) ? "Active now" : "Offline"}
              </div>
            </div>
          </>
        ) : (
          <>
            <img
              src={maroonLogo}
              alt="Neo"
              style={{ width: "30px", height: "30px", objectFit: "contain", flexShrink: 0 }}
            />
            <span
              style={{
                flex: 1,
                fontSize: "1.22rem",
                fontWeight: 900,
                color: "var(--ms-text-main, #050505)",
                letterSpacing: "-0.02em",
              }}
            >
              {bottomTab === "chats" ? "Chats" : "Active"}
            </span>
            <button
              type="button"
              onClick={cycleScope}
              title="Filter classmates by scope"
              style={{
                padding: "4px 10px",
                borderRadius: "999px",
                border: "1px solid var(--ms-border, rgba(0,0,0,0.1))",
                background: "var(--theme-color-50, #F0F2F5)",
                color: "var(--ms-text-main, #050505)",
                fontSize: "0.72rem",
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {scopeLabel}
            </button>
          </>
        )}

        <button
          type="button"
          aria-label="Close Messenger"
          onClick={onClose}
          style={{
            width: "32px",
            height: "32px",
            borderRadius: "50%",
            border: "none",
            background: "rgba(102, 86, 74, 0.1)",
            color: "var(--ms-text-main, #050505)",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          <X size={16} />
        </button>
      </div>

      {/* MAIN BODY */}
      {!activePeer ? (
        <>
          {/* Pill Search Bar */}
          <div style={{ padding: "2px 14px 10px", flexShrink: 0 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 14px",
                borderRadius: "999px",
                background: "var(--theme-color-50, #F0F2F5)",
              }}
            >
              <Search size={15} color="var(--ms-text-muted, #65676B)" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search"
                style={{
                  flex: 1,
                  border: "none",
                  background: "transparent",
                  outline: "none",
                  fontSize: "0.86rem",
                  color: "var(--ms-text-main, #050505)",
                }}
              />
            </div>
          </div>

          {bottomTab === "chats" ? (
            <div className="neo-msg-vscroll" style={{ flex: 1, overflowY: "auto" }}>
              {/* Always-Visible Horizontal Active Status Avatar Rail (wheel, drag & arrows) */}
              {railPeers.length > 0 && (
                <div style={{ position: "relative", padding: "2px 0 8px" }}>
                  {railCanScrollLeft && (
                    <button
                      type="button"
                      data-no-water="true"
                      aria-label="Scroll active list left"
                      onClick={() => scrollRailBy(-180)}
                      style={{
                        position: "absolute",
                        left: "6px",
                        top: "20px",
                        zIndex: 4,
                        width: "28px",
                        height: "28px",
                        borderRadius: "50%",
                        border: "1px solid rgba(0, 0, 0, 0.1)",
                        background: "rgba(255, 255, 255, 0.94)",
                        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.16)",
                        display: "grid",
                        placeItems: "center",
                        cursor: "pointer",
                        color: "#1F2937",
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                  )}
                  <div
                    ref={railRef}
                    className="neo-msg-hscroll"
                    onScroll={updateRailScrollState}
                    onWheel={(e) => {
                      const el = railRef.current;
                      if (!el || el.scrollWidth <= el.clientWidth) return;
                      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                        el.scrollLeft += e.deltaY;
                        e.preventDefault();
                      }
                    }}
                    onPointerDown={(e) => {
                      const el = railRef.current;
                      if (!el) return;
                      railDragRef.current = {
                        active: true,
                        startX: e.clientX,
                        startScrollLeft: el.scrollLeft,
                        moved: false,
                      };
                    }}
                    onPointerMove={(e) => {
                      const el = railRef.current;
                      const drag = railDragRef.current;
                      if (!el || !drag.active) return;
                      const dx = e.clientX - drag.startX;
                      if (Math.abs(dx) > 6) drag.moved = true;
                      if (drag.moved) {
                        el.scrollLeft = drag.startScrollLeft - dx;
                      }
                    }}
                    onPointerUp={() => {
                      railDragRef.current.active = false;
                    }}
                    onPointerLeave={() => {
                      railDragRef.current.active = false;
                    }}
                    onPointerCancel={() => {
                      railDragRef.current.active = false;
                    }}
                    style={{
                      display: "flex",
                      gap: "14px",
                      overflowX: "auto",
                      overflowY: "hidden",
                      WebkitOverflowScrolling: "touch",
                      padding: "4px 16px 8px",
                      cursor: "grab",
                      userSelect: "none",
                      scrollBehavior: "auto",
                    }}
                  >
                    {railPeers.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        data-no-water="true"
                        onClick={() => {
                          if (railDragRef.current.moved) {
                            railDragRef.current.moved = false;
                            return;
                          }
                          void openThread(p);
                        }}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          cursor: "pointer",
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          gap: "5px",
                          width: "56px",
                          flexShrink: 0,
                          overflow: "visible",
                        }}
                      >
                        <PeerAvatar peer={p} size={50} online={onlineIds.has(p.id)} />
                        <span
                          style={{
                            fontSize: "0.7rem",
                            color: "var(--ms-text-main, #050505)",
                            maxWidth: "56px",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            fontWeight: p.unreadCount > 0 ? 800 : 500,
                          }}
                        >
                          {p.fullName.split(" ")[0]}
                        </span>
                      </button>
                    ))}
                  </div>
                  {railCanScrollRight && (
                    <button
                      type="button"
                      data-no-water="true"
                      aria-label="Scroll active list right"
                      onClick={() => scrollRailBy(180)}
                      style={{
                        position: "absolute",
                        right: "6px",
                        top: "20px",
                        zIndex: 4,
                        width: "28px",
                        height: "28px",
                        borderRadius: "50%",
                        border: "1px solid rgba(0, 0, 0, 0.1)",
                        background: "rgba(255, 255, 255, 0.94)",
                        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.16)",
                        display: "grid",
                        placeItems: "center",
                        cursor: "pointer",
                        color: "#1F2937",
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              )}

              {/* Chat List Rows */}
              <div style={{ padding: "0 6px 10px" }}>
                {loadingPeers && peers.length === 0 ? (
                  <div style={{ padding: "36px", display: "grid", placeItems: "center" }}>
                    <Loader2 size={20} color="var(--ms-text-muted, #65676B)" className="animate-spin" />
                  </div>
                ) : filteredPeers.length === 0 ? (
                  <div
                    style={{
                      padding: "36px 20px",
                      textAlign: "center",
                      color: "var(--ms-text-muted, #65676B)",
                      fontSize: "0.84rem",
                    }}
                  >
                    No classmates found.
                  </div>
                ) : (
                  filteredPeers.map((peer) => {
                    const isOnline = onlineIds.has(peer.id);
                    const hasUnread = peer.unreadCount > 0;
                    return (
                        <button
                        key={peer.id}
                        type="button"
                        data-no-water="true"
                        className="neo-msg-row"
                        onClick={() => void openThread(peer)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          padding: "8px 10px",
                          borderRadius: "12px",
                          border: hasUnread ? "1px solid rgba(220, 38, 38, 0.25)" : "none",
                          background: hasUnread ? "rgba(254, 226, 226, 0.45)" : "transparent",
                          cursor: "pointer",
                          textAlign: "left",
                          overflow: "visible",
                        }}
                      >
                        <PeerAvatar peer={peer} size={50} online={isOnline} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "0.91rem",
                              fontWeight: hasUnread ? 800 : 600,
                              color: "var(--ms-text-main, #050505)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {peer.fullName}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "5px",
                              marginTop: "2px",
                              fontSize: "0.78rem",
                              color: hasUnread
                                ? "#991B1B"
                                : "var(--ms-text-muted, #65676B)",
                              fontWeight: hasUnread ? 700 : 400,
                            }}
                          >
                            <span
                              style={{
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {peer.lastMessage ||
                                [
                                  peer.department,
                                  peer.semester
                                    ? /sem/i.test(peer.semester)
                                      ? peer.semester
                                      : `${peer.semester} Sem`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") ||
                                "Start a conversation"}
                            </span>
                            {peer.lastMessageAt && (
                              <span style={{ flexShrink: 0, fontSize: "0.72rem", opacity: 0.75 }}>
                                · {formatShortTime(peer.lastMessageAt)}
                              </span>
                            )}
                          </div>
                        </div>
                        {hasUnread && (
                          <span
                            style={{
                              minWidth: "20px",
                              height: "20px",
                              padding: "0 6px",
                              borderRadius: "999px",
                              background: "#DC2626",
                              color: "#FFFFFF",
                              fontSize: "0.68rem",
                              fontWeight: 800,
                              display: "grid",
                              placeItems: "center",
                              flexShrink: 0,
                              boxShadow: "0 2px 6px rgba(220, 38, 38, 0.45)",
                            }}
                          >
                            {peer.unreadCount > 9 ? "9+" : peer.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* ACTIVE TAB */
            <div className="neo-msg-vscroll" style={{ flex: 1, overflowY: "auto", padding: "0 10px 10px" }}>
              <div
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  color: "var(--ms-text-muted, #65676B)",
                  padding: "6px 8px 8px",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                Active Now ({onlinePeers.length})
              </div>
              {onlinePeers.length === 0 ? (
                <div
                  style={{
                    padding: "16px 12px 20px",
                    fontSize: "0.8rem",
                    color: "var(--ms-text-muted, #65676B)",
                  }}
                >
                  No classmates are online right now.
                </div>
              ) : (
                onlinePeers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="neo-msg-row"
                    onClick={() => void openThread(p)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "8px 8px",
                      borderRadius: "12px",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <PeerAvatar peer={p} size={44} online />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: "0.88rem",
                          fontWeight: 700,
                          color: "var(--ms-text-main, #050505)",
                        }}
                      >
                        {p.fullName}
                      </div>
                      <div style={{ fontSize: "0.72rem", color: ACTIVE_GREEN, fontWeight: 600 }}>
                        Active now
                      </div>
                    </div>
                  </button>
                ))
              )}

              <div
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  color: "var(--ms-text-muted, #65676B)",
                  padding: "14px 8px 8px",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                Classmates ({offlinePeers.length})
              </div>
              {offlinePeers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="neo-msg-row"
                  onClick={() => void openThread(p)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    padding: "8px 8px",
                    borderRadius: "12px",
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <PeerAvatar peer={p} size={44} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.88rem",
                        fontWeight: 600,
                        color: "var(--ms-text-main, #050505)",
                      }}
                    >
                      {p.fullName}
                    </div>
                    <div style={{ fontSize: "0.72rem", color: "var(--ms-text-muted, #65676B)" }}>
                      {[p.department, p.semester ? `${p.semester} Sem` : null]
                        .filter(Boolean)
                        .join(" · ") || "Campus Student"}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* AUTHENTIC 2-TAB MESSENGER BOTTOM BAR (Chats & Active — no Notifications) */}
          <div
            style={{
              height: "54px",
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              borderTop: "1px solid var(--ms-border, rgba(0, 0, 0, 0.08))",
              background: "var(--ms-surface, #FFFFFF)",
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={() => setBottomTab("chats")}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "2px",
                color: bottomTab === "chats" ? ACCENT : "var(--ms-text-muted, #65676B)",
                fontSize: "0.7rem",
                fontWeight: bottomTab === "chats" ? 800 : 600,
                position: "relative",
              }}
            >
              <div style={{ position: "relative", display: "grid", placeItems: "center" }}>
                <MessageCircle size={20} strokeWidth={bottomTab === "chats" ? 2.4 : 2} />
                {totalUnread > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: "-4px",
                      right: "-8px",
                      background: ACCENT,
                      color: "#FFFFFF",
                      fontSize: "0.58rem",
                      fontWeight: 800,
                      minWidth: "15px",
                      height: "15px",
                      borderRadius: "999px",
                      display: "grid",
                      placeItems: "center",
                      padding: "0 3px",
                    }}
                  >
                    {totalUnread > 9 ? "9+" : totalUnread}
                  </span>
                )}
              </div>
              <span>Chats</span>
            </button>

            <button
              type="button"
              onClick={() => setBottomTab("active")}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "2px",
                color: bottomTab === "active" ? ACCENT : "var(--ms-text-muted, #65676B)",
                fontSize: "0.7rem",
                fontWeight: bottomTab === "active" ? 800 : 600,
              }}
            >
              <div style={{ position: "relative", display: "grid", placeItems: "center" }}>
                <Users size={20} strokeWidth={bottomTab === "active" ? 2.4 : 2} />
                {onlinePeers.length > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: "-4px",
                      right: "-10px",
                      background: ACTIVE_GREEN,
                      color: "#FFFFFF",
                      fontSize: "0.58rem",
                      fontWeight: 800,
                      minWidth: "15px",
                      height: "15px",
                      borderRadius: "999px",
                      display: "grid",
                      placeItems: "center",
                      padding: "0 3px",
                    }}
                  >
                    {onlinePeers.length}
                  </span>
                )}
              </div>
              <span>Active</span>
            </button>
          </div>
        </>
      ) : (
        /* 1-ON-1 CHAT THREAD VIEW */
        <>
          <div
            className="neo-msg-vscroll"
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "14px 12px",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              background: "var(--ms-surface, #FFFFFF)",
            }}
          >
            {loadingThread ? (
              <div style={{ flex: 1, display: "grid", placeItems: "center" }}>
                <Loader2 size={20} color="var(--ms-text-muted, #65676B)" className="animate-spin" />
              </div>
            ) : messages.length === 0 ? (
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  gap: "8px",
                  color: "var(--ms-text-muted, #65676B)",
                  fontSize: "0.82rem",
                }}
              >
                <PeerAvatar peer={activePeer} size={62} online={onlineIds.has(activePeer.id)} />
                <strong style={{ color: "var(--ms-text-main, #050505)", fontSize: "0.95rem" }}>
                  {activePeer.fullName}
                </strong>
                <span>Say hi on Neo Connect!</span>
              </div>
            ) : (
              messages.map((msg) => {
                const mine = msg.senderId === myUserId;
                return (
                  <div
                    key={msg.id}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: mine ? "flex-end" : "flex-start",
                      gap: "2px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-end",
                        gap: "7px",
                        maxWidth: "80%",
                      }}
                    >
                      {!mine && <PeerAvatar peer={activePeer} size={26} />}
                      <div
                        style={{
                          padding: msg.attachmentUrl && !msg.body ? "4px" : "9px 14px",
                          borderRadius: "18px",
                          background:
                            msg.attachmentUrl && !msg.body
                              ? "transparent"
                              : mine
                                ? ACCENT
                                : "var(--theme-color-50, #F0F2F5)",
                          color: mine ? "#FFFFFF" : "var(--ms-text-main, #050505)",
                          fontSize: "0.84rem",
                          lineHeight: 1.4,
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        {msg.attachmentUrl && (
                          <a
                            href={msg.attachmentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: "block" }}
                          >
                            <img
                              src={msg.attachmentUrl}
                              alt="Shared photo"
                              style={{
                                maxWidth: "210px",
                                maxHeight: "220px",
                                borderRadius: "14px",
                                objectFit: "cover",
                                display: "block",
                                border: "1px solid var(--ms-border, rgba(0, 0, 0, 0.08))",
                              }}
                            />
                          </a>
                        )}
                        {msg.body && <span>{msg.body}</span>}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: "0.62rem",
                        color: "var(--ms-text-muted, #8C7A6A)",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "3px",
                        paddingLeft: mine ? 0 : "33px",
                        paddingRight: mine ? "4px" : 0,
                      }}
                    >
                      {formatShortTime(msg.createdAt)}
                      {mine &&
                        (msg.readAt ? (
                          <CheckCheck size={12} color={ACCENT} />
                        ) : (
                          <Check size={11} />
                        ))}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          {/* COMPRESSED PHOTO PREVIEW BAR */}
          {(pendingImage || compressingImage) && (
            <div
              style={{
                padding: "8px 12px 4px",
                background: "var(--ms-surface, #FFFFFF)",
                borderTop: "1px solid var(--ms-border, rgba(0, 0, 0, 0.06))",
                display: "flex",
                alignItems: "center",
                gap: "10px",
              }}
            >
              {compressingImage ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                    fontSize: "0.75rem",
                    color: "var(--ms-text-muted, #65676B)",
                    padding: "4px 0",
                  }}
                >
                  <Loader2 size={15} className="animate-spin" />
                  Compressing photo to ≤ 0.5 MB…
                </div>
              ) : (
                pendingImage && (
                  <>
                    <img
                      src={pendingImage.previewUrl}
                      alt="Preview"
                      style={{
                        width: "46px",
                        height: "46px",
                        borderRadius: "10px",
                        objectFit: "cover",
                        border: "1px solid var(--ms-border, rgba(0,0,0,0.1))",
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: "0.76rem",
                          fontWeight: 700,
                          color: "var(--ms-text-main, #050505)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {pendingImage.fileName}
                      </div>
                      <div style={{ fontSize: "0.68rem", color: ACTIVE_GREEN, fontWeight: 600 }}>
                        Compressed to {Math.round(pendingImage.sizeBytes / 1024)} KB (from{" "}
                        {(pendingImage.originalSizeBytes / (1024 * 1024)).toFixed(2)} MB)
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove photo"
                      onClick={clearPendingImage}
                      style={{
                        width: "26px",
                        height: "26px",
                        borderRadius: "50%",
                        border: "none",
                        background: "rgba(102, 86, 74, 0.12)",
                        color: "var(--ms-text-main, #050505)",
                        display: "grid",
                        placeItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <X size={13} />
                    </button>
                  </>
                )
              )}
            </div>
          )}

          {/* MESSENGER PILL COMPOSER */}
          <div
            style={{
              padding: "8px 12px 12px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              background: "var(--ms-surface, #FFFFFF)",
              borderTop: pendingImage || compressingImage ? "none" : "1px solid var(--ms-border, rgba(0, 0, 0, 0.06))",
              flexShrink: 0,
            }}
          >
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              hidden
              onChange={(e) => void handlePickImage(e)}
            />
            <button
              type="button"
              aria-label="Attach photo (max 3 MB, auto-compressed to 0.5 MB)"
              title="Send photo (max 3 MB → auto-compressed to ≤ 0.5 MB)"
              disabled={compressingImage || sending}
              onClick={() => imageInputRef.current?.click()}
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "50%",
                border: "none",
                background: "transparent",
                color: ACCENT,
                display: "grid",
                placeItems: "center",
                cursor: compressingImage || sending ? "wait" : "pointer",
                flexShrink: 0,
              }}
            >
              <ImagePlus size={19} />
            </button>
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void handleSend()}
              placeholder="Aa"
              style={{
                flex: 1,
                border: "none",
                borderRadius: "999px",
                background: "var(--theme-color-50, #F0F2F5)",
                padding: "9px 16px",
                fontSize: "0.88rem",
                outline: "none",
                color: "var(--ms-text-main, #050505)",
                minWidth: 0,
              }}
            />
            <button
              type="button"
              aria-label="Send message"
              disabled={(!draft.trim() && !pendingImage) || sending || compressingImage}
              onClick={() => void handleSend()}
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "50%",
                border: "none",
                background: draft.trim() || pendingImage ? ACCENT : "transparent",
                color: draft.trim() || pendingImage ? "#FFFFFF" : "var(--ms-text-muted, #8C7A6A)",
                display: "grid",
                placeItems: "center",
                cursor: (draft.trim() || pendingImage) && !sending ? "pointer" : "default",
                flexShrink: 0,
              }}
            >
              {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={16} />}
            </button>
          </div>
        </>
      )}

      <style>{`
        .neo-msg-hscroll { scrollbar-width: thin; scrollbar-color: rgba(120, 120, 120, 0.25) transparent; }
        .neo-msg-hscroll:active { cursor: grabbing !important; }
        .neo-msg-hscroll::-webkit-scrollbar { height: 4px; }
        .neo-msg-hscroll::-webkit-scrollbar-track { background: transparent; }
        .neo-msg-hscroll::-webkit-scrollbar-thumb { background: rgba(120, 120, 120, 0.25); border-radius: 999px; }
        .neo-msg-hscroll:hover::-webkit-scrollbar-thumb { background: rgba(120, 120, 120, 0.45); }
        .neo-msg-vscroll { scrollbar-width: thin; scrollbar-color: rgba(120, 120, 120, 0.25) transparent; }
        .neo-msg-vscroll::-webkit-scrollbar { width: 4px; }
        .neo-msg-vscroll::-webkit-scrollbar-track { background: transparent; }
        .neo-msg-vscroll::-webkit-scrollbar-thumb { background: rgba(120, 120, 120, 0.25); border-radius: 4px; }
        .neo-msg-row:hover { background: var(--theme-color-50, rgba(0, 0, 0, 0.04)) !important; }
      `}</style>
    </div>
  );
}
