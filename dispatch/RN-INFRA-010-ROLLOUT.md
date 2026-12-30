# RN-INFRA-010 — MAYA merchant-photo authorization pilot

Owner authorization is central issue #2 comment 8217108362 (2026-12-30).
Only the 14 SKUs on that approval; RS-0101 is excluded. No spending, payment, account
creation, contracts, social publishing, other recipients or products. No bypass of any STOP.
The special seven-day grant is for `merchant-outreach` ONLY (up to 4 draft tasks/day).
It does not reactivate the expired general marketing grant.

## Rollout gates

1. Review and CI at exact candidate HEAD, then merge to dispatch-001 only; protect ledger and STOP.
2. Update the actual existing Claude routine with reviewed prompt; confirm its real tools,
   environment/session, and wake trigger. It may only prepare a verified seller/contact/request
   privately; it cannot and must not send directly. CODEX review is not a live grant or ACK.
3. NOVA records the concrete go-live evidence; canonical duty/MAYA.json gets an explicit grant
   as provided by dutyState: seat MAYA, approvedBy NOVA, approval "8217108362", kinds
   ["merchant-outreach"], dailyTasks <=4, revoked false, activates actual UTC, expires at most
   seven days later. No broad or automatic renewal. Only activate after gates above and
   explicit Owner-away confirmation for unattended work; otherwise use a separately authorized
   attended test. Never alter another seat's STOP. If activation fails, revoke and stop.
4. Separate email relay, potentially ChatGPT in connected cloud environment, is NOT the Claude
   worker or an independent MAYA ACK. Current connected RN SELECT contact Gmail identity was
   checked; one NOVA own-mailbox test verified SENT and INBOX, private provider receipt retained.
   This proves transport availability only, not seller identity, external delivery or relay
   automation. No Shopee chat API is present in the available Shopee connector. Official
   platform chat is an alternate only when its authenticated authorized capability is available.
   Install no new plugin, add no fee. Do not use guessed email addresses or affiliate links.
5. For an actual seller request, use an existing product's verified seller/item identity and its
   independently verified public business contact; store lookup source, proof bytes/hash,
   actual email body/hash and exact private draft commit from the completed MAYA handoff.
   NOVA reviews recipient and content; machine structural helpers are not proof.
   Fresh canonical grant, STOP, real handoff, reviewed recipient, matching sender, relay
   availability, Owner-away confirmation, no prior attempt must be rechecked just before action.
   The private receipt must be reserved atomically (CAS against exact current ref/record).
   If reservation fails or transport outcome is uncertain, no send or retry. No CC/BCC,
   attachments, new URLs or claims beyond approved template. Only a single exact approved
   recipient per reservation. Provider message ID/actual thread readback are required for sent
   status; any ambiguity freezes the SKU until human reconciliation. Actual sender must be
   the existing verified RN SELECT business contact.
6. Verify actual merchant reply in the same provider thread, sender identity and contents.
   Do not treat silence, auto-reply or ambiguous permission as approval. Store proof privately,
   accepted usage scope/date/authority, exact photo hash and rights proof hash. Then use
   RN-SELECT-IMAGE-001 photo audit and independent review before publishing. No proof -> no photo.
7. First pilot one SKU only (priority RS-0105). Record actual receipt, separate actual reply,
   and photo-rights approval when and only when supplied. No fresh dispatch until grant,
   actual routine, and relay preconditions are met. One SKU's workflow must pass before
   expanding to the remaining 13; report each status accurately. Merchant response time
   is external and cannot be guaranteed.

## Status distinctions
Prepared / reserved / sent / replied / granted (or declined / uncertain).
MAYA DONE means completed private draft only. A self-addressed transport test is never
a merchant send or reply. Synthetic tests must never be treated as actual merchant evidence.

## No automatic sender
The pure helper validates shape, binding, and reservation prerequisites. It intentionally
does not transmit, persist, read inbox, verify sender authenticity or modify grant/STOP.
A real connected relay must implement provider readback and private CAS before activation.
Do not enable an unattended sender merely because tests are green; separately verify the
runtime and executed positive/negative tests.
