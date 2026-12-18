#!/usr/bin/env node
// RN-INFRA-001 real-status aggregator. It reads ONLY what is on GitHub (issue #2 = task board,
// PR comments/reviews) and derives, for each seat, task receipts, heartbeats and last activity.
// No evidence → UNKNOWN. Nothing is inferred from silence, nothing is invented.
//
// Protocol (one line each, anywhere in a comment):
//   task:      【NOVA｜RN-AREA-123｜...】            (opens task RN-AREA-123)
//   receipt:   RN-AREA-123 | ROLE | ACK | ...       (also DONE, BLOCKED, NACK)
//   heartbeat: RN-HB | ROLE | <ISO time> | <channel> | <evidence, e.g. session id>
//
// Identity honesty: every human/agent seat currently writes through the Owner's GitHub account,
// so markers in those comments are SELF-DECLARED. Only bot accounts GitHub itself attributes
// (CODEX = chatgpt-codex-connector[bot]) are PLATFORM-VERIFIED. The output says which is which.
//
// Usage: node infra/rnstatus.mjs [--repo owner/name] [--issue 2] [--prs 1] [--now ISO] [--json]
//        node infra/rnstatus.mjs --fixture file.json   (offline, for tests)

export const SEATS = ['NOVA', 'CLAUDE', 'CODEX', 'DOT', 'MAYA'];
export const BOT_SEATS = { 'chatgpt-codex-connector[bot]': 'CODEX' };
export const HEARTBEAT_FRESH_MIN = 90; // hourly schedule + slack
const VERBS = new Set(['ACK', 'DONE', 'BLOCKED', 'NACK']);
const TASK_RE = /【NOVA｜(RN-[A-Z]+-\d{3})｜/g;
const RECEIPT_RE = /^\s*(RN-[A-Z]+-\d{3})\s*\|\s*([A-Z]+)\s*\|\s*([A-Z]+)\b/;
const HB_RE = /^\s*RN-HB\s*\|\s*([A-Z]+)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*(.*)$/;

// A heading such as 【本機 CLAUDE】 / 【CLAUDE 雲端】 / 【NOVA｜…】 says who claims to write the comment.
export function declaredAuthor(body) {
  const m = /^\s*【([^】]*)】/.exec(body ?? '');
  if (!m) return null;
  return SEATS.find((s) => new RegExp(`(^|[^A-Z])${s}([^A-Z]|$)`).test(m[1])) ?? null;
}

// comments: [{id, user:{login}, created_at, body, html_url, source}]
export function parseEvents(comments) {
  const tasks = new Map();
  const receipts = [];
  const heartbeats = [];
  const activity = [];
  const flags = [];
  for (const c of comments) {
    const login = c.user?.login ?? '';
    const botSeat = BOT_SEATS[login];
    const declared = declaredAuthor(c.body);
    const verified = Boolean(botSeat);
    const seat = botSeat ?? declared;
    const ref = { comment_id: c.id, url: c.html_url, at: c.created_at, author_login: login, source: c.source };
    if (seat) activity.push({ seat, ...ref, identity: verified ? 'PLATFORM_VERIFIED' : 'SELF_DECLARED' });
    for (const m of (c.body ?? '').matchAll(TASK_RE)) {
      if (!tasks.has(m[1])) tasks.set(m[1], { id: m[1], opened_at: c.created_at, url: c.html_url, comment_id: c.id });
    }
    const rolesInComment = new Set();
    for (const line of (c.body ?? '').split('\n')) {
      const r = RECEIPT_RE.exec(line);
      if (r && SEATS.includes(r[2]) && VERBS.has(r[3])) {
        rolesInComment.add(r[2]);
        const consistent = verified ? botSeat === r[2] : declared === null || declared === r[2];
        receipts.push({ task: r[1], seat: r[2], verb: r[3], consistent, identity: verified ? 'PLATFORM_VERIFIED' : 'SELF_DECLARED', line: line.trim().slice(0, 200), ...ref });
        if (!consistent) flags.push({ kind: 'RECEIPT_SEAT_MISMATCH', seat: r[2], declared: declared ?? botSeat, ...ref });
      }
      const h = HB_RE.exec(line);
      if (h && SEATS.includes(h[1])) {
        const claimed = Date.parse(h[2]);
        const consistent = verified ? botSeat === h[1] : declared === null || declared === h[1];
        heartbeats.push({ seat: h[1], claimed_at: Number.isNaN(claimed) ? null : new Date(claimed).toISOString(), channel: h[3], evidence: h[4].trim().slice(0, 200), consistent, ...ref });
        if (!consistent) flags.push({ kind: 'HEARTBEAT_SEAT_MISMATCH', seat: h[1], declared: declared ?? botSeat, ...ref });
      }
    }
    // A comment without a heading still counts as activity of the single seat its receipts name.
    if (!seat && rolesInComment.size === 1) activity.push({ seat: [...rolesInComment][0], ...ref, identity: 'SELF_DECLARED' });
    if (rolesInComment.size > 1) flags.push({ kind: 'MULTI_SEAT_RECEIPTS_IN_ONE_COMMENT', seats: [...rolesInComment], ...ref });
  }
  return { tasks: [...tasks.values()], receipts, heartbeats, activity, flags };
}

