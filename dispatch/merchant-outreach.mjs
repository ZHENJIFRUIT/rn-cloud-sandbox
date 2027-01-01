// RN-INFRA-010. Scoped photo-rights request preparation, NOT a general message or send capability.
// Authoritative Owner approval: issue #2 comment 8217108362; exact 14 active SKUs at approved baseline.
// Sender/recipient and provider evidence stay PRIVATE. No HTTP, no email, no credentials.
import { liveLines } from './protocol.mjs';
import { STANDING_APPROVAL } from './standing-duty.mjs';
export const OUTREACH_APPROVAL = '8217108362';
export const OUTREACH_KIND = 'merchant-outreach';
export const OUTREACH_SKUS = Object.freeze(['RS-0001','RS-0102','RS-0103','RS-0104','RS-0105','RS-0106','RS-0108','RS-0109','RS-0110','RS-0112','RS-0113','RS-0114','RS-0115','RS-0116']);
export const outreachTaskId = id => OUTREACH_SKUS.includes(id) ? 'RN-SELECT-' + id.slice(3) + '-IMAGE-001' : null;
export function outreachScope(comment, parsed, grant) {
  if (parsed.kind !== OUTREACH_KIND) return { ok:true };
  const fail = { ok:false, code:7, reason:'INVALID_OUTREACH_SCOPE', eventId:parsed.eventId };
  const lines = liveLines(comment.body).filter(l=>l.trim());
  // No hidden/quoted extra instructions, unexpected fields, arbitrary addresses or free-form tasks.
  if (lines.length !== 6 || comment.body.split('\n').filter(l=>l.trim()).length !== 6 ||
      lines[0] !== '【NOVA｜DISPATCH｜' + parsed.taskId + '】' ||
      lines[2] !== 'target: RN-SELECT' || lines[3] !== 'operation: prepare-photo-rights-request' ||
      !lines[4].startsWith('product: ') || lines[5] !== 'ref-comment: ' + OUTREACH_APPROVAL) return fail;
  const productId = lines[4].slice(9);
  if (parsed.seat !== 'MAYA' || !(grant?.approval === OUTREACH_APPROVAL || (grant?.mode === 'standing' && grant.approval === STANDING_APPROVAL)) ||
      !OUTREACH_SKUS.includes(productId) || parsed.taskId !== outreachTaskId(productId)) return fail;
  return { ok:true, operation:'prepare-photo-rights-request', productId, refComment:OUTREACH_APPROVAL };
}
// Private receipt checklist for the relay. A passing record is structural only; it does NOT prove the
// seller identity, sending, reply, or photo rights. Relay must independently query provider evidence.
// Do not automatically retry an ambiguous delivery. One reservation per SKU under exact commit CAS.
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
const hex = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const id = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{8,200}$/.test(x);
const utc = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(x) && Number.isFinite(Date.parse(x)) &&
  new Date(x).toISOString().slice(0,19) === x.slice(0,19);
const mail = x => typeof x === 'string' && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(x);
const stage = ['prepared','reserved','sent','replied','granted','declined','uncertain'];
export function checkOutreachReceipt(r) {
  const errs = [];
  if (!r || !OUTREACH_SKUS.includes(r.sku) || r.approval !== OUTREACH_APPROVAL || !stage.includes(r.stage)) return {ok:false, errs:['SCOPE']};
  const fail = (cond, problem) => { if (!cond) errs.push(problem); };
  fail(r.channel === 'gmail' && mail(r.from) && mail(r.to) && r.from.toLowerCase() !== r.to.toLowerCase(),'CHANNEL');
  fail(nonempty(r.sellerId) && nonempty(r.itemId) && nonempty(r.contactSource) && hex(r.contactProofSha256) &&
       r.sameSellerItem === true && r.contactReviewedBy === 'NOVA' && utc(r.contactReviewedAt),'CONTACT_PROOF');
  fail(hex(r.messageSha256) && nonempty(r.claimEvent) && /^D-\d{8}-\d{3}$/.test(r.claimEvent) && hex(r.grantFingerprint),'MESSAGE_OR_CLAIM');
  fail(r.cost === 0 && r.commitment === false && r.operation === 'request-original-photo-public-display-rights','BOUNDARY');
  if (r.stage !== 'prepared') fail(utc(r.reservedAt) && hex(r.reservationHash),'RESERVATION');
  if (['sent','replied','granted','declined'].includes(r.stage)) {
    fail(id(r.providerMessageId) && id(r.providerThreadId) && utc(r.sentAt) && Date.parse(r.sentAt) >= Date.parse(r.reservedAt),'SEND_RECEIPT');
  }
  if (['replied','granted','declined'].includes(r.stage)) {
    fail(id(r.replyMessageId) && r.replyMessageId !== r.providerMessageId && hex(r.replyProofSha256) && utc(r.repliedAt) && Date.parse(r.repliedAt)>=Date.parse(r.sentAt),'REPLY_RECEIPT');
  }
  if (r.stage === 'granted') fail(r.rightsReviewedBy === 'NOVA' && r.rightsScope === 'rn-select-public-website' && r.originalPhoto === true &&
    hex(r.imageSha256) && hex(r.rightsProofSha256) && utc(r.rightsReviewedAt) && Date.parse(r.rightsReviewedAt)>=Date.parse(r.repliedAt),'RIGHTS_PROOF');
  return {ok:!errs.length,errs};
}
// Provider is called only AFTER a successful private CAS reservation. This predicate is pure;
// it must be fed fresh independently read inputs by the relay, never user/merchant text.
export function canReserveOutreach({ record, previous, approvedSender, stop, handoff, relayVerified, ownerAway }) {
  const fail = reason => ({ok:false,reason});
  if (stop?.stop !== false || ownerAway !== true || relayVerified !== true) return fail('RELAY_NOT_ENABLED');
  if (!Array.isArray(previous) || previous.some(r=>r?.sku===record?.sku && r.stage!=='prepared')) return fail('ALREADY_ATTEMPTED_OR_UNKNOWN');
  if (!checkOutreachReceipt(record).ok || record.stage !== 'prepared' || record.from !== approvedSender) return fail('BAD_REQUEST');
  if (handoff?.ok !== true || handoff.kind !== OUTREACH_KIND || handoff.productId !== record.sku ||
      handoff.eventId !== record.claimEvent || handoff.grantFingerprint !== record.grantFingerprint) return fail('HANDOFF_MISMATCH');
  return {ok:true}; // not sent, requires atomic reservation; no retry on ambiguous send.
}
