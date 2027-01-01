// RN-INFRA-013: content-aware output check for MAYA's production kinds. Other kinds keep the text-only checkOutputs.
//   svg-artwork  1–4 .svg files, each accepted by the strict allowlist (svg-safe.mjs), plus optional .md notes.
//   3d-scene     exactly scene.json + scene.glb + preview.png + render-manifest.json (+ optional .md notes). The
//                three binary/derived files must be byte-identical to what the trusted renderer produces from the
//                delivered scene.json right now, so no hand-made or altered GLB/PNG can pass.
// files: [{ path, size, bytes }] (bytes: Buffer). Never reads the disk itself.
import { checkOutputs, OUTPUT_LIMITS } from '../duty.mjs';
import { RENDER_KINDS } from '../art-duty.mjs';
import { validateSvg } from './svg-safe.mjs';
import { renderScene, RENDER_FILES } from './render.mjs';

export const ART_OUTPUT_LIMITS = { files: 8, svgFiles: 4, svgTotal: 800_000, sceneTotal: 8_000_000, notesBytes: OUTPUT_LIMITS.fileBytes };
const NAME = /^[a-z0-9][a-z0-9-]{0,40}\.(svg|md|json|glb|png)$/;

export async function checkArtOutputs(files, eventId, kind) {
  try { return await checkArtOutputsInner(files, eventId, kind); } catch { return { ok: false, errs: ['OUTPUT_CHECK_FAILED'] }; }
}

async function checkArtOutputsInner(files, eventId, kind) {
  if (!Object.hasOwn(RENDER_KINDS, kind)) return checkOutputs(files, eventId);
  const errs = [];
  if (!/^D-\d{8}-\d{3}$/.test(eventId ?? '')) return { ok: false, errs: ['BAD_EVENT_ID'] };
  if (!Array.isArray(files) || !files.length) return { ok: false, errs: ['NO_OUTPUT'] };
  if (files.length > ART_OUTPUT_LIMITS.files) return { ok: false, errs: ['TOO_MANY_FILES'] };
  const by = {};
  let total = 0;
  for (const f of files) {
    const name = `${f.path}`.slice(`drafts/${eventId}/`.length);
    if (!`${f.path}`.startsWith(`drafts/${eventId}/`) || !NAME.test(name) || !Buffer.isBuffer(f.bytes) || f.bytes.length !== f.size) { errs.push(`BAD_PATH:${f.path}`); continue; }
    by[name] = f.bytes; total += f.size;
  }
  if (errs.length) return { ok: false, errs };
  const notes = Object.keys(by).filter((n) => n.endsWith('.md'));
  for (const n of notes) {
    if (by[n].length > ART_OUTPUT_LIMITS.notesBytes) errs.push(`FILE_TOO_BIG:${n}`);
    try { new TextDecoder('utf-8', { fatal: true }).decode(by[n]); } catch { errs.push(`NOT_TEXT:${n}`); }
  }
  const rest = Object.keys(by).filter((n) => !n.endsWith('.md'));
  if (kind === 'svg-artwork') {
    const svgs = rest.filter((n) => n.endsWith('.svg'));
    if (rest.length !== svgs.length) errs.push(...rest.filter((n) => !n.endsWith('.svg')).map((n) => `BAD_TYPE:${n}`));
    if (!svgs.length || svgs.length > ART_OUTPUT_LIMITS.svgFiles) errs.push('SVG_COUNT');
    if (total > ART_OUTPUT_LIMITS.svgTotal) errs.push('TOTAL_TOO_BIG');
    for (const n of svgs) { const v = validateSvg(by[n]); if (!v.ok) errs.push(...v.errs.map((e) => `${n}:${e}`)); }
    return { ok: !errs.length, errs, kind, files: Object.keys(by).length };
  }
  // 3d-scene
  const want = ['scene.json', ...RENDER_FILES].sort();
  if (rest.sort().join() !== want.join()) return { ok: false, errs: [...errs, `SCENE_FILES:need ${want.join(',')}`] };
  if (total > ART_OUTPUT_LIMITS.sceneTotal) errs.push('TOTAL_TOO_BIG');
  const r = await renderScene(by['scene.json']);
  if (!r.ok) return { ok: false, errs: [...errs, ...r.errs.map((e) => `scene.json:${e}`)] };
  for (const f of RENDER_FILES) if (!Buffer.from(r.files[f]).equals(by[f])) errs.push(`NOT_TRUSTED_RENDER:${f}`);
  return { ok: !errs.length, errs, kind, files: Object.keys(by).length, triangles: r.manifest.triangles };
}
