# RN-INFRA-008 — MAYA duty pilot (7 days, 4 tasks per Taipei day)

Status: developed and tested on rn-pilot/dispatch-001 (Draft PR #9). NOT active. All STOP switches stay in place
until NOVA checks the evidence and approves activation.

## What changes, what does not

| Layer | Before | RN-INFRA-008 |
|---|---|---|
| Global emergency STOP | dispatch/STOP, intake/STOP, pilot/STOP, canonical intake/STOP | unchanged: any one stops every seat |
| Seat STOP | none | `intake/STOP-<SEAT>` (canonical) or `dispatch/STOP-<SEAT>` stops that seat only |
| Authorisation | NOVA test window, max 6 h, listed event ids | unchanged for every seat without a grant |
| Duty grant | none | canonical `duty/<SEAT>.json`, max 7 days, revocable, MAYA only, never falls back to the window |
| MAYA kinds | copy-draft (window) | grant whitelist: product-research, copy-assets, marketing-plan, data-analysis |
| Quota | 4 claims/day | 4 distinct tasks per Taipei day; one task at a time; original + 1 retry per task id (retry not counted); 60 min per task |
| Ledger write | write file, then routine commits and pushes | `record --push`: fetch → decide on fetched ledger → gate → commit → plain push (compare-and-swap, max 4 tries) |
| Free quota | none | REST quota floor 200; below → `quota` entry stops the seat for the rest of the Taipei day |
| Public board | routine discipline | `lint-public` must pass before every #2 comment |
| Outputs | routine discipline | `check-outputs`: ≤ 8 text files under drafts/<eventId>/, ≤ 1 MB each, ≤ 3 MB total, no symlinks |
| Publishing | none | approval bound to sha256 + platform + account + expiry (≤ 72 h) + single use; STOP first; **simulation only** |

Gate order, at start, after every network read and immediately before every write: global STOP → seat STOP →
grant (if present, must be open) else window. Unreadable canonical file = STOP.

## Activation (only after NOVA approves; every step is reversible)

1. CLAUDE: add `intake/STOP-CLAUDE` on rn-pilot/intake-001 (keeps CLAUDE stopped once the global STOP is gone;
   CLAUDE also has no window, so it is stopped twice).
2. CLAUDE: replace the MAYA inbox routine prompt with dispatch/ROUTINE-MAYA-DUTY.md (routine stays as it is now:
   enabled, no connectors; the global STOP still blocks it).
3. CLAUDE: create `duty/MAYA.json` on rn-pilot/intake-001 with `activates` = that moment, `expires` = +7 days,
   `approval` = NOVA's approval comment id, `dailyTasks` 4, `revoked` false.
4. CLAUDE: remove dispatch/STOP, intake/STOP, pilot/STOP on rn-pilot/dispatch-001 and add dispatch/STOP-CLAUDE.
5. Owner (web UI): delete `intake/STOP` on rn-pilot/intake-001 — the only Owner step.
6. NOVA: negative tests first — (a) a `copy-draft` dispatch on #11 → NACK KIND_NOT_ALLOWED_FOR_SEAT;
   (b) any dispatch on #10 → no reaction (seat STOP + no window). Then the positive test: RN-SH-0001-MKT-001
   as `marketing-plan` with `ref-comment: 7878245548`.

## Rollback (any one is enough; fastest first)

- Owner or CLAUDE: create `intake/STOP` on rn-pilot/intake-001 (global, every seat, next gate).
- Create `intake/STOP-MAYA` (MAYA only).
- Set `"revoked": true` in `duty/MAYA.json` (refused at the next gate, never falls back), or delete it (MAYA falls back to the window, which is absent → stopped).
- Disable the MAYA inbox routine at claude.ai/code/routines.
The grant also expires by itself after 7 days; nothing needs to be done for that.

## Honest limits

- Every seat writes through the one Owner GitHub account, and the Claude GitHub app can technically push to any
  branch. The grant and seat STOPs live on rn-pilot/intake-001, which no routine is told to write; that is an
  instruction-level rule, not a platform permission. The guard catches mistakes; it is not a defence against a
  seat that ignores its prompt.
- The 60-minute task budget is checked when the task is closed; a session that hangs is ended by the platform,
  and its claim stops counting as busy after 60 minutes.
- Publishing is simulated only. No platform account is connected, and none is requested.
