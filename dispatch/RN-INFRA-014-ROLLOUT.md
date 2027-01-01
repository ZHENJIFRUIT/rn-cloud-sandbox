# RN-INFRA-014 — standing CLAUDE duty: rollout

Owner RIVER approval: issue #2 comment 8277137436 (long-term revocable CLAUDE duty; remove the two CLAUDE seat STOPs
during controlled activation; keep global and seat emergency STOP and revocation).

## What changes (code)
- `dispatch/claude-standing.mjs`: approval 8277137436, whitelist `ack-smoke` + `dev-task`, exact dispatch scope,
  work branch `rn-pilot/claude-<eventId>`, PR base = existing `rn-pilot/*` branch except `rn-pilot/intake-001`,
  denied change paths (ledger, STOP files, `intake/`, `duty/`, `pilot/`, `.github/`).
- `dispatch/duty.mjs`: per-seat `STANDING` table (MAYA unchanged, CLAUDE added); claim records `base`; work-check
  returns `base` and `workBranch`.
- `dispatch/dispatch.mjs`: CLAUDE without a canonical grant fails closed (`NO_DUTY`) — an old NOVA window can no
  longer reopen CLAUDE once its seat STOPs are gone; new `check-dev-diff --base B`.
- `dispatch/ROUTINE-CLAUDE-DUTY.md` (new routine prompt) and `ROUTINE-CLAUDE-TOOLS.json` (tools, no web, no agent).
- Unchanged: global STOP, seat STOP order, grant fingerprint + generation binding, real session binding, dedupe,
  one task at a time, 4 tasks per Taipei day (CLAUDE: 20 from 2027-01-01), one retry, 60-minute task limit, public lint, MAYA's grant.

## Activation order (each step only after the previous one is verified)
1. CODEX review of the final SHA clean, CI green.
2. Integrate the reviewed SHA into `rn-pilot/dispatch-001` (pilot dispatcher, not main). Verify the live branch
   contains `claude-standing.mjs` and `authState` fails closed for CLAUDE.
3. Write the canonical grant `duty/CLAUDE.json` on `rn-pilot/intake-001`:
   `{"seat":"CLAUDE","approvedBy":"NOVA","approval":"8277137436","activates":"<UTC now>","expires":null,
     "kinds":["ack-smoke","dev-task"],"dailyTasks":4,"revoked":false,"mode":"standing","generation":"<openssl rand -hex 16>"}`
4. Replace the prompt and tools of routine `trig_01QBmFbjfUdaed88nWKfgzDS` with `ROUTINE-CLAUDE-DUTY.md` and
   `ROUTINE-CLAUDE-TOOLS.json`; read it back and compare.
5. Only now remove the two seat STOPs: `intake/STOP-CLAUDE` on `rn-pilot/intake-001` and `dispatch/STOP-CLAUDE` on
   `rn-pilot/dispatch-001`. The global `intake/STOP` mechanism stays.
6. Minimal claim test: an `ack-smoke` dispatch on #10 → ACK, tests, DONE on #2, ledger claim/done with the real session.
7. Development acceptance: `dev-task` RN-INFRA-013 → new branch `rn-pilot/claude-<eventId>`, draft PR, `@codex review`.

## Revoke (any one is enough, effective on the next guard call)
- Create `intake/STOP-CLAUDE` on `rn-pilot/intake-001` (seat) or `intake/STOP` (all seats), or
- set `"revoked": true` in `duty/CLAUDE.json`, or delete it (CLAUDE then fails closed; no window fallback).
Reissue only with a fresh `generation`; an old claim cannot continue under a new generation.

## 2027-01-01 acceptance finding: work branch must be one level
The first dev-task (event D-20270101-003) was claimed and ACKed, then its push of `rn-pilot/claude/D-20270101-003`
was declined by ruleset `only-rn-pilot-branches`: GitHub's `refs/heads/rn-pilot/**` exclude does not match two-level
names (checked with the rules API), so such branches count as "other" branches and creation is blocked. The work
branch is now `rn-pilot/claude-<eventId>` (one level), which the ruleset already allows; no repository rule changes.

## 2027-01-01 Owner decision: CLAUDE daily ceiling 20
`DUTY_DAILY_TASKS.CLAUDE` is 20 (MAYA unchanged at 4). A grant still names its own `dailyTasks` (1..20); raising it
needs a new canonical grant with a fresh `generation`. One active task at a time, one retry, the 60-minute limit,
STOP and revocation are unchanged.

## 2027-01-01 Owner decision: up to 3 CODEX review-fix rounds per task
After opening the draft PR, the routine waits for the CODEX verdict on the PR head (only comments by
`chatgpt-codex-connector[bot]` whose review state names that exact sha). With findings it fixes, re-tests, runs
`check-dev-diff`, pushes a fast-forward commit to the same `rn-pilot/claude-<eventId>` branch and asks again, at
most 3 rounds (`DEV_REVIEW_FIX_ROUNDS`). The ruleset `rn-pilot-no-rewrite` rejects force pushes. The DONE line reports
`CODEX clean | pending | findings open after 3 rounds`. The rounds and the 50-minute budget are enforced by the
routine; the guard still enforces STOP, work-check binding, the path rules and the 60-minute task limit.
