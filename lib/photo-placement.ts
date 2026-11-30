export type PhotoRect = { x: number; y: number; width: number; height: number };

export const RESERVED_PHOTO_ADDRESSES = ["api", "auth", "create", "manage", "privacy", "sell", "terms"];
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
// Leave room for multipart fields below the serverless request body limit.
export const PHOTO_FILE_LIMIT = 4 * 1024 * 1024;
export const PHOTO_PIXEL_LIMIT = 50_000_000;

export function roundCoordinate(value: number) {
  return Math.round(value * 10_000) / 10_000;
}

export function isPhotoRect(value: unknown): value is PhotoRect {
  if (!value || typeof value !== "object") return false;
  const { x, y, width, height } = value as PhotoRect;
  return (
    [x, y, width, height].every((n) => Number.isFinite(n) && n >= 0 && n <= 1 && roundCoordinate(n) === n) &&
    width >= 0.01 &&
    height >= 0.01 &&
    roundCoordinate(x + width) <= 1 &&
    roundCoordinate(y + height) <= 1
  );
}

export function overlaps(a: PhotoRect, b: PhotoRect) {
  return (
    a.x < roundCoordinate(b.x + b.width) &&
    b.x < roundCoordinate(a.x + a.width) &&
    a.y < roundCoordinate(b.y + b.height) &&
    b.y < roundCoordinate(a.y + a.height)
  );
}

export function photoRectStyle(rect: PhotoRect) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}

export function photoDimensions(rect: PhotoRect) {
  return `${+(rect.width * 100).toFixed(2)}% × ${+(rect.height * 100).toFixed(2)}% of photo`;
}
