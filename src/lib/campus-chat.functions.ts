import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { CampusPeer, MyCampusMeta } from "./campus-chat-utils";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_COMPRESSED_CHAT_IMAGE_BYTES = 550 * 1024; // Enforces <= ~0.5 MB compressed upload
const CHAT_MEDIA_BUCKET = "campus-chat-media";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function hasValidImageMagic(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (mimeType === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function signAttachmentPath(db: any, path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const { data } = await db.storage.from(CHAT_MEDIA_BUCKET).createSignedUrl(path, 3600);
  return typeof data?.signedUrl === "string" ? data.signedUrl : null;
}

export interface CampusMessage {
  id: string;
  senderId: string;
  recipientId: string;
  body: string;
  attachmentUrl?: string | null;
  attachmentMime?: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface CampusPeersResponse {
  institutionId: string;
  myMeta: MyCampusMeta;
  peers: CampusPeer[];
  totalUnread: number;
  messagingReady: boolean;
}

export const getCampusPeers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CampusPeersResponse> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: me, error: meErr } = await db
      .from("profiles")
      .select("id, institution_id, department, semester, section")
      .eq("id", context.userId)
      .maybeSingle();

    if (meErr || !me?.institution_id) {
      return {
        institutionId: "",
        myMeta: { department: null, semester: null, section: null },
        peers: [],
        totalUnread: 0,
        messagingReady: false,
      };
    }

    const institutionId = String(me.institution_id);
    const myMeta: MyCampusMeta = {
      department: typeof me.department === "string" ? me.department : null,
      semester: typeof me.semester === "string" ? me.semester : null,
      section: typeof me.section === "string" ? me.section : null,
    };

    const { data: peerRows } = await db
      .from("profiles")
      .select("id, full_name, avatar_url, department, semester, section, student_id")
      .eq("institution_id", institutionId)
      .eq("role", "student")
      .neq("id", context.userId)
      .order("full_name", { ascending: true })
      .limit(150);

    const lastByPeer = new Map<string, { body: string; createdAt: string }>();
    const unreadByPeer = new Map<string, number>();
    let messagingReady = true;

    const { data: msgRows, error: msgErr } = await db
      .from("campus_messages")
      .select("sender_id, recipient_id, body, attachment_path, read_at, created_at")
      .eq("institution_id", institutionId)
      .or(`sender_id.eq.${context.userId},recipient_id.eq.${context.userId}`)
      .order("created_at", { ascending: false })
      .limit(400);

    if (msgErr) {
      messagingReady = false;
    } else if (Array.isArray(msgRows)) {
      for (const row of msgRows) {
        const sender = String(row.sender_id);
        const recipient = String(row.recipient_id);
        const peerId = sender === context.userId ? recipient : sender;
        if (!lastByPeer.has(peerId)) {
          const textBody = String(row.body ?? "").trim();
          lastByPeer.set(peerId, {
            body: textBody || (row.attachment_path ? "Sent a photo" : ""),
            createdAt: String(row.created_at ?? ""),
          });
        }
        if (recipient === context.userId && !row.read_at) {
          unreadByPeer.set(peerId, (unreadByPeer.get(peerId) ?? 0) + 1);
        }
      }
    }

    const peers: CampusPeer[] = (Array.isArray(peerRows) ? peerRows : []).map(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (row: any) => {
        const id = String(row.id);
        const last = lastByPeer.get(id);
        return {
          id,
          fullName: String(row.full_name ?? "Student"),
          avatarUrl: typeof row.avatar_url === "string" ? row.avatar_url : null,
          department: typeof row.department === "string" ? row.department : null,
          semester: typeof row.semester === "string" ? row.semester : null,
          section: typeof row.section === "string" ? row.section : null,
          studentId: typeof row.student_id === "string" ? row.student_id : null,
          lastMessage: last?.body ?? null,
          lastMessageAt: last?.createdAt ?? null,
          unreadCount: unreadByPeer.get(id) ?? 0,
        };
      },
    );

    const totalUnread = peers.reduce((sum, p) => sum + p.unreadCount, 0);
    return { institutionId, myMeta, peers, totalUnread, messagingReady };
  });

