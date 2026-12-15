import { describe, it, expect } from "vitest";
import { cn } from "../src/lib/utils";

describe("utils cn()", () => {
  it("merges basic class names", () => {
    expect(cn("foo", "bar")).toBe("foo bar");
  });

  it("handles conditional classes", () => {
    const isTrue = true;
    const isFalse = false;
    expect(cn("foo", isTrue && "bar", isFalse && "baz")).toBe("foo bar");
  });

  it("merges tailwind classes using tailwind-merge", () => {
    // text-red-500 should override text-blue-500
    expect(cn("text-blue-500", "text-red-500")).toBe("text-red-500");
  });

  it("handles arrays and objects", () => {
    expect(cn(["foo", "bar"], { baz: true, qux: false })).toBe("foo bar baz");
  });
});
