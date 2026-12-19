export const MAX_CHAT_IMAGE_INPUT_BYTES = 3 * 1024 * 1024; // 3 MB strict input limit
export const TARGET_CHAT_IMAGE_BYTES = 500 * 1024; // 0.5 MB compressed target

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function validateChatImageFile(file: {
  size: number;
  type: string;
}): { ok: true } | { ok: false; error: string } {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { ok: false, error: "Only JPG, PNG, or WebP images are allowed." };
  }
  if (file.size <= 0) {
    return { ok: false, error: "Selected image file is empty." };
  }
  if (file.size > MAX_CHAT_IMAGE_INPUT_BYTES) {
    return { ok: false, error: "Image must be 3 MB or smaller." };
  }
  return { ok: true };
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDim: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: maxDim, height: maxDim };
  const largest = Math.max(width, height);
  if (largest <= maxDim) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxDim / largest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

export interface CompressedChatImage {
  base64: string;
  mimeType: "image/webp" | "image/jpeg";
  sizeBytes: number;
  originalSizeBytes: number;
  previewUrl: string;
  fileName: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Could not encode compressed image."));
    reader.readAsDataURL(blob);
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: "image/webp" | "image/jpeg",
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, quality));
}

/**
 * Compresses any accepted image (<= 3 MB) down to <= 0.5 MB (500 KB)
 * using progressive quality and dimension scaling on an offscreen canvas.
 */
export async function compressChatImageToHalfMb(file: File): Promise<CompressedChatImage> {
  const check = validateChatImageFile(file);
  if (!check.ok) throw new Error(check.error);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const maxDims = [1600, 1280, 1024, 800, 640];
    const qualities = [0.82, 0.7, 0.58, 0.46, 0.34];

    let bestBlob: Blob | null = null;
    let bestMime: "image/webp" | "image/jpeg" = "image/jpeg";

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser canvas is unavailable for image compression.");

    for (const maxDim of maxDims) {
      const { width, height } = computeScaledDimensions(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        maxDim,
      );
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualities) {
        let blob = await canvasToBlob(canvas, "image/webp", quality);
        let mime: "image/webp" | "image/jpeg" = "image/webp";
        if (!blob || blob.type !== "image/webp") {
          blob = await canvasToBlob(canvas, "image/jpeg", quality);
          mime = "image/jpeg";
        }
        if (!blob) continue;
        if (!bestBlob || blob.size < bestBlob.size) {
          bestBlob = blob;
          bestMime = mime;
        }
        if (blob.size <= TARGET_CHAT_IMAGE_BYTES) {
          const base64 = await blobToBase64(blob);
          return {
            base64,
            mimeType: mime,
            sizeBytes: blob.size,
            originalSizeBytes: file.size,
            previewUrl: URL.createObjectURL(blob),
            fileName: file.name,
          };
        }
      }
    }

    if (!bestBlob || bestBlob.size > 550 * 1024) {
      throw new Error("Could not compress this image under 0.5 MB. Try a smaller photo.");
    }

    const base64 = await blobToBase64(bestBlob);
    return {
      base64,
      mimeType: bestMime,
      sizeBytes: bestBlob.size,
      originalSizeBytes: file.size,
      previewUrl: URL.createObjectURL(bestBlob),
      fileName: file.name,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
