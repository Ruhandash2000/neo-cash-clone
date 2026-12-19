export type CampusScope = "semester" | "department" | "all";

export interface CampusPeer {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  department: string | null;
  semester: string | null;
  section: string | null;
  studentId: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface MyCampusMeta {
  department: string | null;
  semester: string | null;
  section: string | null;
}

function norm(val: string | null | undefined): string {
  return (val ?? "").trim().toLowerCase();
}

export function filterPeersByScope(
  peers: CampusPeer[],
  myMeta: MyCampusMeta,
  scope: CampusScope,
  searchQuery: string,
): CampusPeer[] {
  const q = norm(searchQuery);
  const myDept = norm(myMeta.department);
  const mySem = norm(myMeta.semester);

  return peers.filter((peer) => {
    if (scope === "semester") {
      if (mySem && norm(peer.semester) !== mySem) return false;
      if (myDept && norm(peer.department) !== myDept) return false;
    } else if (scope === "department") {
      if (myDept && norm(peer.department) !== myDept) return false;
    }

    if (!q) return true;
    const haystack = [peer.fullName, peer.department, peer.semester, peer.section, peer.studentId]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function sortPeersForMessenger(
  peers: CampusPeer[],
  onlineIds: ReadonlySet<string>,
): CampusPeer[] {
  return [...peers].sort((a, b) => {
    if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
    const aTime = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
    const bTime = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
    if (aTime !== bTime) return bTime - aTime;
    const aOnline = onlineIds.has(a.id) ? 1 : 0;
    const bOnline = onlineIds.has(b.id) ? 1 : 0;
    if (aOnline !== bOnline) return bOnline - aOnline;
    return a.fullName.localeCompare(b.fullName);
  });
}
