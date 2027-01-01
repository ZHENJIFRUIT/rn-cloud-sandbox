# RN-INFRA-012 — MAYA shared art seat on the standing grant (candidate, not active)

Basis: Owner RIVER long-term revocable MAYA duty (issue #2 8273459174, recorded again 8275426272 / 8275696627).
No new approval is requested. Stacked on PR #21 (RN-INFRA-011, d901467, CODEX clean) which is stacked on PR #20.

## What changes
- Standing MAYA whitelist = `merchant-outreach`, `social-draft` (RN-INFRA-011) + `character-design`,
  `interior-design`, `visual-assets` (new). The canonical grant names the subset actually enabled.
- Art kinds: exact seven-line dispatch (`dispatch/art-duty.mjs`), task id `RN101-ART-NNN` only (protocol line
  regex gains exactly that shape), target `RN101-HQ`, operation `prepare-original-design-spec`,
  `deliverable: text-spec`, ASCII `subject`, `ref-comment: 8275426272`. Art kinds never open on a legacy 7-day grant
  or for another seat.
- Unchanged: STOP order (global → seat → grant), revocation (delete / `revoked:true` / `intake/STOP-MAYA`), grant
  fingerprint + real session binding, dedupe, one active claim, 60-min budget, 4/day, attempt cap, text-only private
  outputs under `drafts/<eventId>/` on a new `maya/<eventId>` branch, public lint.
- Routine prompt `dispatch/ROUTINE-MAYA-DUTY.md`: shared art & marketing role, standing grant wording, honest text-only
  art capability, WORK rules for the three kinds. Tools list unchanged (`ROUTINE-MAYA-TOOLS.json`).
- Visual binary delivery: evaluated only (`dispatch/ART-ASSETS-EVAL.md`), not enabled.

## Why MAYA cannot run today (checked 2027-01-01)
Canonical `duty/MAYA.json` on `rn-pilot/intake-001` is the legacy grant 7880100416, expired 2026-12-27T04:00Z →
the guard answers `DUTY_EXPIRED` and the routine stops silently. No MAYA STOP file is present. The standing-grant
code (PR #21) is not yet on `rn-pilot/dispatch-001`, which the routine checks out.

## Activation — exact steps (each after the previous one is verified)
1. CODEX clean on the exact HEAD of this PR; CI green.
2. Merge in dependency order into `rn-pilot/dispatch-001` only (never main): PR #20 → PR #21 → this PR. Verify
   `node --test test/*.test.mjs` on the merged HEAD.
3. Update MAYA routine `trig_01CPtXAFAbUrM8jjDpMopoUQ` prompt to `dispatch/ROUTINE-MAYA-DUTY.md` at the merged
   SHA (tools and `disallowed_tools` unchanged). Wait a few minutes before any run (an immediate run may use the old
   prompt).
4. Replace canonical `duty/MAYA.json` on `rn-pilot/intake-001` with (fresh generation: `openssl rand -hex 16`,
   never reused; `activates` = actual UTC of the write):
   ```json
   { "seat": "MAYA", "approvedBy": "NOVA", "approval": "8273459174", "activates": "<UTC now>", "expires": null,
     "kinds": ["character-design", "interior-design", "visual-assets"], "dailyTasks": 4, "revoked": false,
     "mode": "standing", "generation": "<32 lowercase hex>" }
   ```
   RN SELECT kinds are deliberately absent (RN SELECT paused).
5. Positive test: NOVA posts on #11 (the guard refuses comments older than 30 min or edited):
   ```
   【NOVA｜DISPATCH｜RN101-ART-001】
   RN-DISPATCH | D-YYYYMMDD-NNN | MAYA | character-design | RN101-ART-001
   target: RN101-HQ
   operation: prepare-original-design-spec
   deliverable: text-spec
   subject: RN101 HQ six figures
   ref-comment: 8275426272
   ```
   Expect: ledger `claimed` with a real session id, ACK on #2, private branch `maya/<eventId>` with a `.md` spec,
   ledger `done`, DONE on #2 with sha256 prefixes.
6. Revocation negative test: set `"revoked": true` in the canonical grant (or add `intake/STOP-MAYA`), then post
   `RN101-ART-002` the same way. Expect: no ledger entry, no ACK, no private branch. Then reissue with a NEW
   generation (never restore the old one) or leave revoked, as NOVA decides.

Nothing in this PR writes the canonical grant, changes STOP, updates the routine, or deploys anything.
