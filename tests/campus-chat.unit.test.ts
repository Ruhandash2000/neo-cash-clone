import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  filterPeersByScope,
  sortPeersForMessenger,
  type CampusPeer,
} from "../src/lib/campus-chat-utils";
import {
  MAX_CHAT_IMAGE_INPUT_BYTES,
  computeScaledDimensions,
  validateChatImageFile,
} from "../src/lib/chat-image-compress";

const samplePeers: CampusPeer[] = [
  {
    id: "u1",
    fullName: "Avisheak Dash",
    avatarUrl: null,
    department: "Computer Science",
    semester: "8th",
    section: "A",
    studentId: "205020016127",
    lastMessage: "Hey!",
    lastMessageAt: "2026-12-19T12:00:00Z",
    unreadCount: 0,
  },
  {
    id: "u2",
    fullName: "Ruhan Dash Dibya",
    avatarUrl: null,
    department: "Computer Science",
    semester: "8th",
    section: "A",
    studentId: "205020016128",
    lastMessage: "Check notes",
    lastMessageAt: "2026-12-19T11:00:00Z",
    unreadCount: 2,
  },
  {
    id: "u3",
    fullName: "Nusrat Jahan",
    avatarUrl: null,
    department: "Computer Science",
    semester: "4th",
    section: "B",
    studentId: "205020016200",
    lastMessage: null,
    lastMessageAt: null,
    unreadCount: 0,
  },
  {
    id: "u4",
    fullName: "Tanvir Ahmed",
    avatarUrl: null,
    department: "BBA",
    semester: "8th",
    section: "A",
    studentId: "205020019999",
    lastMessage: null,
    lastMessageAt: null,
    unreadCount: 0,
  },
];

describe("campus-chat-utils", () => {
  const myMeta = { department: "Computer Science", semester: "8th", section: "A" };

  it("filters by same semester and department", () => {
    const res = filterPeersByScope(samplePeers, myMeta, "semester", "");
    expect(res.map((p) => p.id)).toEqual(["u1", "u2"]);
  });

  it("filters by department across semesters", () => {
    const res = filterPeersByScope(samplePeers, myMeta, "department", "");
    expect(res.map((p) => p.id)).toEqual(["u1", "u2", "u3"]);
  });

  it("searches across all campus by name or studentId", () => {
    const res = filterPeersByScope(samplePeers, myMeta, "all", "19999");
    expect(res.map((p) => p.id)).toEqual(["u4"]);
  });

  it("sorts unread first, then recent message, then online status", () => {
    const online = new Set(["u3"]);
    const sorted = sortPeersForMessenger(samplePeers, online);
    expect(sorted.map((p) => p.id)).toEqual(["u2", "u1", "u3", "u4"]);
  });
});

describe("Phase 48 campus_messages SQL migration", () => {
  const sql = readFileSync(
    resolve("supabase/migrations/20261219060000_phase48_campus_messenger.sql"),
    "utf8",
  );

  it("enables RLS with participant select, sender insert, recipient read update, media bucket, and realtime", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.campus_messages");
    expect(sql).toContain("attachment_path");
    expect(sql).toContain("campus-chat-media");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("campus_messages_select_participants");
    expect(sql).toContain("campus_messages_insert_sender");
    expect(sql).toContain("campus_messages_update_recipient_read");
    expect(sql).toContain("supabase_realtime");
  });
});

describe("chat-image-compress helpers", () => {
  it("accepts JPG/PNG/WebP up to 3 MB and rejects > 3 MB or non-images", () => {
    expect(validateChatImageFile({ size: MAX_CHAT_IMAGE_INPUT_BYTES, type: "image/jpeg" }).ok).toBe(
      true,
    );
    expect(
      validateChatImageFile({ size: MAX_CHAT_IMAGE_INPUT_BYTES + 1, type: "image/jpeg" }).ok,
    ).toBe(false);
    expect(validateChatImageFile({ size: 100_000, type: "application/pdf" }).ok).toBe(false);
  });

  it("scales large dimensions proportionally within maxDim", () => {
    expect(computeScaledDimensions(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 });
    expect(computeScaledDimensions(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
});
