// RN-OFFICE-011: HTML strings for the task card (shared by the 2D app and the 3D sheet). Everything is escaped; only
// links into the public sandbox repository become links.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TPE = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const tpe = (iso) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? `${TPE.format(new Date(t))}（台北）` : '未知'; };
const a = (url, text) => (typeof url === 'string' && /^https:\/\/github\.com\/ZHENJIFRUIT\/rn-cloud-sandbox\//.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text));
const list = (heading, rows) => (heading && rows?.length ? `<h4>${esc(heading)}</h4><ul>${rows.map((r) => `<li>${a(r.url, r.text)}<br><span class="muted">${esc(tpe(r.at))}</span></li>`).join('')}</ul>` : '');
export function cardHtml(c) {
  if (!c) return '<p class="muted">沒有任務卡資料</p>';
  const t = (label, iso) => `<dt>${esc(label)}</dt><dd>${iso ? esc(tpe(iso)) : '無紀錄／未知'}</dd>`;
  return `<div class="taskcard"><h3>${esc(c.name)}${c.taskId ? `<small>　${esc(c.taskId)}</small>` : ''}</h3>
<p>${esc(c.summary)}${c.registered ? '' : '<br><span class="muted">名稱未登記，不以任務號代替名稱</span>'}</p>
${c.note ? `<p class="muted">${esc(c.note)}</p>` : ''}
<dl><dt>現行狀態</dt><dd>${esc(c.state)}</dd><dt>目前進度</dt><dd>${esc(c.progress)}</dd>
${t('派工時間', c.dispatchAt)}${t('接單時間', c.claimedAt)}${t('終態時間', c.terminalAt)}
<dt>耗時</dt><dd>${esc(c.durationText)}</dd>
<dt>成果</dt><dd>${esc(c.outcome)}${c.prUrl ? `<br>${a(c.prUrl, '查看成果 PR')}` : ''}</dd>
<dt>下一筆</dt><dd>${c.next.url ? a(c.next.url, c.next.text) : esc(c.next.text)}</dd>
<dt>來源證據</dt><dd>${c.evidence ? a(c.evidence, 'GitHub 公開紀錄') : '沒有可連結的證據'}${c.nameSource ? `<br><span class="muted">名稱來源：${esc(c.nameSource)}</span>` : ''}</dd></dl>
${list(c.records?.heading, c.records?.rows)}
${list('已完成成果（帳本終態，新到舊）', c.completed?.map((x) => ({ text: `${x.name}${x.taskId ? `（${x.taskId}）` : ''}｜${x.durationMin == null ? '耗時未知' : `${x.durationMin} 分鐘`}${x.result ? `｜${x.result}` : ''}`, at: x.at, url: x.url })))}</div>`;
}
