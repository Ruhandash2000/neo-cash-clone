/**
 * Pure geometry helpers for interactive square/circular avatar cropping.
 */

export function computeBaseScale(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): number {
  const minSide = Math.min(naturalWidth, naturalHeight);
  if (!Number.isFinite(minSide) || minSide <= 0 || !Number.isFinite(viewportSize) || viewportSize <= 0) {
    return 1;
  }
  return viewportSize / minSide;
}

export function clampCropOffset(
  offsetX: number,
  offsetY: number,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
  zoom: number,
): { x: number; y: number } {
  const safeZoom = Math.max(1, zoom);
  const baseScale = computeBaseScale(naturalWidth, naturalHeight, viewportSize);
  const scaledW = naturalWidth * baseScale * safeZoom;
  const scaledH = naturalHeight * baseScale * safeZoom;
  const maxX = Math.max(0, (scaledW - viewportSize) / 2);
  const maxY = Math.max(0, (scaledH - viewportSize) / 2);

  return {
    x: Math.min(maxX, Math.max(-maxX, offsetX)) || 0,
    y: Math.min(maxY, Math.max(-maxY, offsetY)) || 0,
  };
}

export function computeCropSourceRect(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
  zoom: number,
  offsetX: number,
  offsetY: number,
): { sx: number; sy: number; sWidth: number; sHeight: number } {
  const safeZoom = Math.max(1, zoom);
  const baseScale = computeBaseScale(naturalWidth, naturalHeight, viewportSize);
  const totalScale = baseScale * safeZoom;
  const clamped = clampCropOffset(offsetX, offsetY, naturalWidth, naturalHeight, viewportSize, safeZoom);

  const sWidth = viewportSize / totalScale;
  const sHeight = viewportSize / totalScale;
  const sx = (naturalWidth - sWidth) / 2 - clamped.x / totalScale;
  const sy = (naturalHeight - sHeight) / 2 - clamped.y / totalScale;

  return {
    sx: Math.max(0, Math.min(naturalWidth - sWidth, sx)),
    sy: Math.max(0, Math.min(naturalHeight - sHeight, sy)),
    sWidth,
    sHeight,
  };
}