export const getCampusThread = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { peerId?: unknown };
    if (!isUuid(data?.peerId)) throw new Error("Invalid classmate ID.");
    return { peerId: data.peerId };
  })
  .handler(async ({ context, data }): Promise<CampusMessage[]> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: me } = await db
      .from("profiles")
      .select("institution_id")
      .eq("id", context.userId)
      .maybeSingle();
    if (!me?.institution_id) return [];

    const { data: peer } = await db
      .from("profiles")
      .select("id")
      .eq("id", data.peerId)
      .eq("institution_id", me.institution_id)
      .maybeSingle();
    if (!peer) throw new Error("Classmate not found in your institution.");

    const { data: rows, error } = await db
      .from("campus_messages")
      .select("id, sender_id, recipient_id, body, attachment_path, attachment_mime, read_at, created_at")
      .eq("institution_id", me.institution_id)
      .or(
        `and(sender_id.eq.${context.userId},recipient_id.eq.${data.peerId}),and(sender_id.eq.${data.peerId},recipient_id.eq.${context.userId})`,
      )
      .order("created_at", { ascending: false })
      .limit(60);

    if (error) return [];

    await db
      .from("campus_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("institution_id", me.institution_id)
      .eq("sender_id", data.peerId)
      .eq("recipient_id", context.userId)
      .is("read_at", null);

    const chronological = (Array.isArray(rows) ? rows : []).reverse();
    return Promise.all(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      chronological.map(async (r: any) => ({
        id: String(r.id),
        senderId: String(r.sender_id),
        recipientId: String(r.recipient_id),
        body: String(r.body ?? ""),
        attachmentUrl: await signAttachmentPath(db, r.attachment_path),
        attachmentMime: typeof r.attachment_mime === "string" ? r.attachment_mime : null,
        readAt: typeof r.read_at === "string" ? r.read_at : null,
        createdAt: String(r.created_at ?? ""),
      })),
    );
  });

