// RN-INFRA-005 video task contract for the intake whitelist (kind: video-dub). Issues are public, so
// a task carries only release references and sha256 values; the media, script and any affiliate link
// stay in the private asset repo. Returns the exact `gh workflow run` argv (no shell) for dispatch.
export const VIDEO_KIND = 'video-dub';
export const VIDEO_DAILY_CAP = 2;
const REF = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const SHA = /^[0-9a-f]{64}$/;
const FIELDS = {
  source: REF, 'source-sha256': SHA, script: REF, 'script-sha256': SHA,
  'voice-sid': /^[0-9]{1,3}$/, 'expect-seconds': /^[0-9]{1,3}$/,
};

// lines: live lines only (fences/quotes already removed by the caller).
export function parseVideoTask(lines) {
  const seen = {};
  for (const l of lines) {
    const m = /^\s*([a-z0-9-]+):\s*(.*?)\s*$/.exec(l);
    if (!m || m[1] === 'kind') continue;
    if (!(m[1] in FIELDS)) return { ok: false, reason: `UNKNOWN_FIELD_${m[1]}` };
    if (m[1] in seen) return { ok: false, reason: `DUPLICATE_FIELD_${m[1]}` };
    seen[m[1]] = m[2];
  }
  for (const [k, re] of Object.entries(FIELDS)) {
    if (!(k in seen)) return { ok: false, reason: `MISSING_FIELD_${k}` };
    if (!re.test(seen[k])) return { ok: false, reason: `BAD_FIELD_${k}` };
  }
  const secs = Number(seen['expect-seconds']);
  if (secs < 1 || secs > 120) return { ok: false, reason: 'BAD_FIELD_expect-seconds' };
  return { ok: true, fields: seen };
}

export function dispatchArgv(taskId, f, repo = 'ZHENJIFRUIT/rn-assets-private') {
  if (!/^RN-[A-Z]+-\d{3,4}$/.test(taskId)) throw new Error('bad task id');
  return ['workflow', 'run', 'produce.yml', '-R', repo,
    '-f', `task=${taskId}`, '-f', `source=${f.source}`, '-f', `source_sha256=${f['source-sha256']}`,
    '-f', `script=${f.script}`, '-f', `script_sha256=${f['script-sha256']}`,
    '-f', `voice_sid=${f['voice-sid']}`, '-f', `expect_seconds=${f['expect-seconds']}`];
}
