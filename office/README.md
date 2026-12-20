# RN OWNER CENTER V1.0 (RN-OFFICE-002) — development build, read-only

Mobile-first (iPhone) Traditional Chinese status page for the Owner: Home / Team / Projects / Revenue.
Spec: `office/RN-OFFICE-002-PLAN.md`. **Not deployed.** Nothing here posts, approves, spends, writes STOP or runs a task.

## What it shows and where it comes from

| View | Content | Source (read-only GET, public sandbox repo) |
|---|---|---|
| Home | global STOP, Owner approvals (structured `RN-APPROVAL` lines only), next steps, team summary, per-source status | everything below |
| Team | per seat: work state, STOP (separate), authorisation (separate), last activity + identity, how the seat is woken | board #2, `[RN-INBOX]` issues, ledger, STOP/grant trees |
| Projects | tasks by project, exact ids (`RN-SH-0001-MKT-001`, `D-YYYYMMDD-NNN`), retries as attempts; RN SELECT counts | ledger + dispatches + board receipts; RN SELECT counts **not connected** |
| Revenue | clicks, eligible orders, approved commission, settlement, currency, data time | **not connected** (private data path not approved) |

Sources: issue #2 comments (receipts), `[RN-INBOX] <SEAT>` issue comments (dispatches), `dispatch/ledger.json` on
`rn-pilot/dispatch-001` (what the guard wrote), the git trees of `rn-pilot/intake-001` and `rn-pilot/dispatch-001`
(STOP files) and `duty/<SEAT>.json` grants. Each source is fetched on its own; a failed source shows as unavailable
and the fields that depend on it show 未知. Local branch copies are never used as current state.

Rules (tested in `test/office.test.mjs`):
- STOP wins over any grant; revoked / expired / not-yet-active / malformed grants never authorise; an unreadable
  source makes STOP or authorisation 未知, never 無 STOP / 已授權.
- Work state: ledger first. A dispatch with no ledger record is 待接單 only inside the guard's 30-minute window,
  then 未知. Claimed for more than 60 minutes → 未知. A public DONE without a ledger `done` is flagged, not trusted.
- Event-woken seats are never shown as offline for lack of a heartbeat.
- 未連接 / 未知 is never rendered as 0. Targets are labelled as targets.
- Approvals: only `RN-APPROVAL | <id> | REQUESTED|APPROVED|DENIED|WITHDRAWN | <SEAT>` lines from the Owner account
  count. With no such line ever, the page says 「未驗證」, not 「沒有待批准」.
- The snapshot holds structured fields only (no comment text) and must pass `assertPublicSafe` (no shop/affiliate
  terms, private repo name, tokens, emails, phone numbers, or links outside this public repo).
- Times are shown in Asia/Taipei. Data older than 15 minutes, or loaded while offline, is labelled 過期 / 離線.

## Run it locally (preview)

```sh
node --test test/office.test.mjs                         # unit + regression tests
node office/collect.mjs --fixture office/fixtures/test-sources.mjs --out office/app/snapshot.json   # TEST data
#   or real public data (read-only; token optional, server-side only):
GITHUB_TOKEN=$(gh auth token) node office/collect.mjs --out office/app/snapshot.json --summary
node office/scripts/serve.mjs                             # http://127.0.0.1:8787/office/app/
node office/scripts/browser-check.mjs /tmp/rnoc-shots     # simulated iPhone viewport + offline reload (Chrome)
```

Without `snapshot.json` the page reads GitHub directly from the browser (no token; GitHub allows 60 requests per hour
per IP, one refresh costs about 10). `office/app/snapshot.json` is git-ignored.

`browser-check.mjs` is a **simulation** (desktop Chrome with 390×844 iPhone emulation): it is not iPhone acceptance.

## Owner iPhone verification (only after a deployment is approved and done)

1. Open the approved URL in Safari on the iPhone. Check the green bar 「資料更新於 …」 shows a Taipei time within minutes.
2. Tap 首頁 / 團隊 / 專案 / 收益 at the bottom: each opens, nothing is cut off at the sides or hidden by the home bar.
3. 團隊: MAYA shows the grant period that matches the board; CLAUDE shows 角色 STOP.
4. 收益: every value says 未連接 (no 0).
5. Share → 加入主畫面. Open it from the home screen icon: it opens full screen with the same data.
6. Turn on Airplane Mode, open the icon again: the page opens and shows the yellow 「離線：顯示上次資料」 bar.
7. Turn Airplane Mode off and tap 重新整理: the bar turns green again.
Report any step that fails, with a screenshot, on the board.
