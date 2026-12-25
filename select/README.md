# RN SELECT｜RN 好物選集 — static store engine

V4 (2026-12-25): white / black / coral product wall — 4–7 per row on computers, 2 on phones, horizontal category bar on computers, swipeable category circles and a fixed bottom bar (首頁・分類・收藏・足跡) on phones; favourites and browsing history in the visitor's localStorage only; search page, 熱門推薦 (editorial), 新品上架, 優惠專區 (recorded offers only), 季節精選 (layout), 短影音, about / contact / privacy / disclosure pages. A mobile-first catalogue that sends shoppers to the merchant's own product
page through affiliate links. No cart, payment, account, stock, tracking, third-party script or external resource.

**This public branch holds the engine only.** No product, merchant name, merchant domain or affiliate link is
committed here; tests use 100 synthetic `TEST` products from a fictional merchant on a reserved example host.
The real catalogue and link policy live in the private asset repository (`select/` on branch `select/catalog-001`).

## Build

```sh
node select/build.mjs --catalog <dir> --check                       # validate (release rules), print a summary
node select/build.mjs --catalog <dir> --out <site> --mode preview   # internal preview: candidates as samples
node select/build.mjs --catalog <dir> --out <site> --mode release   # publishable folder (nothing is deployed)
node select/fixtures/make-demo.mjs <dir>                            # synthetic 100-product TEST catalogue
node select/scripts/serve.mjs <site> 8790                           # 127.0.0.1 preview server
node select/scripts/browser-check.mjs <shotsDir> http://127.0.0.1:8790/ --expect-live 100
```

`--base-path /sub/` (default `/`) is the folder the site is served from; the 404 page links from it because it
can be shown at any URL. All other pages use relative links.

Exit codes: 0 ok, 2 usage/read error, 7 catalogue invalid. On any error nothing is written and an earlier build in
`--out` stays as it was; `--out` must be empty or an earlier RN SELECT build.

Output: `index.html` (featured + all products, category chips, on-page search), `c/<category>.html`,
`p/<RS-id>.html` (media, highlights, buy button with the disclosure directly under it, sticky buy bar on phones),
`disclosure.html`, `404.html`, `robots.txt`, `static/` (stylesheet, script, icon — never catalogue media),
`build-manifest.json` (sha256 of every file).

## Catalogue directory

`policy.json` — `{ "schema": "rn-select-policy/1", "merchantName": "…", "hosts": ["…"] }`: the only hosts a link
may point to (exact match, https, no port, no credentials, canonical URL ≤ 300 chars).

`catalog.json` — `{ "schema": "rn-select-catalog/1", "updatedAt", "categories": [{ "id", "name" }], "products": [...] }`.

| field | rule |
|---|---|
| `id` | `RS-0001` … unique |
| `status` | `draft` (never shown) · `candidate` (preview only, no link) · `verified` (published) · `retired` (never shown) |
| `name` ≤ 40 · `tagline` ≤ 60 · `highlights` ≤ 5 × 40 · `priceNote` ≤ 30 | plain single-line text, no URLs |
| `category` | one of `categories[].id` |
| `type` | `traffic` / `conversion` / `revenue` (引流 / 成交 / 收益) — internal ordering aid, never shown to shoppers |
| `rank` | optional 0–9999, lower first (first four = 本週精選) |
| `image` | `{ src: "assets/x.jpg", alt, license: { basis: own/permitted/licensed, ref } }` — jpg/png/webp ≤ 1.5 MB |
| `video` | `{ src: "assets/x.mp4", poster?, license }` — mp4 ≤ 20 MB |
| `link` | `{ url }` passing the policy |
| `verified` | `{ by: OWNER/NOVA, at, checks: { link, spec, price, media } }` |

Release gate (fail closed): every `verified` product needs a link, a verification no older than 30 days and not in
the future, and all four checks `true`; otherwise the whole build fails. A release with no verified product fails.
Asset files must be regular files inside `assets/` (no symlinks) with the right file signature and size.

`layout.json` (optional, updated independently of the catalogue) —
`{ "schema": "rn-select-layout/1", "heroTitle"?, "heroSub"?, "recommend"?: [≤10 ids], "featured"?: [≤8 ids], "videos"?: [≤4 ids], "newCount"?: 0–12 }`.
Unknown ids fail the build; ids not listed in the current mode (draft/retired, or a candidate in a release) and
products without the needed image/video are left out and reported as `warnings`. Without a layout: recommend = first
8 products with images, featured = first 4, videos = products with a video, new arrivals = 6 latest `addedAt`.

Home page order: hero, category chips, search, 推薦好物 carousel (editorial, labelled 非銷量排行; auto-advances
only without reduced-motion, pause button, stops on any touch/hover/focus), 新品上架, 本週精選, 推薦影片 (placeholder
until a product with a rights-checked video is listed), 全部好物. While searching only the results grid shows.

