import { describe, expect, it } from "vitest";
import { clampCropOffset, computeBaseScale, computeCropSourceRect } from "@/lib/avatar-crop";

describe("avatar crop geometry", () => {
  it("computes cover-fit base scale for landscape, portrait, and square images", () => {
    expect(computeBaseScale(1600, 900, 280)).toBeCloseTo(280 / 900);
    expect(computeBaseScale(900, 1600, 280)).toBeCloseTo(280 / 900);
    expect(computeBaseScale(500, 500, 280)).toBeCloseTo(280 / 500);
  });

  it("clamps pan offset to prevent exposing blank edges", () => {
    // At zoom 1, square image has zero slack
    expect(clampCropOffset(100, -100, 500, 500, 280, 1)).toEqual({ x: 0, y: 0 });

    // At zoom 2, square image has 280px slack -> max offset 140
    expect(clampCropOffset(250, -300, 500, 500, 280, 2)).toEqual({ x: 140, y: -140 });
    expect(clampCropOffset(50, -60, 500, 500, 280, 2)).toEqual({ x: 50, y: -60 });
  });

  it("computes centered and zoomed natural crop source rectangles", () => {
    // Centered landscape 1600x800 at zoom 1 -> center 800x800
    expect(computeCropSourceRect(1600, 800, 280, 1, 0, 0)).toEqual({
      sx: 400,
      sy: 0,
      sWidth: 800,
      sHeight: 800,
    });

    // Zoom 2 halves crop window to 400x400 centered at (600, 200)
    expect(computeCropSourceRect(1600, 800, 280, 2, 0, 0)).toEqual({
      sx: 600,
      sy: 200,
      sWidth: 400,
      sHeight: 400,
    });

    // Panning right (positive offset) shifts source window left
    const panned = computeCropSourceRect(1600, 800, 280, 2, 70, 0);
    expect(panned.sx).toBeCloseTo(500);
    expect(panned.sy).toBeCloseTo(200);
  });
});
