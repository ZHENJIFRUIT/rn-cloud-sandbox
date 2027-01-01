// RN-INFRA-012: MAYA as the shared RN art & marketing seat under the standing grant (RN-INFRA-011).
// Pure; no I/O. Three text-only design kinds. They produce ORIGINAL written specifications in the private repo;
// no image, 3D model, font, download, account, publication or payment is enabled here (outputs stay
// .md/.txt/.csv/.json through checkOutputs). Visual binary delivery is evaluated in dispatch/ART-ASSETS-EVAL.md
// and is NOT enabled.
import { liveLines } from './protocol.mjs';
import { STANDING_APPROVAL } from './standing-duty.mjs';

// NOVA rectification instruction on the Owner account that defines these kinds (issue #2).
export const ART_INSTRUCTION = '8275426272';
export const ART_KINDS = ['character-design', 'interior-design', 'visual-assets'];
export const ART_OPERATION = 'prepare-original-design-spec';
export const ART_TARGET = 'RN101-HQ';
export const ART_TASK_RE = /^RN101-ART-\d{3}$/;
const SUBJECT_RE = /^subject: [A-Za-z0-9][A-Za-z0-9 -]{0,39}$/;

// Exact seven-line dispatch body:
//   【NOVA｜DISPATCH｜RN101-ART-001】
//   RN-DISPATCH | D-YYYYMMDD-NNN | MAYA | character-design | RN101-ART-001
//   target: RN101-HQ
//   operation: prepare-original-design-spec
//   deliverable: text-spec
//   subject: <ASCII label, ≤ 40 chars>
//   ref-comment: 8275426272
export function artScope(comment, parsed, grant) {
  if (!ART_KINDS.includes(parsed.kind)) return { ok: true };
  const fail = { ok: false, code: 7, reason: 'INVALID_ART_SCOPE', eventId: parsed.eventId };
  const lines = liveLines(comment.body).filter((l) => l.trim());
  if (parsed.seat !== 'MAYA' || grant?.mode !== 'standing' || grant.approval !== STANDING_APPROVAL
      || !ART_TASK_RE.test(parsed.taskId) || lines.length !== 7
      || comment.body.split('\n').filter((l) => l.trim()).length !== 7
      || lines[0] !== `【NOVA｜DISPATCH｜${parsed.taskId}】`
      || lines[2] !== `target: ${ART_TARGET}` || lines[3] !== `operation: ${ART_OPERATION}`
      || lines[4] !== 'deliverable: text-spec' || !SUBJECT_RE.test(lines[5])
      || lines[6] !== `ref-comment: ${ART_INSTRUCTION}`) return fail;
  return { ok: true, operation: ART_OPERATION, subject: lines[5].slice(9), refComment: ART_INSTRUCTION };
}

export function artDispatchLines({ taskId, subject }) {
  if (!ART_TASK_RE.test(taskId ?? '') || typeof subject !== 'string' || !SUBJECT_RE.test(`subject: ${subject}`)) return null;
  return [`target: ${ART_TARGET}`, `operation: ${ART_OPERATION}`, 'deliverable: text-spec', `subject: ${subject}`, `ref-comment: ${ART_INSTRUCTION}`];
}
