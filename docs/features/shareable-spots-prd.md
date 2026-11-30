# Shareable spots and logo previews

A seller can send a brand a link to the specific space they discussed. A brand can open it on a phone, check the cost and display commitment, try its artwork on the object, and continue to the existing deposit flow.

## Buyer experience

- The homepage, canonical auction page, and legacy laptop URL resolve a single positive public spot number against the actual auction. A missing or invalid number leaves the ordinary auction usable.
- A placement detail shows the spot number and name, opening floor, current minimum, and seller-promised display duration. Older listings without a known promise say so. Closing time is a separate concept.
- Every spot has a preview entry point, including closed auctions and spots that cannot accept another bid. Copying the link shares only the canonical public auction path and spot number.
- The buyer selects a local PNG, JPEG, WebP or SVG up to 2 MB. A preview shows that logo on the selected laptop region or anchored model surface. A legacy model without coordinates explains the missing placement. Preview artwork stays on the device until the buyer submits the bid form.
- Continuing to bid selects the same spot and carries the artwork into the usual deposit form. Existing payment availability and minimum bid rules apply. Closing the preview restores the auction.

## Seller experience and measures

The management page lists opens, try-ons and confirmed deposits for each spot, including zeroes. An open is a visit to the placement detail. A try-on is a successfully rendered preview. Count each of those once per browser tab session, auction, spot and event type. These counts approximate interest. A confirmed deposit counts one verified payment record, including a later refund. An abandoned checkout counts zero. The measures are per spot across all channels, so deposits may exist without a tracked open.

## Release acceptance

Check direct, copied and legacy links, reload and history navigation, actual placement rendering, artwork validation, unknown duration, disabled bidding, owner-only counts and payment replay. Exercise desktop and mobile with a local database and sanitized fixtures. Verify the photo renderer with the photo feature during integration.
