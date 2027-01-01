# RN-INFRA-013 — MAYA art production: rollout

Instruction: issue #2 comment 8277043787. Base: rn-pilot/dispatch-001 (MAYA standing grant live since 2027-01-01T08:12:52Z).

## Code (this PR)
- `dispatch/art/svg-safe.mjs`, `scene-spec.mjs`, `render.mjs`, `art-outputs.mjs`; vendored three.js r171 files.
- Kinds `svg-artwork` (produce-original-svg / deliverable svg) and `3d-scene` (produce-original-3d-scene /
  deliverable scene-3d), both `ref-comment: 8277043787`, exact seven-line dispatch, task id RN101-ART-NNN.
- `check-outputs --kind`, `work-check --dir` (claimed kind), Routine WORK rules for both kinds.
- Samples: `dispatch/art/samples/rn101-sign` (scene + renderer output) and `rn101-sign-svg/signboard.svg`.
- Unchanged: standing grant schema and fingerprint, STOP order, revocation, session binding, dedupe, daily cap,
  private output branch, text kinds and their outputs.

## Activation (separate, controlled; not done by this PR)
1. CODEX review of the final SHA clean, CI green.
2. Integrate the reviewed SHA into rn-pilot/dispatch-001.
3. Update routine trig_01CPtXAFAbUrM8jjDpMopoUQ with the new ROUTINE-MAYA-DUTY.md; read back and compare.
4. Revise duty/MAYA.json: add "svg-artwork" and/or "3d-scene" to kinds with a NEW generation (the grant change
   closes any open claim, as designed).
5. Acceptance: NOVA dispatches RN101-ART-NNN svg-artwork (original signboard) and 3d-scene (six original figures)
   on #11; verify ACK, private branch files, check result and DONE; then a revocation negative.
