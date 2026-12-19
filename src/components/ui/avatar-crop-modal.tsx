/**
 * Interactive circular avatar cropper modal (zero external dependencies).
 * Supports pointer/touch pan, wheel zoom, slider zoom, and 512x512 WebP/JPEG export.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, RotateCcw, X, Check } from "lucide-react";
import { clampCropOffset, computeBaseScale, computeCropSourceRect } from "@/lib/avatar-crop";

interface AvatarCropModalProps {
  imageSrc: string;
  fileName: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}

const VIEWPORT_SIZE = 280;
const OUTPUT_SIZE = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

export function AvatarCropModal({ imageSrc, fileName, onCancel, onConfirm }: AvatarCropModalProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
    setZoom(nextZoom);
    if (naturalSize) {
      setOffset((prev) =>
        clampCropOffset(
          prev.x,
          prev.y,
          naturalSize.width,
          naturalSize.height,
          VIEWPORT_SIZE,
          nextZoom,
        ),
      );
    }
  };

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !naturalSize || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    setOffset(
      clampCropOffset(
        drag.originX + dx,
        drag.originY + dy,
        naturalSize.width,
        naturalSize.height,
        VIEWPORT_SIZE,
        zoom,
      ),
    );
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.12 : -0.12;
    applyZoom(zoom + delta);
  };

  const handleSave = () => {
    const img = imgRef.current;
    if (!img || !naturalSize || saving) return;

    setSaving(true);
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setSaving(false);
        setError("Could not initialize image cropper.");
        return;
      }

      const { sx, sy, sWidth, sHeight } = computeCropSourceRect(
        naturalSize.width,
        naturalSize.height,
        VIEWPORT_SIZE,
        zoom,
        offset.x,
        offset.y,
      );

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

      const baseName = fileName.replace(/\.[^/.]+$/, "") || "avatar";
      const finalize = (blob: Blob | null, type: "image/webp" | "image/jpeg", ext: string) => {
        if (!blob) {
          setSaving(false);
          setError("Could not export cropped photo. Try another image.");
          return;
        }
        const croppedFile = new File([blob], `${baseName}-cropped.${ext}`, { type });
        setSaving(false);
        onConfirm(croppedFile);
      };

      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob) {
            finalize(webpBlob, "image/webp", "webp");
          } else {
            canvas.toBlob((jpegBlob) => finalize(jpegBlob, "image/jpeg", "jpg"), "image/jpeg", 0.9);
          }
        },
        "image/webp",
        0.9,
      );
    } catch {
      setSaving(false);
      setError("Could not crop this image. Please try another photo.");
    }
  };

  const baseScale = naturalSize
    ? computeBaseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE)
    : 1;
  const displayWidth = naturalSize ? naturalSize.width * baseScale * zoom : VIEWPORT_SIZE;
  const displayHeight = naturalSize ? naturalSize.height * baseScale * zoom : VIEWPORT_SIZE;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop profile picture"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(17, 14, 12, 0.72)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "360px",
          background: "var(--ms-surface, #FFFFFF)",
          color: "var(--ms-text-main, #241A14)",
          borderRadius: "20px",
          border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.35)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "16px 18px",
            borderBottom: "1px solid var(--ms-border, rgba(196, 154, 108, 0.25))",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 800 }}>Crop Profile Photo</h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.75rem", color: "var(--ms-text-muted, #66564A)" }}>
              Drag to reposition and zoom to fit
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close cropper"
            style={{
              background: "transparent",
              border: "none",
              color: "var(--ms-text-muted, #66564A)",
              cursor: "pointer",
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              display: "grid",
              placeItems: "center",
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Crop viewport */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "20px 18px 14px",
            gap: "16px",
          }}
        >
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{
              position: "relative",
              width: VIEWPORT_SIZE,
              height: VIEWPORT_SIZE,
              borderRadius: "16px",
              overflow: "hidden",
              background: "#1A1614",
              touchAction: "none",
              cursor: dragging ? "grabbing" : "grab",
              userSelect: "none",
            }}
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Crop preview"
              draggable={false}
              onLoad={(event) => {
                const target = event.currentTarget;
                setNaturalSize({
                  width: target.naturalWidth,
                  height: target.naturalHeight,
                });
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: displayWidth,
                height: displayHeight,
                maxWidth: "none",
                maxHeight: "none",
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                pointerEvents: "none",
              }}
            />

            {/* Circular preview cutout overlay */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                borderRadius: "50%",
                border: "2px solid rgba(255, 255, 255, 0.92)",
                boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.56)",
                pointerEvents: "none",
              }}
            />
          </div>

          {/* Zoom controls */}
          <div
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => applyZoom(zoom - 0.2)}
              disabled={zoom <= MIN_ZOOM}
              style={{
                width: "30px",
                height: "30px",
                borderRadius: "8px",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                background: "transparent",
                color: "var(--ms-text-main, #241A14)",
                display: "grid",
                placeItems: "center",
                cursor: zoom <= MIN_ZOOM ? "not-allowed" : "pointer",
                opacity: zoom <= MIN_ZOOM ? 0.45 : 1,
              }}
            >
              <Minus size={14} />
            </button>

            <input
              type="range"
              aria-label="Zoom level"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.05}
              value={zoom}
              onChange={(event) => applyZoom(Number(event.target.value))}
              style={{ flex: 1, accentColor: "var(--theme-color-900, #D35400)" }}
            />

            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => applyZoom(zoom + 0.2)}
              disabled={zoom >= MAX_ZOOM}
              style={{
                width: "30px",
                height: "30px",
                borderRadius: "8px",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                background: "transparent",
                color: "var(--ms-text-main, #241A14)",
                display: "grid",
                placeItems: "center",
                cursor: zoom >= MAX_ZOOM ? "not-allowed" : "pointer",
                opacity: zoom >= MAX_ZOOM ? 0.45 : 1,
              }}
            >
              <Plus size={14} />
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="Reset crop"
              aria-label="Reset crop"
              style={{
                width: "30px",
                height: "30px",
                borderRadius: "8px",
                border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.35))",
                background: "transparent",
                color: "var(--ms-text-muted, #66564A)",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
              }}
            >
              <RotateCcw size={14} />
            </button>
          </div>

          {error && (
            <div style={{ width: "100%", fontSize: "0.78rem", color: "#B91C1C", fontWeight: 600 }}>
              {error}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: "10px",
            padding: "12px 18px 18px",
            borderTop: "1px solid var(--ms-border, rgba(196, 154, 108, 0.2))",
          }}
        >
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            style={{
              padding: "9px 14px",
              borderRadius: "10px",
              border: "1px solid var(--ms-border, rgba(196, 154, 108, 0.4))",
              background: "transparent",
              color: "var(--ms-text-main, #241A14)",
              fontSize: "0.84rem",
              fontWeight: 700,
              cursor: saving ? "not-allowed" : "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!naturalSize || saving}
            style={{
              padding: "9px 16px",
              borderRadius: "10px",
              border: "none",
              background: "var(--theme-color-900, #D35400)",
              color: "#FFFFFF",
              fontSize: "0.84rem",
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              cursor: !naturalSize || saving ? "not-allowed" : "pointer",
              opacity: !naturalSize || saving ? 0.6 : 1,
            }}
          >
            <Check size={15} /> {saving ? "Saving..." : "Save & Upload"}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
