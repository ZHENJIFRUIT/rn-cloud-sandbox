#!/usr/bin/env node
// RN-INFRA-001 real-status aggregator. It reads ONLY what is on GitHub (issue #2 = task board,
// PR comments/reviews) and derives, for each seat, task receipts, heartbeats and last activity.
// No evidence → UNKNOWN. Nothing is inferred from silence, nothing is invented.
//
// Protocol (one line each, anywhere in a comment):
//   task:      comment STARTING with 【NOVA｜RN-AREA-123｜...】, or an issue titled [RN→SEAT] RN-AREA-123 …
// Fenced code blocks and > quotes are ignored; only the Owner account and known bots are read.
//   receipt:   RN-AREA-123 | ROLE | ACK | ...       (also DONE, BLOCKED, NACK)
//   heartbeat: RN-HB | ROLE | <ISO time> | <channel> | <evidence, e.g. session id>
//
// Identity honesty: every human/agent seat currently writes through the Owner's GitHub account,
// so markers in those comments are SELF-DECLARED. Only bot accounts GitHub itself attributes
// (CODEX = chatgpt-codex-connector[bot]) are PLATFORM-VERIFIED. The output says which is which.
//
// Usage: node infra/rnstatus.mjs [--repo owner/name] [--issue 2] [--prs 1] [--owners a,b] [--now ISO] [--json]
//        node infra/rnstatus.mjs --fixture file.json   (offline, for tests)

export const SEATS = ['NOVA', 'CLAUDE', 'CODEX', 'DOT', 'MAYA'];
export const BOT_SEATS = { 'chatgpt-codex-connector[bot]': 'CODEX' };
export const DEFAULT_OWNERS = ['ZHENJIFRUIT'];
export const HEARTBEAT_FRESH_MIN = 90; // hourly schedule + slack
const VERBS = new Set(['ACK', 'DONE', 'BLOCKED', 'NACK']);
const RECEIPT_RE = /^\s*(RN-[A-Z]+-\d{3})\s*\|\s*([A-Z]+)\s*\|\s*([A-Z]+)\b/;
const HB_RE = /^\s*RN-HB\s*\|\s*([A-Z]+)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*(.*)$/;

// A heading such as 【本機 CLAUDE】 / 【CLAUDE 雲端】 / 【NOVA｜…】 says who claims to write the comment.
export function declaredAuthor(body) {
  const m = /^\s*【([^】]*)】/.exec(body ?? '');
  if (!m) return null;
  return SEATS.find((s) => new RegExp(`(^|[^A-Z])${s}([^A-Z]|$)`).test(m[1])) ?? null;
}

