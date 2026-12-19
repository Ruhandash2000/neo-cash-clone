/**
 * Zero-dependency FLIP-animated leaderboard component.
 * Smoothly glides rows upward/downward when rankings change in real time.
 */

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatTaka } from "@/components/design-system/tokens";

export interface LeaderboardEntry {
  id: string;
  name: string;
  points: number;
  amount: number;
  isCurrentUser?: boolean;
}

export function sortLeaderboardEntries(
  entries: LeaderboardEntry[],
): Array<LeaderboardEntry & { rank: number }> {
  return [...entries]
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.amount !== a.amount) return b.amount - a.amount;
      const aMe = a.isCurrentUser ? 1 : 0;
      const bMe = b.isCurrentUser ? 1 : 0;
      if (bMe !== aMe) return bMe - aMe;
      return a.name.localeCompare(b.name);
    })
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

function getRankBadge(rank: number) {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `#${rank}`;
}

export function AnimatedLeaderboard({
  entries,
  title = "Department Top Contributors",
  badgeText,
}: {
  entries: LeaderboardEntry[];
  title?: string;
  badgeText?: string;
}) {
  const sorted = useMemo(() => sortLeaderboardEntries(entries), [entries]);
  const signature = sorted.map((e) => `${e.id}:${e.rank}:${e.points}`).join("|");

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const prevRanksRef = useRef<Map<string, number>>(new Map());
  const clearTimerRef = useRef<number | null>(null);
  const [rankDelta, setRankDelta] = useState<Record<string, number>>({});

  useLayoutEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const nextTops = new Map<string, number>();
    const nextRanks = new Map<string, number>();
    const deltas: Record<string, number> = {};
    const animTargets: Array<{ el: HTMLDivElement; deltaY: number }> = [];

    for (const entry of sorted) {
      const el = rowRefs.current.get(entry.id);
      if (!el) continue;

      const newTop = el.getBoundingClientRect().top;
      const prevTop = prevTopsRef.current.get(entry.id);
      const prevRank = prevRanksRef.current.get(entry.id);

      nextTops.set(entry.id, newTop);
      nextRanks.set(entry.id, entry.rank);

      if (prevRank !== undefined && prevRank !== entry.rank) {
        deltas[entry.id] = prevRank - entry.rank; // positive = moved up
      }

      if (!prefersReducedMotion && prevTop !== undefined) {
        const deltaY = prevTop - newTop;
        if (Math.abs(deltaY) > 1) {
          el.style.transition = "none";
          el.style.transform = `translateY(${deltaY}px)`;
          el.style.zIndex = deltaY > 0 ? "10" : "1";
          animTargets.push({ el, deltaY });
        }
      }
    }

    if (animTargets.length > 0) {
      // Force layout reflow so the inverted transform commits before animating to 0.
      void animTargets[0]?.el.offsetHeight;
      const raf = window.requestAnimationFrame(() => {
        for (const { el } of animTargets) {
          el.style.transition =
            "transform 650ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 650ms ease, background-color 450ms ease";
          el.style.transform = "translateY(0)";
        }
      });

      const resetZ = window.setTimeout(() => {
        for (const { el } of animTargets) {
          el.style.zIndex = "";
        }
      }, 700);

      prevTopsRef.current = nextTops;
      prevRanksRef.current = nextRanks;

      if (Object.keys(deltas).length > 0) {
        setRankDelta(deltas);
        if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = window.setTimeout(() => setRankDelta({}), 2600);
      }

      return () => {
        window.cancelAnimationFrame(raf);
        window.clearTimeout(resetZ);
      };
    }

    prevTopsRef.current = nextTops;
    prevRanksRef.current = nextRanks;

    if (Object.keys(deltas).length > 0) {
      setRankDelta(deltas);
      if (clearTimerRef.current !== null) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => setRankDelta({}), 2600);
    }

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return (
    <div
      style={{
        background: "#FFFFFF",
        border: "1px solid rgba(196, 154, 108, 0.3)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          marginBottom: "14px",
        }}
      >
        <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "#241A14" }}>
          {title}
        </h3>

        {badgeText && (
          <span
            style={{
              fontSize: "0.75rem",
              background: "var(--theme-color-50)",
              color: "var(--theme-color-900)",
              padding: "3px 10px",
              borderRadius: "999px",
              fontWeight: 700,
              border: "1px solid rgba(211, 84, 0, 0.3)",
            }}
          >
            {badgeText}
          </span>
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "10px", position: "relative" }}>
        {sorted.map((entry) => {
          const delta = rankDelta[entry.id] ?? 0;
          const isRising = delta > 0;
          const isFalling = delta < 0;

          return (
            <div
              key={entry.id}
              ref={(node) => {
                if (node) rowRefs.current.set(entry.id, node);
                else rowRefs.current.delete(entry.id);
              }}
              style={{
                position: "relative",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 14px",
                background: isRising
                  ? "rgba(16, 185, 129, 0.08)"
                  : entry.isCurrentUser
                    ? "var(--theme-color-50)"
                    : "var(--theme-color-50)",
                borderRadius: "10px",
                border: isRising
                  ? "1.5px solid #059669"
                  : entry.isCurrentUser
                    ? "1.5px solid var(--theme-color-900)"
                    : "1px solid rgba(196, 154, 108, 0.2)",
                boxShadow: isRising
                  ? "0 8px 22px rgba(5, 150, 105, 0.16)"
                  : entry.isCurrentUser
                    ? "0 4px 12px rgba(211, 84, 0, 0.08)"
                    : "none",
                willChange: "transform",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span
                  style={{
                    fontSize: entry.rank <= 3 ? "1.15rem" : "0.9rem",
                    fontWeight: 800,
                    color: "#66564A",
                    minWidth: "24px",
                    textAlign: "center",
                  }}
                >
                  {getRankBadge(entry.rank)}
                </span>

                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <h5
                      style={{
                        margin: 0,
                        fontSize: "0.9rem",
                        fontWeight: 700,
                        color: "#241A14",
                      }}
                    >
                      {entry.name}
                    </h5>
                    {isRising && (
                      <span
                        style={{
                          fontSize: "0.7rem",
                          fontWeight: 800,
                          color: "#047857",
                          background: "rgba(16, 185, 129, 0.15)",
                          padding: "1px 6px",
                          borderRadius: "999px",
                        }}
                      >
                        ▲ +{delta}
                      </span>
                    )}
                    {isFalling && (
                      <span
                        style={{
                          fontSize: "0.7rem",
                          fontWeight: 800,
                          color: "#B45309",
                          background: "rgba(245, 158, 11, 0.16)",
                          padding: "1px 6px",
                          borderRadius: "999px",
                        }}
                      >
                        ▼ {delta}
                      </span>
                    )}
                  </div>

                  <span style={{ fontSize: "0.78rem", color: "#66564A" }}>
                    {formatTaka(entry.amount, false)} Total Donated
                  </span>
                </div>
              </div>

              <span
                style={{
                  fontWeight: 800,
                  color: "var(--theme-color-900)",
                  fontSize: "0.92rem",
                  whiteSpace: "nowrap",
                }}
              >
                {entry.points} Impact Pts
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
