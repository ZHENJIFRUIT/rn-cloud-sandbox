# RN-SELECT-IMAGE-001 — product photo acceptance

**Do not mark the image remediation complete or deploy its release candidate until both gates pass.
The existing emergency safety-hold and release validation remain unchanged.** This procedure is an
additional mandatory gate for photo remediation, not a permission to deploy, scrape, contact vendors,
or release an unrelated change.

1. For each live SKU, request or receive a merchant's original product photo and explicit permission
   covering public RN SELECT website display (or an independently verified own/licensed actual
   product photo). Affiliate URLs alone are not proof of photo rights. Do not use category illustrations,
   AI images, watermarked screenshots or an image of a different variant as an actual product photo.
   No automated extraction from a marketplace. An authorized reviewer checks identity, origin,
   scope, expiry, and evidence contents. Record proof privately; do not publish source material
   or private communications. Where a right expires or is revoked, remove the affected asset.
2. Put the verified image in the private catalogue assets directory, set `image.ai: false`,
   and set `image.license.basis` to permitted/own/licensed and its ref to the private proof path.
   Keep at least one original main photo per live SKU. Record `photo-evidence.json` in the private
   catalogue, never the public repository/output. Example **format only** (not an authorization):

   ```json
   {
     "schema": "rn-select-photo-evidence/1",
     "records": [{
       "id": "RS-0001",
       "origin": "merchant-original",
       "source": "Merchant / authorized material identifier",
       "allowedOn": "rn-select-public-website",
       "skuMatched": true,
       "ai": false,
       "reviewedBy": "OWNER",
       "reviewedAt": "2026-12-30T00:00:00Z",
       "imageSha256": "REPLACE_WITH_ACTUAL_SHA256",
       "proofPath": "evidence/photo-rights/rs-0001.pdf",
       "proofSha256": "REPLACE_WITH_ACTUAL_SHA256"
     }]
   }
   ```
   If permission expires, set `validUntil` to its actual ISO UTC expiry. Use origin
   `own-original` / `licensed-original` only with the corresponding license basis.
   Hash the final exact asset and proof files, then review. If resized, review and hash the final file.
3. Run `node select/scripts/photo-audit.mjs PRIVATE_CATALOG` (exit 0, ready = total required).
   This machine check binds assertions to concrete bytes; it cannot establish the truth of the
   assertions, actual authorization, or real-world product identity. Reviewer inspection is required.
4. Build from that exact private catalog commit and engine commit. Keep normal validation and
   public scan. Serve the resulting folder locally and run:
   `node select/scripts/browser-check.mjs SCREENSHOTS http://127.0.0.1:8790/ CHROME --expect-main-images N --q MATCH`
   where N is the audited live count and MATCH is a real matching search term. Supply existing contact
   and analytics flags where appropriate. Verify every card in the all-products search and every
   detail image at 390x844 and 1280x900: actual loaded same-origin raster, nonempty alt, matching
   card/detail image, nonzero dimensions, no page overflow, no console errors. Review screenshots;
   test actual iPhone Safari and desktop browser as separate acceptance if available. A simulated
   Chromium viewport does not prove real-device Safari behavior.
5. CODEX independent review, scoped deployment authorization, approved build provenance and Pages
   success, then repeat the device checks on the final public URL and confirm the live count.
   Report the exact engine/catalog/deploy commits, review result, counts and evidence locations.
   Never report PASS if authorization/identity, the image gate, a viewport, or deployment is missing.
   Do not resolve this task with placeholders. The safety-held SKU must remain excluded.

Current baseline (2026-12-30): 14 live products, zero confirmed main images; blocked on real
photos and proof. Do not fabricate records or treat synthetic test data as photos.