// Protocol lines count only in live text: fenced code blocks (``` / ~~~) and "> " quotes are examples.
export function liveLines(body) {
  const out = [];
  let fence = null;
  for (const line of (body ?? '').split('\n')) {
    const f = /^\s*(```|~~~)/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1] === fence) fence = null; continue; }
    if (fence || /^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out;
}

// comments: [{id, user:{login}, created_at, body, html_url, source}]
// opts.owners: logins allowed to write SELF_DECLARED events (the shared Owner account).
// Attribution is decided once per comment: bot seat, else the leading heading, else the single seat
// all its protocol lines name. A comment naming several seats without a heading credits nobody.
export function parseEvents(comments, { owners = DEFAULT_OWNERS } = {}) {
  const tasks = new Map();
  const receipts = [];
  const heartbeats = [];
  const activity = [];
  const flags = [];
  for (const c of comments) {
    const login = c.user?.login ?? '';
    const botSeat = BOT_SEATS[login];
    const ref = { comment_id: c.id, url: c.html_url, at: c.created_at, author_login: login, source: c.source };
    if (!botSeat && !owners.includes(login)) { flags.push({ kind: 'UNTRUSTED_AUTHOR_IGNORED', ...ref }); continue; }
    // A task issue "[RN→SEAT] RN-AREA-123 …" opened by an allowed author is a task, not activity.
    if (c.task_issue) {
      const ti = /^\[RN→([A-Z]+)\] (RN-[A-Z]+-\d{3})(?=\s|$)/.exec(c.body ?? '');
      if (ti && !botSeat && SEATS.includes(ti[1]) && !tasks.has(ti[2])) tasks.set(ti[2], { id: ti[2], assignee: ti[1], opened_at: c.created_at, url: c.html_url, issue: c.id });
      continue;
    }
    const declared = botSeat ? null : declaredAuthor(c.body);
    const identity = botSeat ? 'PLATFORM_VERIFIED' : 'SELF_DECLARED';
    const lines = liveLines(c.body);
    const rs = [];
    const hs = [];
    for (const line of lines) {
      const r = RECEIPT_RE.exec(line);
      if (r && SEATS.includes(r[2]) && VERBS.has(r[3])) rs.push({ task: r[1], seat: r[2], verb: r[3], line: line.trim().slice(0, 200) });
      const h = HB_RE.exec(line);
      if (h && SEATS.includes(h[1])) {
        const claimed = Date.parse(h[2]);
        hs.push({ seat: h[1], claimed_at: Number.isNaN(claimed) ? null : new Date(claimed).toISOString(), channel: h[3], evidence: h[4].trim().slice(0, 200) });
      }
    }
    const named = new Set([...rs, ...hs].map((e) => e.seat));
    let seat = botSeat ?? declared;
    if (!seat && named.size === 1) seat = [...named][0];
    if (!seat && named.size > 1) flags.push({ kind: 'AMBIGUOUS_MULTI_SEAT_COMMENT_IGNORED', seats: [...named], ...ref });
    if (seat) activity.push({ seat, ...ref, identity });
    // Tasks are opened only by a NOVA-headed comment from an allowed author, at its heading.
    const t = /^\s*【NOVA｜(RN-[A-Z]+-\d{3})｜/.exec(c.body ?? '');
    if (t && !botSeat && declared === 'NOVA' && !tasks.has(t[1])) tasks.set(t[1], { id: t[1], opened_at: c.created_at, url: c.html_url, comment_id: c.id });
    for (const e of rs) {
      const consistent = seat === e.seat;
      receipts.push({ ...e, consistent, identity, ...ref });
      if (!consistent && seat) flags.push({ kind: 'RECEIPT_SEAT_MISMATCH', seat: e.seat, attributed: seat, ...ref });
    }
    for (const e of hs) {
      // A heartbeat must name its channel and carry evidence (e.g. a session id) to count.
      const complete = e.channel.trim() !== '' && e.evidence !== '';
      if (!complete) flags.push({ kind: 'HEARTBEAT_MISSING_EVIDENCE_IGNORED', seat: e.seat, ...ref });
      const consistent = complete && seat === e.seat;
      heartbeats.push({ ...e, consistent, ...ref });
      if (complete && !consistent && seat) flags.push({ kind: 'HEARTBEAT_SEAT_MISMATCH', seat: e.seat, attributed: seat, ...ref });
    }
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

export function buildStatus(comments, nowIso, opts) {
  const ev = parseEvents(comments, opts);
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

export const MAX_PAGES = 100;

export async function gh(path, fetchImpl = globalThis.fetch) {
  const fetch = fetchImpl;
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'rn-status' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const out = [];
  // Follow every page; never present a truncated history as current status.
  for (let page = 1; ; page++) {
    if (page > MAX_PAGES) throw new Error(`refusing truncated history: ${path} has more than ${MAX_PAGES * 100} items`);
    const res = await fetch(`https://api.github.com/${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub ${res.status} for ${path}`);
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error(`unexpected GitHub response for ${path}`);
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

export async function fetchComments(repo, issue, prs) {
  const tag = (src) => (c) => ({ ...c, source: src });
  const all = (await gh(`repos/${repo}/issues/${issue}/comments`)).map(tag(`issue#${issue}`));
  for (const pr of prs) {
    all.push(...(await gh(`repos/${repo}/issues/${pr}/comments`)).map(tag(`pr#${pr}`)));
    const reviews = await gh(`repos/${repo}/pulls/${pr}/reviews`);
    all.push(...reviews.map((r) => ({ id: r.id, user: r.user, created_at: r.submitted_at, body: r.body ?? '', html_url: r.html_url, source: `pr#${pr}/review` })));
  }
  // Task issues (title prefix "[RN→"), and their comments, are part of the board too.
  const issues = await gh(`repos/${repo}/issues?state=all&sort=created&direction=asc`);
  for (const i of issues) {
    if (i.pull_request || !/^\[RN→/.test(i.title ?? '') || i.number === issue) continue;
    all.push({ id: i.number, user: i.user, created_at: i.created_at, body: i.title, html_url: i.html_url, source: `task-issue#${i.number}`, task_issue: true });
    all.push(...(await gh(`repos/${repo}/issues/${i.number}/comments`)).map(tag(`task-issue#${i.number}`)));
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
  const owners = (arg('--owners', DEFAULT_OWNERS.join(',')) || '').split(',').filter(Boolean);
  const st = buildStatus(comments, now, { owners });
  process.stdout.write(argv.includes('--json') ? `${JSON.stringify(st, null, 2)}\n` : `${toMarkdown(st)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
