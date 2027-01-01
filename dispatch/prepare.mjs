// RN-INFRA-009 coordinator preflight. Pure; no network, comments, or permission changes.
// The caller must supply fresh, independently verified inputs. In particular, absence
// is explicitly acknowledged by Owner: never infer it from a clock or lack of messages.
import { decideDuty, dutyState, lintPublic, quotaOk } from './duty.mjs';
import { STANDING_APPROVAL, SOCIAL_KIND } from './standing-duty.mjs';
import { OUTREACH_APPROVAL, OUTREACH_KIND, outreachTaskId } from './merchant-outreach.mjs';
import { ALL_ART_KINDS, artDispatchLines } from './art-duty.mjs';
import { DEV_KIND, devDispatchLines } from './claude-standing.mjs';

export function prepareDutyDispatch({ eventId, seat, kind, taskId, productId, channel, refComment, subject, base,
  now, grant, ledger, stop, ownerAway, rate, routineVerified, inbox }) {
  const fail = (reason) => ({ ok: false, reason });
  if (ownerAway !== true) return fail('OWNER_AWAY_UNCONFIRMED');
  if (stop?.stop !== false) return fail('STOP_OR_UNKNOWN');
  if (routineVerified !== true) return fail('ROUTINE_UNVERIFIED');
  if (!quotaOk(rate)) return fail('QUOTA_UNKNOWN_OR_LOW');
  if (!Array.isArray(ledger?.entries)) return fail('LEDGER_UNREADABLE');
  if (!dutyState(grant, seat, now).open) return fail('DUTY_CLOSED');
  if (!['CLAUDE','MAYA'].includes(seat) || inbox?.number !== ({CLAUDE:10,MAYA:11})[seat] ||
      inbox?.title !== `[RN-INBOX] ${seat}`) return fail('WRONG_INBOX');
  if (![eventId, kind, taskId].every((x) => typeof x === 'string' && /^[A-Za-z0-9-]+$/.test(x))) return fail('INVALID_FIELDS');
  const lines = [`【NOVA｜DISPATCH｜${taskId}】`, `RN-DISPATCH | ${eventId} | ${seat} | ${kind} | ${taskId}`];
  if (kind === 'storefront-compliance') {
    if (typeof productId !== 'string' || !/^RS-\d{4}$/.test(productId) ||
        typeof refComment !== 'string' || !/^[1-9]\d{5,}$/.test(refComment)) return fail('INVALID_COMPLIANCE_SCOPE');
    lines.push('target: RN-SELECT','operation: suspend-product',`product: ${productId}`,`ref-comment: ${refComment}`);
  } else if (kind === OUTREACH_KIND) {
    if (seat !== 'MAYA' || refComment !== OUTREACH_APPROVAL || !outreachTaskId(productId) || taskId !== outreachTaskId(productId)) return fail('INVALID_OUTREACH_SCOPE');
    lines.push('target: RN-SELECT','operation: prepare-photo-rights-request',`product: ${productId}`,`ref-comment: ${refComment}`);
  } else if (kind === SOCIAL_KIND) {
    if (seat !== 'MAYA' || channel !== 'facebook' || refComment !== STANDING_APPROVAL || !/^RN-SELECT-SOCIAL-\d{3}$/.test(taskId) || productId !== undefined) return fail('INVALID_SOCIAL_SCOPE');
    lines.push('target: RN-SELECT','operation: prepare-original-social-post', 'channel: facebook', 'ref-comment: '+STANDING_APPROVAL);
  } else if (ALL_ART_KINDS.includes(kind)) {
    const art = seat === 'MAYA' && productId === undefined && channel === undefined && refComment === undefined ? artDispatchLines({ taskId, subject, kind }) : null;
    if (!art) return fail('INVALID_ART_SCOPE');
    lines.push(...art);
  } else if (kind === DEV_KIND) {
    const dev = seat === 'CLAUDE' && productId === undefined && channel === undefined && subject === undefined ? devDispatchLines({ base, refComment }) : null;
    if (!dev) return fail('INVALID_DEV_SCOPE');
    lines.push(...dev);
  } else if (refComment !== undefined) {
    if (typeof refComment !== 'string' || !/^[1-9]\d{5,}$/.test(refComment)) return fail('INVALID_REF');
    lines.push(`ref-comment: ${refComment}`);
  }
  const body = lines.join('\n');
  const d = decideDuty(ledger,{ id: 0, user: { login: 'ZHENJIFRUIT' }, body, created_at: now, updated_at: now },inbox,{now,seat},grant);
  if (!d.ok) return fail(d.reason);
  if (!lintPublic(body).ok) return fail('PUBLIC_LINT');
  return { ok: true, body, inbox: inbox.number, eventId, taskId }; // not sent; actual inbox validation still applies
}