export const uploadCampusChatImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { base64Data?: unknown; mimeType?: unknown };
    if (
      typeof data?.base64Data !== "string" ||
      data.base64Data.length < 16 ||
      !["image/jpeg", "image/png", "image/webp"].includes(String(data?.mimeType))
    ) {
      throw new Error("Invalid compressed image payload.");
    }
    return {
      base64Data: data.base64Data,
      mimeType: data.mimeType as "image/jpeg" | "image/png" | "image/webp",
    };
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean; storagePath?: string; signedUrl?: string; error?: string }> => {
    try {
      const bytes = decodeBase64ToBytes(data.base64Data);
      if (bytes.length === 0 || bytes.length > MAX_COMPRESSED_CHAT_IMAGE_BYTES) {
        return { ok: false, error: "Compressed image must be 0.5 MB or smaller." };
      }
      if (!hasValidImageMagic(bytes, data.mimeType)) {
        return { ok: false, error: "File signature does not match a valid image." };
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabaseAdmin as any;
      const { data: me } = await db
        .from("profiles")
        .select("institution_id")
        .eq("id", context.userId)
        .maybeSingle();
      if (!me?.institution_id) return { ok: false, error: "Profile institution not found." };

      const ext =
        data.mimeType === "image/webp" ? "webp" : data.mimeType === "image/png" ? "png" : "jpg";
      const storagePath = `${context.userId}/${me.institution_id}/${Date.now()}_${crypto.randomUUID()}.${ext}`;
      const { error: uploadErr } = await db.storage
        .from(CHAT_MEDIA_BUCKET)
        .upload(storagePath, bytes, { contentType: data.mimeType, upsert: false });

      if (uploadErr) {
        return {
          ok: false,
          error:
            "Photo storage bucket is not ready yet. Run the Phase 48 SQL migration in Supabase.",
        };
      }

      const signedUrl = await signAttachmentPath(db, storagePath);
      return { ok: true, storagePath, ...(signedUrl ? { signedUrl } : {}) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Image upload failed." };
    }
  });

export const sendCampusMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as {
      peerId?: unknown;
      body?: unknown;
      attachmentPath?: unknown;
      attachmentMime?: unknown;
    };
    if (!isUuid(data?.peerId)) throw new Error("Invalid classmate ID.");
    const trimmed = typeof data?.body === "string" ? data.body.trim() : "";
    const attachmentPath =
      typeof data?.attachmentPath === "string" && data.attachmentPath.trim().length > 0
        ? data.attachmentPath.trim().slice(0, 300)
        : null;
    const attachmentMime =
      typeof data?.attachmentMime === "string" &&
      ["image/jpeg", "image/png", "image/webp"].includes(data.attachmentMime)
        ? data.attachmentMime
        : null;

    if (!attachmentPath && (trimmed.length < 1 || trimmed.length > 2000)) {
      throw new Error("Message must be between 1 and 2000 characters.");
    }
    if (trimmed.length > 2000) {
      throw new Error("Message must be 2000 characters or fewer.");
    }
    return { peerId: data.peerId, body: trimmed, attachmentPath, attachmentMime };
  })
  .handler(async ({ context, data }): Promise<CampusMessage> => {
    if (data.peerId === context.userId) {
      throw new Error("You cannot send a message to yourself.");
    }
    if (data.attachmentPath && !data.attachmentPath.startsWith(`${context.userId}/`)) {
      throw new Error("Invalid attachment ownership.");
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    const { data: me } = await db
      .from("profiles")
      .select("institution_id")
      .eq("id", context.userId)
      .maybeSingle();
    if (!me?.institution_id) throw new Error("Profile institution not found.");

    const { data: peer } = await db
      .from("profiles")
      .select("id")
      .eq("id", data.peerId)
      .eq("institution_id", me.institution_id)
      .maybeSingle();
    if (!peer) throw new Error("Classmate not found in your institution.");

    const { data: inserted, error } = await db
      .from("campus_messages")
      .insert({
        institution_id: me.institution_id,
        sender_id: context.userId,
        recipient_id: data.peerId,
        body: data.body,
        attachment_path: data.attachmentPath,
        attachment_mime: data.attachmentMime,
      })
      .select("id, sender_id, recipient_id, body, attachment_path, attachment_mime, read_at, created_at")
      .single();

    if (error || !inserted) {
      console.error("[CampusChat] send error:", error);
      throw new Error(
        error?.message?.includes("campus_messages") || error?.code === "42P01"
          ? "Campus Messenger is not activated yet. Please run the Phase 48 SQL in Supabase SQL Editor."
          : "Could not send message. Please run the Phase 48 SQL in Supabase and retry.",
      );
    }

    return {
      id: String(inserted.id),
      senderId: String(inserted.sender_id),
      recipientId: String(inserted.recipient_id),
      body: String(inserted.body ?? ""),
      attachmentUrl: await signAttachmentPath(db, inserted.attachment_path),
      attachmentMime: typeof inserted.attachment_mime === "string" ? inserted.attachment_mime : null,
      readAt: typeof inserted.read_at === "string" ? inserted.read_at : null,
      createdAt: String(inserted.created_at),
    };
  });

export const markCampusThreadRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => {
    const data = input as { peerId?: unknown };
    if (!isUuid(data?.peerId)) throw new Error("Invalid classmate ID.");
    return { peerId: data.peerId };
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabaseAdmin as any;
    await db
      .from("campus_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("sender_id", data.peerId)
      .eq("recipient_id", context.userId)
      .is("read_at", null);
    return { ok: true };
  });
