"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PhotoStage } from "@/app/photo-stage";
import { MIN_BID_AMOUNT_USD, MAX_BID_AMOUNT_USD } from "@/lib/bid-limits";
import {
  generateManagerRecoveryCode,
  getOrCreateManagerKey,
  rememberManagedAuction,
} from "@/lib/managed-auctions";
import {
  PHOTO_TYPES,
  PHOTO_FILE_LIMIT,
  PHOTO_PIXEL_LIMIT,
  RESERVED_PHOTO_ADDRESSES,
  isPhotoRect,
  overlaps,
  photoDimensions,
  roundCoordinate,
  type PhotoRect,
} from "@/lib/photo-placement";
import { preparePublishAttempt, type PublishAttempt } from "@/lib/publish-attempt";
import { getSupabaseBrowser, isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { MAX_SURFACE_SPOTS } from "@/lib/surface-spots";
import styles from "./photo.module.css";

type Placement = { name: string; price: string; photoRect: PhotoRect };
type Photo = { file: File; url: string };

const coordinateLabels = { x: "Left", y: "Top", width: "Width", height: "Height" } as const;
const publishErrors: Record<string, string> = {
  slug_taken: "That address is taken. Choose another auction address.",
  request_conflict: "The auction details changed during publication. Check the address and try again.",
  rate_limited: "You have reached the publication limit. Try again later.",
  invalid_request: "Check the image, placement details and auction address, then try again.",
  authentication_required: "Your sign-in expired. Sign in again before publishing.",
};

export function PhotoAuctionForm() {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [loadingPhoto, setLoadingPhoto] = useState(false);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState("");
  const [unsavedCode, setUnsavedCode] = useState("");
  const attempt = useRef<PublishAttempt | null>(null);
  const managerCode = useRef("");
  const uploadVersion = useRef(0);
  const selectedPlacement = placements[selected];
  const invalidIndex = placements.findIndex(
    (spot, index) =>
      !isPhotoRect(spot.photoRect) ||
      placements.slice(0, index).some((other) => overlaps(other.photoRect, spot.photoRect)) ||
      spot.name.trim().length < 2 ||
      !/^\d+(\.\d{1,2})?$/.test(spot.price) ||
      Number(spot.price) < MIN_BID_AMOUNT_USD ||
      Number(spot.price) > MAX_BID_AMOUNT_USD,
  );
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url);
    },
    [photo],
  );

  async function choosePhoto(file: File) {
    const version = ++uploadVersion.current;
    setLoadingPhoto(true);
    setError("");
    let url = "";
    try {
      if (!PHOTO_TYPES.includes(file.type) || !file.size || file.size > PHOTO_FILE_LIMIT) throw new Error();
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (image.naturalWidth * image.naturalHeight > PHOTO_PIXEL_LIMIT) throw new Error();
      if (version !== uploadVersion.current) return;
      setPhoto({ file, url });
      url = "";
      setPlacements([]);
      setSelected(0);
    } catch {
      if (version === uploadVersion.current)
        setError("Choose a readable JPG, PNG or WebP photograph up to 4 MB and 50 megapixels.");
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (version === uploadVersion.current) setLoadingPhoto(false);
    }
  }

  function add(rect: PhotoRect) {
    if (placements.length >= MAX_SURFACE_SPOTS) return setError("All 20 placements are in use.");
    if (!isPhotoRect(rect)) return setError("Draw a rectangle at least 1% of the photo in each direction.");
    if (placements.some((spot) => overlaps(spot.photoRect, rect)))
      return setError("That area overlaps another placement.");
    setError("");
    setPlacements([
      ...placements,
      { name: `Placement ${placements.length + 1}`, price: "50", photoRect: rect },
    ]);
    setSelected(placements.length);
  }

  function addFromKeyboard() {
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) {
        const rect = { x: x / 10, y: y / 10, width: 0.1, height: 0.1 };
        if (!placements.some((spot) => overlaps(spot.photoRect, rect))) return add(rect);
      }
    }
    setError("Draw a smaller rectangle in a free area, or resize an existing placement.");
  }

  function edit(update: Partial<Placement>) {
    setError("");
    setPlacements(placements.map((spot, index) => (index === selected ? { ...spot, ...update } : spot)));
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!photo || !placements.length || invalidIndex >= 0 || publishing || loadingPhoto) return;
    const fields = new FormData(event.currentTarget);
    setPublishing(true);
    setError("");
    try {
      const objectName = String(fields.get("objectName")).trim();
      const title = String(fields.get("title")).trim();
      const slug = String(fields.get("slug")).trim();
      if (RESERVED_PHOTO_ADDRESSES.includes(slug))
        throw new Error("That address is reserved. Choose another auction address.");
      const listingDays = Number(fields.get("listingDays"));
      fields.delete("listingDays");
      fields.set("assetType", "photo");
      fields.set("assetName", objectName);
      fields.set("tagline", `Sponsor a placement on ${objectName}.`);
      fields.set("photo", photo.file);
      const layout = placements.map((spot, index) => ({
        id: index + 1,
        size: "M",
        name: spot.name.trim(),
        openingBidCents: Math.round(Number(spot.price) * 100),
        dimensions: photoDimensions(spot.photoRect),
        photoRect: spot.photoRect,
      }));
      fields.set("layoutCount", String(layout.length));
      fields.set("spotLayout", JSON.stringify(layout));
      fields.set("goalCents", String(layout.reduce((total, spot) => total + spot.openingBidCents, 0)));
      const floor = String(Math.min(...layout.map((spot) => spot.openingBidCents)));
      for (const key of ["smallOpeningBidCents", "mediumOpeningBidCents", "largeOpeningBidCents"])
        fields.set(key, floor);
      fields.set("minIncrementCents", "1000");

      const auth = isSupabaseBrowserConfigured() ? await getSupabaseBrowser().auth.getSession() : null;
      if (auth?.error) throw new Error("Your account session could not be loaded. Try again.");
      const session = auth?.data.session;
      if (!session && !managerCode.current) {
        try {
          managerCode.current = getOrCreateManagerKey();
        } catch {
          managerCode.current = generateManagerRecoveryCode();
        }
      }
      const headers: Record<string, string> = session
        ? { Authorization: `Bearer ${session.access_token}` }
        : { "X-Auction-Manager-Key": managerCode.current };
      attempt.current = await preparePublishAttempt(
        fields,
        session?.user.id ?? managerCode.current,
        listingDays,
        attempt.current,
      );
      fields.set("auctionClosesAt", attempt.current.closesAt);
      fields.set("idempotencyKey", attempt.current.idempotencyKey);
      const response = await fetch("/api/auctions", { method: "POST", headers, body: fields });
      const payload = await response.json();
      if (!response.ok || !payload.location)
        throw new Error(
          publishErrors[payload.errorCode] ?? "Publication failed. Your photo and layout are ready to retry.",
        );
      if (!session) {
        try {
          rememberManagedAuction({ slug, title, recoveryCode: managerCode.current });
        } catch {
          setUnsavedCode(managerCode.current);
        }
      }
      setPublished(payload.location);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Publication failed. Try again.");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <main className={styles.page}>
      <nav>
        <Link href="/" className={styles.wordmark}>
          Brand Anything
        </Link>
        <Link href="/sell">All selling options</Link>
      </nav>
      {published ? (
        <section className={styles.success}>
          <h1>Your auction is live.</h1>
          <p>Connect your Stripe account in Manage to accept paid bids.</p>
          {unsavedCode && (
            <p role="alert">
              Save this recovery code to manage the listing <code>{unsavedCode}</code>
            </p>
          )}
          <Link className={styles.primary} href={published}>
            View public auction →
          </Link>{" "}
          <Link href="/manage">Manage auction</Link>
        </section>
      ) : (
        <form onSubmit={publish}>
          <header>
            <h1>Sell space on your object.</h1>
            <p>Upload one photo and mark the areas a sponsor can claim.</p>
          </header>
          <fieldset disabled={publishing} className={styles.columns}>
            <div className={styles.canvasPanel}>
              <h2>Object photo</h2>
              <label className={styles.upload}>
                {photo ? "Replace photograph" : "Choose a photograph"}
                <input
                  type="file"
                  accept={PHOTO_TYPES.join(",")}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void choosePhoto(file);
                    event.target.value = "";
                  }}
                />
              </label>
              <small>
                {photo ? "Replacing the photo clears its placements." : "JPG, PNG or WebP · up to 4 MB"}
              </small>
              {photo && (
                <>
                  <PhotoStage
                    src={photo.url}
                    label="Object being listed"
                    spots={placements.map((s, i) => ({ ...s, id: i + 1 }))}
                    selectedId={selected + 1}
                    onSelect={(id) => setSelected(id - 1)}
                    onDraw={add}
                  />
                  <p>Drag across the photo to draw a placement, or add one and set its coordinates below.</p>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={addFromKeyboard}
                    disabled={placements.length >= MAX_SURFACE_SPOTS}
                  >
                    Add placement
                  </button>
                </>
              )}
              {!!placements.length && (
                <section className={styles.editor}>
                  <div className={styles.chips} aria-label="Placements">
                    {placements.map((s, i) => (
                      <button
                        type="button"
                        key={i}
                        aria-pressed={selected === i}
                        onClick={() => setSelected(i)}
                      >
                        Spot {i + 1}
                      </button>
                    ))}
                  </div>
                  <div className={styles.pair}>
                    <label>
                      Placement name
                      <input
                        maxLength={80}
                        value={selectedPlacement.name}
                        onChange={(e) => edit({ name: e.target.value })}
                      />
                    </label>
                    <label>
                      Opening bid (USD)
                      <input
                        type="number"
                        min={MIN_BID_AMOUNT_USD}
                        max={MAX_BID_AMOUNT_USD}
                        step=".01"
                        value={selectedPlacement.price}
                        onChange={(e) => edit({ price: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className={styles.coords}>
                    {(Object.keys(coordinateLabels) as (keyof PhotoRect)[]).map((key) => (
                      <label key={key}>
                        {coordinateLabels[key]} (%)
                        <input
                          type="number"
                          step=".01"
                          min={key === "x" || key === "y" ? 0 : 1}
                          max={100}
                          value={+(selectedPlacement.photoRect[key] * 100).toFixed(2)}
                          onChange={(e) =>
                            edit({
                              photoRect: {
                                ...selectedPlacement.photoRect,
                                [key]: roundCoordinate(Number(e.target.value) / 100),
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={styles.remove}
                    onClick={() => {
                      setPlacements(placements.filter((_, i) => i !== selected));
                      setSelected(Math.max(0, selected - 1));
                      setError("");
                    }}
                  >
                    Remove placement
                  </button>
                  {invalidIndex >= 0 && (
                    <p role="alert">
                      Check spot {invalidIndex + 1}. Enter a name, a valid price and a separate rectangle
                      inside the photo.
                    </p>
                  )}
                </section>
              )}
            </div>
            <div className={styles.listing}>
              <h2>Auction details</h2>
              <label>
                Object name
                <input
                  name="objectName"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="My touring bicycle"
                />
              </label>
              <label>
                Auction title
                <input
                  name="title"
                  required
                  minLength={3}
                  maxLength={80}
                  placeholder="Sponsor my summer tour"
                />
              </label>
              <label>
                Auction address
                <input
                  name="slug"
                  required
                  minLength={3}
                  maxLength={48}
                  pattern="[a-z0-9][a-z0-9_\-]{2,47}"
                  placeholder="summer-tour"
                />
              </label>
              <label>
                Where will it be seen?
                <textarea
                  name="story"
                  required
                  minLength={20}
                  maxLength={1200}
                  placeholder="Describe where and how often the object will be visible."
                />
              </label>
              <div className={styles.pair}>
                <label>
                  Bidding period
                  <select name="listingDays" defaultValue={14}>
                    {[7, 14, 21, 30].map((n) => (
                      <option key={n} value={n}>
                        {n} days
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Display duration
                  <select name="displayMonths" defaultValue={12}>
                    {[6, 12, 24].map((n) => (
                      <option key={n} value={n}>
                        {n} months
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                Buyers pay a 20% deposit. Connect Stripe in Manage after publication to accept bids.
              </small>
              <button
                className={styles.primary}
                disabled={!photo || loadingPhoto || !placements.length || invalidIndex >= 0 || publishing}
              >
                {publishing ? "Publishing…" : "Publish auction"}
              </button>
            </div>
          </fieldset>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
        </form>
      )}
    </main>
  );
}
