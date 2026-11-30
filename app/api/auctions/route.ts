import sharp from "sharp";
import { PHOTO_PIXEL_LIMIT } from "@/lib/photo-placement";
import { createHash } from "node:crypto";

import type { AuctionPublishErrorCode } from "@/lib/auction-api-errors";
import { getBrandModelMimeType } from "@/lib/brand-model";
import { getAuctionMediaBucket, getBrandModelBucket } from "@/lib/database-names";
import { createAuction, getAuctionSnapshot } from "@/lib/campaign-auction-repository";
import { AuctionValidationError, parseAuctionForm } from "@/lib/auction-validation";
import { normalizeModelClaimInput, verifyModelUploadClaim } from "@/lib/model-upload-claim";
import { getPublishingOwnerCredential, PublishingAuthenticationError } from "@/lib/publishing-auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase-admin";

export const runtime = "nodejs";

const EXTENSIONS_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function errorResponse(errorCode: AuctionPublishErrorCode, status: number, headers?: HeadersInit) {
  return Response.json({ errorCode }, { status, headers });
}

async function uploadPhoto(photo: File, slug: string, idempotencyKey: string) {
  const supabase = getSupabaseAdmin();
  const bytes = Buffer.from(await photo.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const path = `${slug}/${idempotencyKey}-${digest}.${EXTENSIONS_BY_TYPE[photo.type]}`;
  const { error } = await supabase.storage.from(getAuctionMediaBucket()).upload(path, bytes, {
    cacheControl: "3600",
    contentType: photo.type,
    upsert: false,
  });

  if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  return path;
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return errorResponse("publish_unavailable", 503);
  }

  let photoStoragePath: string | null = null;

  try {
    const owner = await getPublishingOwnerCredential(request);
    const formData = await request.formData();
    formData.set("ownerName", owner.ownerName);
    formData.set("ownerEmail", owner.ownerEmail);
    const input = parseAuctionForm(formData);
    if (input.assetType === "anything" && !input.presetModelId) {
      const claimInput = normalizeModelClaimInput({
        path: input.modelStoragePath!,
        fileName: input.modelFileName!,
        size: input.modelFileSize!,
      });
      if (!verifyModelUploadClaim(claimInput, input.modelUploadClaim!)) {
        throw new AuctionValidationError("This model upload ticket is invalid or expired. Upload the model again.");
      }
      const { data: modelInfo, error: modelError } = await getSupabaseAdmin().storage
        .from(getBrandModelBucket())
        .info(input.modelStoragePath!);
      if (modelError || !modelInfo) {
        throw new AuctionValidationError("The uploaded 3D model could not be found. Upload it again before publishing.");
      }
      const expectedModelMime = getBrandModelMimeType(input.modelFileName!);
      const storedModelMime = modelInfo.contentType?.split(";", 1)[0]?.toLowerCase();
      if (modelInfo.size !== input.modelFileSize
        || (storedModelMime && storedModelMime !== expectedModelMime && storedModelMime !== "application/octet-stream")) {
        throw new AuctionValidationError("The uploaded 3D model does not match its upload ticket. Upload it again.");
      }
    }
    if (input.photo) {
      let photo = input.photo;
      if (input.assetType === "photo") {
        // Decode the actual format, honor camera orientation and discard private EXIF metadata.
        try {
          const image = sharp(Buffer.from(await photo.arrayBuffer()), { limitInputPixels: PHOTO_PIXEL_LIMIT });
          const metadata = await image.metadata();
          if (photo.type !== `image/${metadata.format}` || (metadata.pages ?? 1) !== 1) throw new Error();
          const bytes = await image.autoOrient().resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true }).webp().toBuffer();
          photo = new File([new Uint8Array(bytes)], "object.webp", { type: "image/webp" });
        } catch {
          throw new AuctionValidationError("Choose a readable still photograph.");
        }
      }
      photoStoragePath = await uploadPhoto(photo, input.slug, input.idempotencyKey);
    }

    const result = await createAuction({
      slug: input.slug,
      ownerName: input.ownerName,
      ownerEmail: input.ownerEmail,
      title: input.title,
      tagline: input.tagline,
      story: input.story,
      objectName: input.objectName,
      goalCents: input.goalCents,
      auctionClosesAt: input.auctionClosesAt,
      photoStoragePath,
      smallOpeningBidCents: input.smallOpeningBidCents,
      mediumOpeningBidCents: input.mediumOpeningBidCents,
      largeOpeningBidCents: input.largeOpeningBidCents,
      minIncrementCents: input.minIncrementCents,
      spotLayout: input.spotLayout,
      assetType: input.assetType,
      ...(input.displayMonths ? { displayMonths: input.displayMonths } : {}),
      assetName: input.assetName,
      modelStoragePath: input.modelStoragePath,
      modelFileName: input.modelFileName,
      idempotencyKey: input.idempotencyKey,
      ownerUserId: owner.ownerUserId,
      managerKeyHash: owner.managerKeyHash,
    });

    if (!result.accepted) {
      const status = result.reason === "rate_limited" ? 429 : 409;
      const errorCode: AuctionPublishErrorCode = result.reason === "slug_taken"
        ? "slug_taken"
        : result.reason === "rate_limited"
          ? "rate_limited"
          : "request_conflict";
      return Response.json({ errorCode, result }, { status });
    }

    if (!result.auctionId) throw new Error("The database accepted the campaign without an id.");
    const snapshot = await getAuctionSnapshot(result.slug).catch((error) => {
      console.error("Campaign was created but its first snapshot could not be loaded", error);
      return null;
    });

    return Response.json(
      { result, snapshot, location: `/${result.slug}` },
      { status: result.reason === "created" ? 201 : 200 },
    );
  } catch (error) {
    // A lost RPC response cannot prove rollback. The content-addressed photo
    // may already belong to a published auction (including a concurrent retry).
    // Keep it; orphan cleanup must check references independently of this request.
    if (error instanceof PublishingAuthenticationError) {
      return errorResponse(
        error.status === 401 ? "authentication_required" : "authentication_forbidden",
        error.status,
        error.status === 401 ? { "WWW-Authenticate": "Bearer" } : undefined,
      );
    }
    if (error instanceof AuctionValidationError) {
      return errorResponse("invalid_request", 400);
    }
    console.error("Failed to create auction", error);
    return errorResponse("publish_failed", 500);
  }
}
