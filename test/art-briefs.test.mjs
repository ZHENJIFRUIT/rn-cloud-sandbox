// RN 101 art briefs: every brief is well-formed, public-safe, and matches a dispatch the guard would accept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { lintPublic } from '../dispatch/duty.mjs';
import { RENDER_KINDS, artDispatchLines, ART_TASK_RE } from '../dispatch/art-duty.mjs';

const dir = new URL('../dispatch/art/briefs/', import.meta.url);
const briefs = readdirSync(dir).filter((f) => /^RN101-ART-\d{3}\.md$/.test(f));

test('art briefs: header lines, kind, subject and public lint', () => {
  assert.deepEqual(briefs.sort(), ['002', '003', '004', '005', '006', '007', '008', '009'].map((n) => `RN101-ART-${n}.md`));
  for (const f of briefs) {
    const s = readFileSync(new URL(f, dir), 'utf8');
    const [t, k, sub] = s.split('\n');
    const taskId = f.slice(0, -3);
    assert.equal(t, `task: ${taskId}`, f);
    assert.ok(ART_TASK_RE.test(taskId), f);
    const kind = k.replace(/^kind: /, '');
    assert.ok(Object.hasOwn(RENDER_KINDS, kind), f);
    const subject = sub.replace(/^subject: /, '');
    assert.ok(artDispatchLines({ taskId, subject, kind }), `${f}: subject must be a valid dispatch subject`);
    assert.equal(lintPublic(s).ok, true, `${f}: ${JSON.stringify(lintPublic(s))}`);
    assert.ok(s.includes('原創聲明') && s.includes('授權'), f);
    if (kind === '3d-scene') assert.match(s, /三角形 ≤ [\d,]+/, f);
  }
});

test('MAYA routine reads the brief by task id and checks kind and subject', () => {
  const r = readFileSync(new URL('../dispatch/ROUTINE-MAYA-DUTY.md', import.meta.url), 'utf8');
  assert.ok(r.includes('read dispatch/art/briefs/<taskId>.md'));
  assert.ok(r.includes('FAIL NO_BRIEF'));
});
