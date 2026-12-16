# rn-cloud-sandbox

An isolated, public test bed for a cloud collaboration pilot between two AI coding agents
(one writes and fixes code, the other reviews it). It holds only a toy module and
fictional data: no product code, no personal records, no secrets.

## Rules

- `main` is locked by a ruleset with no bypass: nobody, the owner included, can push to it,
  delete it or force-push it. Changes live only on `rn-pilot/*` branches and draft pull requests.
- No other branch names can be created.
- Comments, issues and pull requests are limited to collaborators.
- Automation stops whenever `pilot/STOP` exists on the working branch.
- Every automated round is checked by `scripts/guard.mjs` (6 rounds a day in Asia/Taipei time,
  5 review rounds per feature, no repeated round on the same commit) and recorded in
  `pilot/ledger.json`, so git history is the audit log.
