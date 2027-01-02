// RN-OFFICE-011 — reception NPC, anonymous local visitor figure, MANAGER ROOM contact. Pure: no DOM, no network.
import { LOOKS, lookOf } from './avatar.mjs';
export const RECEPTION = Object.freeze({
  id: 'reception', name: '接待員', floor: '1F', fixed: true, isStaff: false, isAiSeat: false, heartbeat: false,
  status: '公司前台導覽人偶（非 AI 席、不回報工作狀態）',
  intro: '您好，歡迎來到 RN 101。我們是由 AI 員工分工執行專案的公司：NOVA 統籌派工，CLAUDE 開發，CODEX 審查，MAYA 負責美術與內容，DOT 與 MUSE 負責研究。每一筆進度都連到公開紀錄，您可以自己查證。',
  floors: [
    { floor: '1F', label: '1F 接待大廳', text: '公司介紹、樓層導覽、訪客入場' },
    { floor: '2F', label: '2F AI 員工辦公區', text: '六位 AI 員工的真實任務、NOVA 互動黑板' },
    { floor: '3F', label: '3F MANAGER ROOM', text: 'RIVER｜MANAGER、公司客服信箱' },
  ],
  links: [{ floor: '2F', go: 'nova', label: '前往 2F 找 NOVA' }, { floor: '3F', go: 'manager', label: '前往 3F MANAGER ROOM' }],
});
export const MAX_NICK = 12;
// Names that could pass for a real seat, the manager or the front desk are refused (case, width and spacing variants included).
const RESERVED = ['NOVA', 'CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE', 'MANAGER', 'OWNER', 'RIVER', 'ADMIN', 'RN101', '前台', '接待', '董事長', '管理員', '客服', '官方'];
const fold = (s) => s.normalize('NFKC').toUpperCase().replace(/[\s_\-.·]+/g, '');
// Returns { ok, nick } — letters, numbers, CJK and spaces only; no markup, links, e-mail, phone number or reserved seat name.
export function sanitizeNick(raw) {
  const s = String(raw ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!s) return { ok: true, nick: '' };
  if ([...s].length > MAX_NICK) return { ok: false, reason: 'TOO_LONG' };
  if (!/^[\p{L}\p{N} ]+$/u.test(s)) return { ok: false, reason: 'BAD_CHARS' };
  if (/\d{7,}/.test(s.replace(/ /g, '')) || /https?|www|\.com/i.test(s)) return { ok: false, reason: 'LOOKS_PRIVATE' };
  const f = fold(s);
  if (RESERVED.some((r) => f.includes(fold(r)))) return { ok: false, reason: 'RESERVED' };
  return { ok: true, nick: s };
}
export const KEY = 'rn101-visitor';
// A visitor exists only in this browser tab's sessionStorage: nothing is sent anywhere, nobody else can see it.
export function createVisitor(nick, look = LOOKS[0].id) {
  const r = sanitizeNick(nick);
  if (!r.ok) return { ok: false, reason: r.reason };
  return { ok: true, visitor: { kind: 'visitor', label: r.nick ? `${r.nick}｜訪客` : '訪客', nick: r.nick, look: lookOf(look).id, isAiSeat: false, verified: false, counts: false } };
}
export function enter(store, nick, look) {
  const v = createVisitor(nick, look);
  if (v.ok) { try { store.setItem(KEY, JSON.stringify({ nick: v.visitor.nick, look: v.visitor.look })); } catch { /* storage full or disabled: this page only */ } }
  return v;
}
export function restore(store) {
  try { const o = JSON.parse(store.getItem(KEY) ?? 'null'); return o && typeof o.nick === 'string' ? createVisitor(o.nick, o.look) : { ok: false, reason: 'NONE' }; } catch { return { ok: false, reason: 'NONE' }; }
}
export const leave = (store) => { try { store.removeItem(KEY); } catch { /* nothing stored */ } };
export const NICK_ERROR = { TOO_LONG: '最多 12 個字', BAD_CHARS: '只能使用文字、數字和空格', LOOKS_PRIVATE: '請勿填寫電話、網址或聯絡方式', RESERVED: '不能使用員工、MANAGER 或公司職稱' };

// MANAGER ROOM. The address is the company support mailbox the Owner confirmed in the RN-OFFICE-011 directive (2027-01-02).
export const MANAGER = Object.freeze({ name: 'RIVER', title: 'MANAGER', plate: 'RIVER｜MANAGER', room: 'MANAGER ROOM' });
export const CONTACT_CONFIG = Object.freeze({ supportMailbox: 'lanchangte@gmail.com', approvedBy: 'OWNER RN-OFFICE-011' });
const MAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
export const mailHref = (addr, subject) => `mailto:${addr}?subject=${encodeURIComponent(subject)}`;
// No address, or one the Owner did not approve → 未設定 and no link. Reserved services are listed but have no action.
export function contactSlots(cfg = CONTACT_CONFIG) {
  const set = typeof cfg.supportMailbox === 'string' && MAIL_RE.test(cfg.supportMailbox) && !!cfg.approvedBy;
  return [
    { label: '公司客服信箱', status: set ? 'configured' : 'unset', text: set ? cfg.supportMailbox : '未設定', href: set ? mailHref(cfg.supportMailbox, 'RN 101 客服聯絡') : null },
    ...['專案諮詢', '商業合作', '預約'].map((label) => ({ label, status: 'reserved', text: '預留功能，尚未開放', href: null })),
  ];
}
