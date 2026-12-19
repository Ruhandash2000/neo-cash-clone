import { describe, expect, it } from "vitest";
import {
  sortLeaderboardEntries,
  type LeaderboardEntry,
} from "@/components/dashboard/animated-leaderboard";

describe("sortLeaderboardEntries", () => {
  it("places a student with 26 points at rank 1 above 25 and 12 point peers", () => {
    const entries: LeaderboardEntry[] = [
      { id: "peer-tanvir", name: "Tanvir Rahman", points: 25, amount: 2500 },
      { id: "peer-anika", name: "Anika Tabassum", points: 12, amount: 1200 },
      { id: "me", name: "Avisheak Dash (You)", points: 26, amount: 2600, isCurrentUser: true },
      { id: "peer-sajid", name: "Sajid Khan", points: 4, amount: 400 },
    ];

    const sorted = sortLeaderboardEntries(entries);
    expect(sorted.map((e) => [e.rank, e.id, e.points])).toEqual([
      [1, "me", 26],
      [2, "peer-tanvir", 25],
      [3, "peer-anika", 12],
      [4, "peer-sajid", 4],
    ]);
  });

  it("breaks ties by amount donated and then favors the current user", () => {
    const entries: LeaderboardEntry[] = [
      { id: "a", name: "Alpha", points: 10, amount: 1000 },
      { id: "b", name: "Beta", points: 10, amount: 1050 },
      { id: "me", name: "Me (You)", points: 10, amount: 1050, isCurrentUser: true },
    ];

    const sorted = sortLeaderboardEntries(entries);
    expect(sorted.map((e) => e.id)).toEqual(["me", "b", "a"]);
  });

  it("reorders cleanly when a lower-ranked donor overtakes rank 1", () => {
    const before = sortLeaderboardEntries([
      { id: "p1", name: "Tanvir Rahman", points: 25, amount: 2500 },
      { id: "me", name: "Avisheak Dash (You)", points: 16, amount: 1600, isCurrentUser: true },
    ]);
    expect(before[0]?.id).toBe("p1");

    const after = sortLeaderboardEntries([
      { id: "p1", name: "Tanvir Rahman", points: 25, amount: 2500 },
      { id: "me", name: "Avisheak Dash (You)", points: 26, amount: 2600, isCurrentUser: true },
    ]);
    expect(after[0]?.id).toBe("me");
    expect(after[0]?.rank).toBe(1);
    expect(after[1]?.id).toBe("p1");
    expect(after[1]?.rank).toBe(2);
  });
});
