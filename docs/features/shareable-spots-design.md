# Shareable spot implementation

## Selection and rendering

Resolve the public query parameter against snapshot spot positions. Use native browser history for opening and dismissing the detail. Build the copied URL from the current origin and canonical auction slug with a fresh query string. Render an accessible native dialog on both auction components. Keep bid selection separate from inspection so closed and capped spots remain inspectable.

Use the laptop layout classes and stored model positions and normals for composition. Contain the decoded artwork within the placement. Use the existing model decal geometry, with texture and geometry disposal on change and unmount. Keep the file in component memory for handoff to the selected bid form. The preview does not write media to Storage. Expose the stored opening bid through the snapshot, and read the creation wizard's exact generated placement-term sentence for historic listings. Return an unknown duration when the seller supplied no recognized term.

## Data and authorization

A service-only event table in each database prefix references an existing spot and has a composite primary key of spot, event kind and random tab-session UUID. Use a slug/position lookup at insert time and atomic conflict handling. Reuse the session identifier through session storage on reload. Accept only opens and try-ons through the public route. Analytics delivery is best effort and must never gate bidding. No event stores a logo, email, IP address or user agent.

An owner-only GET checks the existing recovery-code or signed-in ownership credential before asking Postgres for per-position aggregates. Join existing confirmed payment records by auction and position and count each verified payment once, including accepted, paid and refund states. This reuses the payment confirmation trust boundary and includes historical deposits. Return aggregate numbers and public spot identifiers only. Compute aggregates in the database so pagination cannot truncate counts.

## Integration and verification

Use migration prefix 2026112902. Photo listings provide a normalized photoRect and structured displayMonths. Render the full image at its natural aspect ratio and position the artwork by percentage inside that same rectangle. Run the cross-feature acceptance case with SPOT_PHOTO=1 on a combined build. Test on loopback with the shared Supabase instance, unique fixture slugs and no external payment calls. Capture the public detail at desktop and mobile widths and the authorized seller view. Clean only records created by the test.
