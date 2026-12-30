# RN-INFRA-009 recovery — isolated review candidate

## Verified baseline 2026-12-29 (Taipei)
- Active ledger/control code on rn-pilot/dispatch-001 at 211d335d0f099f471fdf4ee66c273ad3bd674a99.
- dispatch/STOP-CLAUDE and canonical intake/STOP-CLAUDE both present.
- Canonical duty/CLAUDE.json absent. duty/MAYA.json exists on intake-001; prior grant expired 12/27 12:00 Taipei.
- #10 and #11 descriptions claim stopped; MAYA ledger proves actual claims on 12/25, so issue prose does NOT prove
  current routine setting. Check both live Claude routine settings on the authorized platform.
- Prior dispatch D-20261228-001 had wrong heading, unsupported kind and incompatible task ID.
- Source and public build separation: RN SELECT source rn-pilot/select-002, private catalog, rn-select Pages.
  Public site is not changed by this recovery.

## Code paths
- Format/preflight via prepareDutyDispatch only, not manual header editing. Fresh event IDs; verified
  owner-away signal, STOP, grant, ledger, REST quota, routine configuration and exact inbox; no auto-send.
- CLAUDE independent duty whitelist: ack-smoke and storefront-compliance (initial operation: suspend-product only).
  Never accept generic deployment or shell instructions. RN-SELECT-SAFETY-001 is syntactically valid.
- MAYA whitelist unchanged. Canonical grants remain per seat, max 7 days, per Taipei day 4 unique tasks,
  revocable, single concurrency, max two attempts. A grant is not a platform permission.
- Claim revalidation for draft writes: full stable grant fingerprint, grant-period check, actual runtime session;
  same approval with changed dates/cap/kinds cannot inherit previous claims. Legacy claims missing the fingerprint
  cannot write or close. Regrant after revocation requires a fresh approval and activation, not restoring the old JSON.
  The session value comes from the Claude runtime; this is an application guard, not platform-level identity attestation.
- New CLAUDE duty prompt is a candidate, not a live routine setting. Work only in draft branches
  and requests independent review. No production deployment in RN-INFRA-009.

## Activation gate (requires successful review, actual platform access and owner-away confirmation)
1. CODEX independently reviews exact recovery PR head, including fail-closed and scope tests.
   Fix findings and retest; NOVA verifies the final SHA. Do not merge main.
2. Apply reviewed files to the existing dispatch-001 branch without touching ledger or seat STOP.
   Confirm both routines fetch the reviewed live code. Configure CLAUDE routine with reviewed prompt,
   and update MAYA routine to the reviewed session-bound duty prompt; verify current enable state and runtime session availability. Keep CLAUDE STOPs.
3. Verify Owner's 7908279640 approval, 8029114091 RN SELECT boundary and newer instruction to rectify;
   document concrete approval for renewed MAYA duty (do not silently extend an expired grant).
   Prepare separate canonical duty/CLAUDE.json and duty/MAYA.json only when legally authorized.
   Each grant: seat, approvedBy NOVA, approval = actual go-live comment ID, activates = actual start UTC,
   expires <= activates + 7 days, kinds = respective whitelist, dailyTasks <=4, revoked=false.
   No placeholder or future fake approval; no perpetual automatic renewal, no new costs. Verify
   STOP/gates with all grants present before removing either CLAUDE STOP. Record approval/evidence.
4. Only after CODEX review and NOVA acceptance, remove precisely dispatch/STOP-CLAUDE and
   intake/STOP-CLAUDE via authorized change; retain emergency STOP capability (no global STOP file
   created merely for normal inactivity) and all other seat STOPs. Check source and canonical branch
   at every step; mismatch or errors -> restore seat STOP/cancel grant and stop.
5. Test negative first: malformed/old/edited dispatch, unauthorized kind, wrong seat, expired/revoked
   grant, quotas, STOP; verify no unintended claim. Then send fresh ack-smoke as explicit controlled
   test, confirm ACK, claim, test output and real session. Test MAYA within its valid grant; do not
   re-dispatch previous completed work. No dispatch if owner-away is unknown for autonomous work.
6. First real CLAUDE task RN-SELECT-SAFETY-001: use new event after the negative/positive test passes,
   target RN-SELECT, operation suspend-product, product RS-0101, reference 8142231898 / approved decision.
   Validate actual draft source/catalog/build, exact head review and public exposure risk. Review request
   is not a review result. NOVA verifies actual CODEX review against HEAD, then a separately approved
   RN SELECT deployment path can publish that reviewed artifact and independently verify the live site.
   RN-INFRA-009 itself does not authorize deployment, main merge, external account authorization or money.
7. No claim means BLOCKED not "working". No code SHA means no change. No actual review against final
   SHA means review pending. No production artifact/HTTP verification means not deployed.

## Rollback
Raise the appropriate canonical seat STOP first, optionally global emergency STOP for real incidents;
revoke the seat grant and disable routine. Restore previous reviewed code (not ledger); never force-push.
No renewal or role STOP removal from this candidate branch. No financial operations or new costs.
