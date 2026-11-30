"use client";

import { fitWithin, FULL_MAX_EDGE, FULL_QUALITY, THUMB_MAX_EDGE, THUMB_QUALITY, type PhotoMime } from "./paths";

/**
 * On-device compression (FR-FOOD-4): decode with EXIF orientation applied, draw to a canvas (which drops all
 * metadata, including GPS location), encode WebP at ≤ 1600 px plus a ≤ 320 px thumbnail. Browsers that
 * cannot encode WebP (older Safari) get JPEG.
 */
export type CompressedPhoto = { full: Blob; thumb: Blob; width: number; height: number; mime: PhotoMime };

type Source = { image: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: Blob): Promise<Source> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Fall through to <img>, which also applies EXIF orientation in current browsers.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function encode(src: Source, size: { width: number; height: number }, mime: string, quality: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src.image, 0, 0, size.width, size.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the photo"))), mime, quality),
  );
}

export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  const src = await decode(file);
  try {
    const fullSize = fitWithin(src.width, src.height, FULL_MAX_EDGE);
    const thumbSize = fitWithin(src.width, src.height, THUMB_MAX_EDGE);
    let mime: PhotoMime = "image/webp";
    let full = await encode(src, fullSize, mime, FULL_QUALITY);
    if (full.type !== "image/webp") {
      mime = "image/jpeg";
      full = await encode(src, fullSize, mime, FULL_QUALITY);
    }
    const thumb = await encode(src, thumbSize, mime, THUMB_QUALITY);
    return { full, thumb, width: fullSize.width, height: fullSize.height, mime };
  } finally {
    src.close();
  }
}
