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
// RN-INFRA-013: production kinds. MAYA writes a safe SVG (svg-artwork) or a declarative scene JSON (3d-scene) that the
// trusted renderer turns into GLB + PNG. Each kind has its own operation, deliverable and defining instruction.
export const RENDER_INSTRUCTION = '8277043787';
export const RENDER_KINDS = { 'svg-artwork': { operation: 'produce-original-svg', deliverable: 'svg' },
  '3d-scene': { operation: 'produce-original-3d-scene', deliverable: 'scene-3d' } };
const KIND_SCOPE = (kind) => (Object.hasOwn(RENDER_KINDS, kind)
  ? { ...RENDER_KINDS[kind], ref: RENDER_INSTRUCTION }
  : { operation: ART_OPERATION, deliverable: 'text-spec', ref: ART_INSTRUCTION });
export const ALL_ART_KINDS = [...ART_KINDS, ...Object.keys(RENDER_KINDS)];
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
  if (!ALL_ART_KINDS.includes(parsed.kind)) return { ok: true };
  const k = KIND_SCOPE(parsed.kind);
  const fail = { ok: false, code: 7, reason: 'INVALID_ART_SCOPE', eventId: parsed.eventId };
  const lines = liveLines(comment.body).filter((l) => l.trim());
  if (parsed.seat !== 'MAYA' || grant?.mode !== 'standing' || grant.approval !== STANDING_APPROVAL
      || !ART_TASK_RE.test(parsed.taskId) || lines.length !== 7
      || comment.body.split('\n').filter((l) => l.trim()).length !== 7
      || lines[0] !== `【NOVA｜DISPATCH｜${parsed.taskId}】`
      || lines[2] !== `target: ${ART_TARGET}` || lines[3] !== `operation: ${k.operation}`
      || lines[4] !== `deliverable: ${k.deliverable}` || !SUBJECT_RE.test(lines[5])
      || lines[6] !== `ref-comment: ${k.ref}`) return fail;
  return { ok: true, operation: k.operation, subject: lines[5].slice(9), refComment: k.ref };
}

export function artDispatchLines({ taskId, subject, kind = 'character-design' }) {
  if (!ALL_ART_KINDS.includes(kind) || !ART_TASK_RE.test(taskId ?? '') || typeof subject !== 'string' || !SUBJECT_RE.test(`subject: ${subject}`)) return null;
  const k = KIND_SCOPE(kind);
  return [`target: ${ART_TARGET}`, `operation: ${k.operation}`, `deliverable: ${k.deliverable}`, `subject: ${subject}`, `ref-comment: ${k.ref}`];
}