Reserved market fields (`market` `TW`, `currency` `TWD`, `lang` `zh-Hant-TW` on products and policy): validated and
never shown; a release needs each product's market to equal the policy market (default `TW`). Nothing claims a
link works in any other market.

## Working with MAYA's selection (in parallel)

MAYA's duty output allows `.json`, so a dispatch can ask for `drafts/<event>/catalog-proposal.json` in this
format with every product as `draft` (a direction) or `candidate` (a specific product page). MAYA never sets
`verified`: Owner/NOVA verify link, spec, price and media rights, then move the entry into the private
`select/catalog.json`. `--check` reports exactly which rule each entry fails.

## Deployment (not done — Owner approval required)

The real catalogue is private, so the publishable folder must be built privately and then uploaded by the Owner.
Zero-cost options: (1) a separate public repository holding only the built folder, served by GitHub Pages;
(2) Cloudflare Pages direct upload (needs a Cloudflare account). Either is a new account/resource and needs Owner
approval. A published release build necessarily shows the verified products and their affiliate links — that is
the store; nothing else from the private repository is included.

## V3 boutique standard (Owner/NOVA 2026-12-21)

- Palette: forest `#163D35`, champagne `#E8D7AE`, warm ivory `#F7F5EF`, quality black `#242424` (contrast in `app/site.css`).
- Home order: brand band → lifestyle hero (headline, 探索今日好物) → categories + search → 推薦好物 carousel → 新品上架 →
  MAYA 本週精選 (optional `weeklyTheme`) → 推薦影片 → 全部好物. Phones: two-column cards; 3/4 columns on wider screens.
- Hero image: `layout.json` `heroImage` `{src, alt, license, ai?}` (asset checked like product media). `ai: true` is
  captioned 情境示意圖，非實際商品. Without one, a drawn brand scene that shows no product is used.
- Cards: image, short name, one selling point (`tagline`), price. `price` (whole TWD) is shown on live products only;
  candidates show 價格待核對. Other currencies are reserved and not shown.
- Badges only from data: 熱銷 needs `hot` `{by: OWNER|NOVA, at, basis}` no older than 30 days on a live product (basis
  stays internal); 新品 = added in the last 14 days; 示意圖 = `image.ai` (release refuses AI product images).
- Disclosure: no home banner; short note on each product section; the standard sentence
  「此為分潤連結，透過此連結購買，我們可能獲得佣金。」 directly under every buy button and on the sticky buy bar; full
  disclosure in every footer and on disclosure.html. Stricter market or platform rules take precedence.

## V4 data rules (added 2026-12-25)

- `price` needs `priceAt` (when it was read from the merchant); it is shown as "NT$x · M/D <merchant>標價" and hidden after 30 days.
- `offer` `{ by: OWNER/NOVA, at, until, text ≤ 20 }` is the only way into 優惠專區; shown only while running and ≤ 30 days old.
- `verified.by` may be `CLAUDE` only with `verified.ref` citing the evidence (e.g. the owner export sha256 and the link check); CODEX reviews.
- Category ids `all hot offers season new video` are reserved for engine collections; `category.icon` ∈ fashion beauty home pet tech warm kitchen care gift sport.
- Products without a rights-checked image show a drawn category tile labelled 非商品照片 — never a design mock-up or a copied merchant photo.
- `policy.contact` (optional, plain text) is shown on 聯絡我們. `layout.json` adds `heroEyebrow`, `seasonTitle`, `seasonal` (≤14).
- `node select/scripts/browser-check.mjs <shots> <url>` checks phone / tablet / computer sizes and the search, favourite and history flows.

## V4.2 — product desk, contact, analytics

- `select/scripts/product.mjs <catalogDir> <command>` adds, edits, categorises and lists/unlists products in the private
  catalog without touching the design. Every change is checked with the build's release rules and written only if the
  whole catalog still builds. New products start as `candidate` and appear on the site only after `verify`; changing a
  verified fact (name, price, link, …) clears the verification. Full command list in the file header.
- `select/scripts/scan-public.mjs <siteDir> --policy <policy.json> [--deny <file>]` is the pre-publish scan: allowed file
  types only, no key/token shapes, no e-mail but the public contact, no phone numbers, no external host but the policy
  link hosts and (if on) Cloudflare Web Analytics, no denied word (e.g. the private export's column names).
- `policy.contact`: an e-mail address is shown as a mailto link in every footer, 關於我們 and 聯絡我們.
- `policy.analytics`: the Cloudflare beacon is loaded once per page in the dashboard's module-script form.
  `browser-check.mjs --analytics` checks one beacon per page and that the beacon reports were accepted; `--contact <e-mail>`
  checks the footer link.
- Publish order: desk change → `build.mjs --mode release --base-path /rn-select/` → `scan-public.mjs` → local
  `browser-check.mjs` → copy to the public site repository → live `browser-check.mjs`.
