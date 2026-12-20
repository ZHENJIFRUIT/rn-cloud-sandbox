# RN OWNER CENTER V1.0 — hosting and access proposal (NOT deployed; Owner decides)

Checked against official documentation on 2026-12-20. "Verified" = stated in the linked official page.
"Unverified" = not confirmed in official docs; must be checked before relying on it. No option below has been
set up, and none needs a payment unless noted.

## Facts that constrain every option

- **Private data**: there is no approved, authenticated server-side path to private business data. Until there is,
  RN SELECT counts and revenue stay 未連接 in every option. No private data is ever served from a public URL.
- **Scheduled refresh needs `main`**: scheduled workflows run only on the default branch, at most every 5 minutes,
  and can be delayed or dropped under load (verified: [Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)).
  `main` is locked, so a periodic server-side snapshot from GitHub Actions is not available today.
- **Browser live mode** (built in): the page reads the public repo directly. Unauthenticated REST calls are limited to
  60 per hour per IP (verified: [Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)).
  One refresh is about 10 calls, so about 6 refreshes per hour per network. Works with the Mac off.
  Cross-origin browser access: the API answers with `Access-Control-Allow-Origin: *` (seen in the official docs'
  example responses and confirmed in practice by the local live-mode test; the github.com CORS page itself was
  not found, so treat the documentation part as partially verified).

## Options

| | A. Local preview only (now) | B. GitHub Pages, public, live mode | C. Cloudflare Pages + Cloudflare Access | D. Private GitHub Pages |
|---|---|---|---|---|
| Who can open it | the Mac only (127.0.0.1) | anyone with the URL | only listed e-mail identities | people with repo read access |
| Mac off | no | **yes** | **yes** | yes |
| Data | live or snapshot | live from browser (public technical status only) | live; later a protected server-side private adapter is possible | live |
| Refresh | manual | manual, ~6/hour/IP | manual; server-side later | manual |
| Cost | NT$0 | NT$0 — Pages is free for public repos on GitHub Free (verified: [GitHub Pages plans](https://docs.github.com/get-started/learning-about-github/githubs-products)) | NT$0 within limits: Zero Trust free tier up to 50 users (verified: [Zero Trust pricing](https://www.cloudflare.com/plans/sase-zero-trust/)); static Pages requests free, 500 builds/month (verified: [Pages limits](https://developers.cloudflare.com/pages/platform/limits/)). **Unverified**: community reports say a payment card may be required at sign-up even on the free plan | **Paid**: needs GitHub Enterprise Cloud (verified: [privately published sites](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites)) — excluded |
| New permissions | none | Owner enables Pages on this repo: Settings → Pages → Deploy from a branch → `rn-pilot/office-002`, folder `/ (root)` (verified: [publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)) | new Cloudflare account; GitHub connection or manual upload; Access policy with the Owner's e-mail | — |
| Main risk | not usable on iPhone | the page is public (the same data is already public in this repo); the branch root is served, so every file on the branch is reachable (it is already public) | new vendor and account; free-tier terms and card requirement to confirm first | cost |

Unverified for B until it is enabled: that GitHub Pages serves `.mjs` files with a JavaScript MIME type (module
scripts require it) and that the default Jekyll build passes the files through unchanged (a `.nojekyll` file avoids
the Jekyll step; the official docs describe it). Both must be checked on the first published URL.

## Recommendation

1. **Now: B**, if the Owner accepts a public URL that shows only what this public repo already shows. Zero cost, no
   token anywhere, works with the Mac off, live status on demand. Private fields stay 未連接.
2. **Later, for private RN SELECT and revenue data: C**, as a separate approval: confirm the free-tier/card terms,
   put Access in front of the site, and add a server-side adapter that holds a read-only, fine-grained token for
   the private data. The token never reaches the browser and access control is not done by the UI.
3. D is excluded (paid). A periodic snapshot (scheduled Actions) needs a controlled `main` change: separate approval.

Nothing in this document has been enabled. Enabling any option is an Owner action after NOVA's review.
