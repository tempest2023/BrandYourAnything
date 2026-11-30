# Winner fulfillment technical design

## Identity and winner selection

Use the service-side Supabase Auth getUser check for each bearer token. Compare only its confirmed email to the private ledger bidder email, case-insensitively. Keep email confirmation enabled in Auth, as in the checked-in configuration. Seller access compares the verified user ID or the existing full/legacy manager-key hashes against the current campaign. The browser sends credentials in headers. The server supplies the identity arguments to service-role-only SQL functions.

Find the ledger bid matching the spot's closing amount on the same auction and spot. Accepted bids increase strictly by the configured minimum. Exclude payments recorded as lost or refunded. A historical ledger winner can proceed with unknown payment amounts. No public response contains an email, private file, recovery credential, or payment identifier.

## Persistence and transitions

Add independent dev/prod delivery tables keyed to the winning bid with cascading deletion. Store two size-limited, normalized WebP images in Postgres bytea columns. This keeps the proof and its status change in the same transaction. Private list responses select only metadata. A separate authenticated media request retrieves one image at a time. RLS is enabled and browser roles have no table or function grants.

The list query returns only eligible winners after closure and each caller's role. A write locks the auction against concurrent closure/ownership changes, then creates or locks the winning bid's delivery record. All writes verify the expected revision and stage. Buyer artwork submission, seller approval, seller photo submission and buyer receipt increment the revision. A retry after a lost response reloads authoritative state. File MIME, decoded format, pixel count and input/output byte limits are checked server-side. Re-encode uploads to remove metadata.

## Application integration

Use a client component under /[slug]/delivery with a server-only route under /api/auctions/[slug]/delivery. Render the private workspace after authentication, respond with private no-store headers, and provide a safe return path through sign-in. Keep the public close notice and seller dashboard as the two entry points. Share the runtime automatic-refund configuration from the server layout for client copy. Existing checkout and refund processing remain independent of delivery.

## Verification and rollout

Apply the additive 2026112903 migration before serving this version. Verify local PostgREST grants and both namespaces. Use isolated random fixture IDs, a genuine local Auth session, real DB/API calls and two browser contexts on port 4313. Exercise deadline/manual close, legacy amounts, sibling-spot isolation, file validation, stale revision approval and terminal state. Capture sanitized screenshots and remove fixtures. No Stripe credentials are needed for this suite.

On a fresh local stack, run `supabase start` from this checkout, then `npm run test:delivery-e2e`. On an existing stack, apply the migration first. The test starts a production build on loopback port 4313, creates temporary confirmed test users, settles synthetic deposits through the local SQL settlement function and removes its auction and users in a finally block. Set `DELIVERY_SCREENSHOTS` to an output directory to capture the seller and buyer views. The checkout-disclosure checks use a dummy key and a local refund-status response. They never submit a Stripe Checkout.
