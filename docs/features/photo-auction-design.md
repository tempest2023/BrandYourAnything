# Photo auction technical design

## Creation and coordinates

Link the existing seller entry to a dedicated App Router form at /sell/photo. Track the selected File and a local preview in memory. Place rectangle overlays in the same relatively positioned element as the uncropped image. Convert pointer coordinates to fractions of its measured width and height, ordering both corners and clamping to [0,1]. A numeric editor provides an equivalent keyboard path. Store x, y, width and height to four decimal places. Reject positive-area overlaps, allowing shared edges.

## Publication

Submit multipart FormData to POST /api/auctions with assetType=photo, one photo file, displayMonths and the normal spotLayout entries extended with photoRect. Each submitted entry carries the same 1-based position used by the bidding API. Validate names, price limits, image decode, layout geometry and display months server-side. Accept single-frame JPG, PNG and WebP images up to 4 MiB and 50 megapixels. Decode with Sharp, apply camera orientation, strip metadata and store a proportional WebP up to 2560 pixels on its longest edge. Use the existing immutable photo storage path and signed URL generation. Use the existing owner credential, publication fingerprint, transaction, canonical spot rows and manager recovery mechanism.

Extend the dev and prod asset constraints to permit photo rows with empty model fields. Preserve the existing model rules. The transaction stores the typed display commitment in publish_parameters and the normalized layout in spot_layout. No rewrite of historical rows is required. Public snapshots expose displayMonths for photo auctions and join each rectangle to its spot by numeric position.

## Public view and integration

Both public route aliases send photo auctions through the existing generic auction component. Render image overlays with percentage geometry and use its existing spot selection, bid form, status and polling. The photo page initializes the bid form from a valid numeric ?spot= parameter. The companion sharing feature opens the preview for the same public id and consumes campaign.photoUrl, spot.photoRect and campaign.displayMonths. A missing image should leave the spot list usable.

## Verification

Use a loopback Next.js server on 4311, local Supabase Storage, an isolated campaign and a local payment fixture. Exercise actual browser creation and a second browser session for bidding. Verify stored rows, retry behavior, failure responses and a legacy listing. Capture screenshots using synthetic seller/bidder identities and a CC0 coffee photograph and locally generated bidder artwork.
