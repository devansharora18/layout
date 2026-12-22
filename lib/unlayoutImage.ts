import { ANALYSIS_MAX_SIDE, MIN_IMAGE_SIDE, type RgbaImage } from "./unlayout";

export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const EXTENSION_RE = /\.(png|jpe?g|webp)$/i;

export interface DecodedScreenshot {
  /** Downscaled RGBA at analysis resolution (longest side ≤ ANALYSIS_MAX_SIDE). */
  image: RgbaImage;
  /** Original image dimensions, for the stats readout. */
  width: number;
  height: number;
}

/** Returns a user-facing error message, or null when the file is acceptable. */
export function validateScreenshotFile(file: File): string | null {
  const accepted = ACCEPTED_IMAGE_TYPES.includes(
    file.type as (typeof ACCEPTED_IMAGE_TYPES)[number]
  );
  const extensionOnly = file.type === "" && EXTENSION_RE.test(file.name);
  if (!accepted && !extensionOnly) {
    return "That file type isn't supported. Use a PNG, JPEG or WebP image.";
  }
  if (file.size === 0) {
    return "That file is empty. Pick a PNG, JPEG or WebP screenshot.";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "That image is larger than 10 MB. Crop or resize it, then try again.";
  }
  return null;
}

/** Decode a local image blob to RGBA, downscaled for analysis. Client-only. */
export async function decodeScreenshot(blob: Blob): Promise<DecodedScreenshot> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error("That image couldn't be decoded. Try exporting it as PNG, JPEG or WebP.");
  }

  const originalWidth = bitmap.width;
  const originalHeight = bitmap.height;

  if (originalWidth < MIN_IMAGE_SIDE || originalHeight < MIN_IMAGE_SIDE) {
    bitmap.close();
    throw new Error(
      `That image is too small to recover a layout from (minimum ${MIN_IMAGE_SIDE} × ${MIN_IMAGE_SIDE}).`
    );
  }

  const scale = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(originalWidth, originalHeight));
  const width = Math.max(1, Math.round(originalWidth * scale));
  const height = Math.max(1, Math.round(originalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error("This browser couldn't read the image. Try another browser.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, width, height);
  } catch {
    throw new Error("This browser blocked reading the image pixels. Try a local file.");
  }

  return {
    image: { width, height, data: imageData.data },
    width: originalWidth,
    height: originalHeight,
  };
}
