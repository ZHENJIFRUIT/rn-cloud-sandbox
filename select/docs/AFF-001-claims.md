# RN-SELECT-AFF-001 — claims for independent review

Merchant name and domains are replaced by placeholders (public engine rule): M = the marketplace, `R` = its TW short-link
host, `P` = its TW product host. Raw evidence (unredacted) is in the private asset repository, select/evidence/.

| # | Claim | CLAUDE verdict | Evidence / reasoning |
|---|---|---|---|
| 1 | A tracking link can be built without the API: `https://R/an_redir?origin_link=<encoded product URL>&affiliate_id=<id>&sub_id=<5 slots>` | PASS | Built with select/scripts/afflink.mjs; standard query syntax (`&` separators, no stray `?&` as in the SG/PH examples), `origin_link` percent-encoded once. |
| 2 | The generated link advertises the same product and shop as the official short link | PASS (advertised web fallback only) | Official link: HTTP 301 → `P/opaanlp/344083598/9526185616`. Generated link: HTTP 200 app-open landing page whose web fallback `httpUrl` is the same path. The tool does not run the app-opening flow or follow the fallback. |
| 2b | Opening the generated link actually lands on that product (browser and app path) | BLOCKED | Not executed by CLAUDE; covered by the Owner's phone check below. |
| 3 | The affiliate id is the account's own, not the guide's example | PASS | Read from two official short links of this account (12/17 and 12/25 batches): both redirect with `utm_source=an_16333680018` and `mmp_pid=an_16333680018`; the guide's example id is 14354840000. The generated link's fallback carries the same `utm_source` and `mmp_pid`. |
| 4 | The sub id is carried | PASS (redirect level only) | Generated fallback has `utm_content=rnselect-aff001-20261225-claude-t1`, `utm_medium=affiliates`, and M issued `uls_trackid` and `utm_term`. This proves the parameters survive the redirect, not that M's reports count the click. |
| 5 | M's back-office click report records the test | BLOCKED | The report is behind the account login; neither CLAUDE nor CODEX may log in. Needs one manual click by the Owner and a report check (steps below). |
| 6 | Applies to an ordinary TW affiliate account | BLOCKED (unconfirmed) | Official guides found only for SG, MY (updated 11 Sep 2026, titled "[Network] …") and PH. Their generic section names no partner type; one section is "for Product Feed partners". No TW page found. The TW host accepted the format and issued tracking ids, which is consistent with support but is not a statement of eligibility. |
| 7 | Attribution difference | OPEN | Official links carry a link-specific `utm_campaign=id_…`; the generated link has `utm_campaign=-`. Whether reports group or attribute the click differently is unknown until the report check. |
| 8 | Risk: misattribution / hijacking | Low, conditional on the trusted id | The tool refuses any affiliate id other than `policy.affiliateId` in the private policy (set to the id read in claim 3), and only builds links to product URLs on M's own hosts. It never rewrites other people's links, never sets cookies, and is not wired into the storefront. Storefront links unchanged. If the trusted id itself were wrong, attribution would go elsewhere, so it was taken from the account's own official links. |
| 9 | Request volume | Minimal | Official links: 2 single non-following requests; generated link: 2 single requests. No browser clicks, no purchases. |

Owner check (one time, about 2 minutes; check the report the next day, because click reports may lag):
The test link above (Sub_id `…-claude-t1`) already received two inspection requests, so it cannot isolate a human click.
The Owner uses a fresh link whose Sub_id has never been requested by any tool:
`https://R/an_redir?origin_link=https%3A%2F%2FP%2Fproduct%2F344083598%2F9526185616&affiliate_id=16333680018&sub_id=rnselect-aff001-20261226-owner-t2`
1. On a phone, open that fresh link once (exact link is in the board report) and note whether it opens the app or the browser and whether the pet-feeder product page appears. Do not buy.
2. Next day, in the affiliate back office open the click report for the date of the click, and search Sub_id `rnselect-aff001-20261226-owner-t2` (exact value).
3. Report: did the product page appear (claim 2b), and is there a row for that exact Sub_id (claim 5)? A screenshot of just that row is enough; no income figures.