// Heartbeat freshness uses GitHub's created_at (server time), never the time the seat typed.
export function seatStatus(seat, ev, nowIso) {
  const now = Date.parse(nowIso);
  const latest = (xs) => xs.reduce((a, b) => (a && a.at >= b.at ? a : b), null);
  const hb = latest(ev.heartbeats.filter((h) => h.seat === seat && h.consistent));
  const act = latest(ev.activity.filter((a) => a.seat === seat));
  let liveness = 'UNKNOWN';
  let liveness_reason = 'no heartbeat ever recorded';
  if (hb) {
    const ageMin = Math.round((now - Date.parse(hb.at)) / 60000);
    liveness = ageMin <= HEARTBEAT_FRESH_MIN ? 'ONLINE' : 'OFFLINE';
    liveness_reason = `last heartbeat ${ageMin} min ago (limit ${HEARTBEAT_FRESH_MIN})`;
  }
  const tasks = ev.tasks.map((t) => {
    const mine = ev.receipts.filter((r) => r.task === t.id && r.seat === seat && r.consistent);
    const last = latest(mine);
    return { task: t.id, state: last ? last.verb : 'NO_RECEIPT', at: last?.at ?? null, url: last?.url ?? null, identity: last?.identity ?? null };
  });
  return {
    seat, liveness, liveness_reason,
    last_heartbeat: hb ? { at: hb.at, channel: hb.channel, evidence: hb.evidence, url: hb.url } : null,
    last_activity: act ? { at: act.at, url: act.url, identity: act.identity, source: act.source } : null,
    tasks,
  };
}

export function buildStatus(comments, nowIso) {
  const ev = parseEvents(comments);
  return {
    generated_at: nowIso,
    rule: 'Derived only from GitHub comments listed in sources; no evidence = UNKNOWN / NO_RECEIPT.',
    identity_note: 'SELF_DECLARED = written through the shared Owner account, marker not platform-proven; PLATFORM_VERIFIED = GitHub-attributed bot account.',
    tasks: ev.tasks,
    seats: SEATS.map((s) => seatStatus(s, ev, nowIso)),
    flags: ev.flags,
  };
}

export function toMarkdown(st) {
  const ids = st.tasks.map((t) => t.id);
  const head = `| 席位 | 存活 | 最後活動 (UTC) | ${ids.join(' | ')} |\n|---|---|---|${ids.map(() => '---').join('|')}|`;
  const rows = st.seats.map((s) => {
    const act = s.last_activity ? `${s.last_activity.at} ${s.last_activity.identity === 'PLATFORM_VERIFIED' ? '✔平台' : '自述'}` : 'UNKNOWN';
    return `| ${s.seat} | ${s.liveness} | ${act} | ${s.tasks.map((t) => t.state).join(' | ')} |`;
  });
  const flags = st.flags.length ? `\n\n旗標：\n${st.flags.map((f) => `- ${f.kind} ${f.url}`).join('\n')}` : '';
  return `${head}\n${rows.join('\n')}${flags}\n\n產生時間 ${st.generated_at}；${st.rule}`;
}

async function gh(path) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'rn-status' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const out = [];
  for (let page = 1; page < 20; page++) {
    const res = await fetch(`https://api.github.com/${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
    const batch = await res.json();
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

export async function fetchComments(repo, issue, prs) {
  const tag = (src) => (c) => ({ ...c, source: src });
  const all = (await gh(`repos/${repo}/issues/${issue}/comments`)).map(tag(`issue#${issue}`));
  for (const pr of prs) {
    all.push(...(await gh(`repos/${repo}/issues/${pr}/comments`)).map(tag(`pr#${pr}`)));
    const reviews = await gh(`repos/${repo}/pulls/${pr}/reviews`);
    all.push(...reviews.map((r) => ({ id: r.id, user: r.user, created_at: r.submitted_at, body: r.body ?? '', html_url: r.html_url, source: `pr#${pr}/review` })));
  }
  return all.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
}

async function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const now = arg('--now', new Date().toISOString());
  let comments;
  if (arg('--fixture')) {
    const { readFileSync } = await import('node:fs');
    comments = JSON.parse(readFileSync(arg('--fixture'), 'utf8'));
  } else {
    const prs = (arg('--prs', '1') || '').split(',').filter(Boolean).map(Number);
    comments = await fetchComments(arg('--repo', 'ZHENJIFRUIT/rn-cloud-sandbox'), Number(arg('--issue', '2')), prs);
  }
  const st = buildStatus(comments, now);
  process.stdout.write(argv.includes('--json') ? `${JSON.stringify(st, null, 2)}\n` : `${toMarkdown(st)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
