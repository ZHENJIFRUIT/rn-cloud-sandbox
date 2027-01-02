// RN-OFFICE-011 — reception NPC, anonymous local visitor figure, MANAGER ROOM contact slot. Pure: no DOM, no network.
export const RECEPTION = Object.freeze({
  id: 'reception', name: '前台導覽', floor: '1F', fixed: true, isStaff: false, isAiSeat: false, heartbeat: false,
  status: '公司前台導覽 NPC（非 AI 席、非員工）',
  intro: 'RN 101：1F 接待大廳；2F AI 員工辦公區（NOVA 與各席）；3F MANAGER ROOM。',
  links: [{ floor: '2F', label: '前往 2F 找 NOVA' }, { floor: '3F', label: '前往 3F MANAGER ROOM' }],
});
export const MAX_NICK = 12;
// Names that could pass for a real seat or the manager are refused (case, width and spacing variants included).
const RESERVED = ['NOVA', 'CLAUDE', 'CODEX', 'MAYA', 'DOT', 'MUSE', 'MANAGER', 'OWNER', 'RIVER', 'ADMIN', '前台', '董事長', '管理員', '客服'];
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
// A visitor exists only in this browser's sessionStorage: nothing is sent anywhere.
export function createVisitor(nick) {
  const r = sanitizeNick(nick);
  if (!r.ok) return { ok: false, reason: r.reason };
  return { ok: true, visitor: { kind: 'visitor', label: `${r.nick || '訪客'}｜訪客`, nick: r.nick, floor: '1F', isAiSeat: false, verified: false, counts: false } };
}
export function enter(store, nick) {
  const v = createVisitor(nick);
  if (v.ok) store.setItem(KEY, JSON.stringify({ nick: v.visitor.nick }));
  return v;
}
export function restore(store) {
  try { const o = JSON.parse(store.getItem(KEY) ?? 'null'); return o && typeof o.nick === 'string' ? createVisitor(o.nick) : { ok: false, reason: 'NONE' }; } catch { return { ok: false, reason: 'NONE' }; }
}
export const leave = (store) => { try { store.removeItem(KEY); } catch { /* nothing stored */ } };
export const WALK = { '1F': { x: [-4, 4], z: [-2, 3] }, '2F': { x: [-4, 4], z: [-2, 3] }, '3F': { x: [-3, 3], z: [-1, 2] } };
export const moveTo = (v, floor, x, z) => {
  const a = WALK[floor];
  if (!a) return v;
  return { ...v, floor, x: Math.min(a.x[1], Math.max(a.x[0], x)), z: Math.min(a.z[1], Math.max(a.z[0], z)) };
};
// MANAGER ROOM contact slot: no RN customer-service address has been confirmed by the Owner → 未設定.
export const CONTACT_CONFIG = Object.freeze({ supportMailbox: null, approvedBy: null });
export function contactSlots(cfg = CONTACT_CONFIG) {
  const set = typeof cfg.supportMailbox === 'string' && cfg.supportMailbox !== '' && cfg.approvedBy != null;
  return [
    { label: '公司客服信箱', status: set ? 'configured' : 'unset', text: set ? '已設定' : '未設定（尚未收到 Owner 確認的 RN 客服地址）', href: null },
    { label: '聯絡 MANAGER', status: 'unset', text: '未設定（不收集資料、不寄送）', href: null },
  ];
}
