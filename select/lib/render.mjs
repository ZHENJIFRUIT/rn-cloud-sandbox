// RN SELECT static page rendering (pure). Input is the `site` object from catalog.validate(); every shopper-visible
// string is escaped, the only outbound links are product links that passed linkOk(), and only "live" (verified)
// products get one. No cart, payment, account, stock, tracking or third-party resource of any kind.
//
// Look (V4, Owner/NOVA 2026-12-25): white, black and coral; dense product wall (4–7 per row on computers, 2 on
// phones); horizontal category bar on computers, swipeable category circles and a fixed bottom bar
// (首頁・分類・收藏・足跡) on phones. Favourites and browsing history stay in the visitor's own browser (localStorage).
//
// Disclosure placement: a short note on every product section; the standard sentence right under every buy
// button (and on the sticky buy bar); the full disclosure in the footer of every page and on disclosure.html.
import { objectArt, resetArtIds, HERO_SCENE } from './art.mjs';
export const BRAND = 'RN SELECT';
export const BRAND_ZH = 'RN 好物選集';
export const HERO_EYEBROW = 'WINTER COLLECTION';
export const HERO_TITLE = '冬日好物・精選生活';
export const HERO_SUB = '保暖穿搭｜美妝保養｜居家好物';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The standard sentence (統一基本文字), used next to every buy button.
export const AFFILIATE_NOTE = '此為分潤連結，透過此連結購買，我們可能獲得佣金。';
// Short note on product sections.
export const SECTION_NOTE = '本區商品含分潤連結，透過本站連結購買，我們可能獲得佣金。';
// Full disclosure: footer of every page and disclosure.html.
export const disclosureText = (merchant) =>
  `本站含分潤連結：透過本站連結前往${merchant}購買，RN SELECT 可能獲得佣金，不影響您支付的價格。價格、規格、庫存與售後以${merchant}商品頁為準；本站不販售商品、不處理付款與訂單。`;

const fmtDate = (iso) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const fmtMD = (iso) => { const d = new Date(Date.parse(iso) + 8 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
export const fmtPrice = (n) => `NT$${n.toLocaleString('en-US')}`;

// Cloudflare Web Analytics (optional, policy.analytics): cookie-less page-view counts. When it is off, the page loads
// nothing from any other origin.
const CF_SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';
const cspFor = (site) => {
  const cf = !!site.analytics;
  return `default-src 'none'; script-src 'self'${cf ? ' https://static.cloudflareinsights.com' : ''}; style-src 'self'; img-src 'self'; media-src 'self'; manifest-src 'self'; connect-src ${cf ? 'https://cloudflareinsights.com' : "'none'"}; base-uri 'none'; form-action 'self'; object-src 'none'`;
};
// Same form as the snippet Cloudflare's dashboard gives (module script), loaded once per page from the shell.
const beacon = (site) => (site.analytics ? `<script type="module" src="${CF_SCRIPT}" data-cf-beacon="${esc(JSON.stringify({ token: site.analytics.token }))}"></script>\n` : '');
// Public contact: an e-mail address becomes a mailto link; anything else stays plain text.
export const EMAIL_RE = /^[a-z0-9._%+-]{1,40}@[a-z0-9-]{1,30}(\.[a-z0-9-]{1,30}){1,3}$/;
const contactHtml = (c) => (EMAIL_RE.test(c) ? `<a class="contact-mail" href="mailto:${esc(c)}">${esc(c)}</a>` : `<strong>${esc(c)}</strong>`);

// Collections the engine builds on top of the catalogue categories (ids reserved in catalog.RESERVED_CATS).
export const COLLECTIONS = [
  { id: 'hot', name: '熱門推薦', icon: 'star' },
  { id: 'offers', name: '優惠專區', icon: 'tag' },
  { id: 'season', name: '季節精選', icon: 'warm' },
];

// Simple line icons (24×24, stroke = currentColor). Drawn here, so no third-party artwork or font is involved.
const P = {
  fashion: '<path d="M9 3l3 2 3-2 4 3-2 4-2-1v12H9V9L7 10 5 6z"/>',
  beauty: '<path d="M10 3h4v5h-4z"/><path d="M8 8h8v13H8z"/><path d="M8 13h8"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  pet: '<circle cx="7" cy="9" r="2"/><circle cx="17" cy="9" r="2"/><circle cx="10" cy="5" r="2"/><circle cx="14" cy="5" r="2"/><path d="M7 17c0-3 2.5-5 5-5s5 2 5 5c0 2-2 3-5 3s-5-1-5-3z"/>',
  tech: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M11 18h2"/>',
  warm: '<path d="M12 2v20M4 7l16 10M20 7L4 17"/><path d="M9 3l3 2 3-2M9 21l3-2 3 2"/>',
  kitchen: '<path d="M4 11h16v3a6 6 0 01-6 6h-4a6 6 0 01-6-6z"/><path d="M9 4c0 2 2 2 2 4M14 4c0 2 2 2 2 4"/>',
  care: '<path d="M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z"/>',
  gift: '<rect x="3" y="8" width="18" height="4"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0"/>',
  sport: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  tag: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>',
  heart: '<path d="M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
  house: '<path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
  play: '<path d="M8 5v14l11-7z"/>',
};
export const icon = (name, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${P[name] ?? ''}</svg>`;
// Category art: an original object illustration (art.mjs); line icon or first character as fallbacks.
const catIcon = (c) => (c && objectArt(c.icon)) || (c && P[c.icon] ? icon(c.icon, 'cat-ico') : `<span class="cat-letter">${esc([...(c?.name ?? '?')][0])}</span>`);

function shell(site, { title, depth, body, desc, page = '', current = null, absolute = false }) {
  const r = absolute ? site.basePath : depth ? '../'.repeat(depth) : '';
  const preview = site.mode === 'preview';
  const navItems = [{ href: 'index.html', name: '首頁', key: 'home' }, ...site.categories.map((c) => ({ href: `c/${c.id}.html`, name: c.name, key: c.id })), ...COLLECTIONS.map((c) => ({ href: `c/${c.id}.html`, name: c.name, key: c.id }))];
  const nav = navItems.map((n) => `<a class="topnav-link" href="${r}${esc(n.href)}"${current === n.key ? ' aria-current="page"' : ''}>${esc(n.name)}</a>`).join('');
  const tab = (key, href, ico, name) => `<a class="tab" href="${r}${href}"${page === key ? ' aria-current="page"' : ''}>${icon(ico)}<span>${name}</span></a>`;
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${cspFor(site)}">
<meta name="referrer" content="strict-origin-when-cross-origin">
${preview ? '<meta name="robots" content="noindex, nofollow">\n' : ''}<meta name="theme-color" content="#ffffff">
<meta name="format-detection" content="telephone=no">
<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:locale" content="zh_TW">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${r}static/site.css">
<link rel="icon" href="${r}static/icon.png">
<link rel="apple-touch-icon" href="${r}static/icon.png">
<script src="${r}static/site.js" defer></script>
${beacon(site)}</head>
<body class="page-${esc(page || 'other')}">
<a class="skip" href="#main">跳到主要內容</a>
${preview ? '<div class="preview-bar" role="note">內部預覽・未公開・樣本商品不可購買</div>\n' : ''}<header class="masthead">
<div class="mast-row">
<a class="logo" href="${r}index.html" aria-label="${BRAND} 首頁"><span class="logo-rn">RN</span><span class="logo-sel">SELECT</span></a>
<form class="search" action="${r}search.html" method="get" role="search">
<label class="sr" for="q-top">搜尋商品</label>
<input id="q-top" name="q" type="search" placeholder="搜尋商品、品類…" autocomplete="off" enterkeyhint="search" maxlength="40">
<button class="search-btn" type="submit" aria-label="搜尋">${icon('search')}</button>
</form>
<nav class="mast-icons" aria-label="快速功能"><a class="icon-btn" href="${r}search.html" aria-label="搜尋">${icon('search')}</a><a class="icon-btn" href="${r}favorites.html" aria-label="我的收藏">${icon('heart')}</a></nav>
<nav class="mast-tools" aria-label="我的">
<a class="tool" href="${r}favorites.html">${icon('heart')}<span>收藏</span></a>
<a class="tool" href="${r}history.html">${icon('clock')}<span>足跡</span></a>
</nav>
</div>
<nav class="topnav" aria-label="商品分類">${nav}</nav>
</header>
<main id="main">
${body}
</main>
<footer class="footer">
<div class="footer-inner">
<p class="footer-logo"><span class="logo-rn">RN</span> SELECT<span class="footer-zh">${BRAND_ZH}</span></p>
<nav class="footer-links" aria-label="關於本站"><a href="${r}about.html">關於我們</a><a href="${r}contact.html">聯絡我們</a><a href="${r}privacy.html">隱私政策</a><a href="${r}disclosure.html">分潤揭露</a></nav>
${site.contact ? `<p class="footer-contact">客服信箱：${contactHtml(site.contact)}</p>\n` : ''}<p class="footer-disclosure">${esc(disclosureText(site.merchant))}</p>
<p class="muted">資料更新：${fmtDate(site.now)}・© ${BRAND}</p>
</div>
</footer>
<nav class="tabbar" aria-label="快速導覽">
${tab('home', 'index.html', 'house', '首頁')}
${tab('categories', 'categories.html', 'grid', '分類')}
${tab('favorites', 'favorites.html', 'heart', '收藏')}
${tab('history', 'history.html', 'clock', '足跡')}
</nav>
</body>
</html>
`;
}

const catOf = (site, p) => site.categories.find((c) => c.id === p.category);

// Product media: the catalogue image (rights recorded) or, without one, a drawn category tile. The tile is plainly an
// icon, never a picture that could pass for the product.
function media(p, site, r, { big = false } = {}) {
  if (p.image) return `<img src="${r}${esc(p.image.src)}" alt="${esc(p.image.alt)}" width="600" height="600" loading="${big ? 'eager' : 'lazy'}" decoding="async">`;
  const c = catOf(site, p);
  // Deliberately a plain line icon, not the object illustration: a drawn coat or lipstick could be mistaken for the product.
  const line = c && P[c.icon] ? icon(c.icon, 'cat-ico') : `<span class="cat-letter">${esc([...(c?.name ?? '?')][0])}</span>`;
  return `<div class="ph ph-${esc(c?.icon ?? 'none')}" role="img" aria-label="${esc(c?.name ?? '')}分類圖示（非商品照片）">${line}<span class="ph-note">商品圖片請見${esc(site.merchant)}頁面</span></div>`;
}

// Badges say only what the data proves: 熱銷 (recorded sales evidence), 優惠 (recorded running offer), 新品 (added in
// the last NEW_DAYS), 影音, 示意圖 (generated image; preview only, release refuses it), 樣本・未核實.
function badges(p) {
  const b = [];
  if (p.hot) b.push('<span class="badge badge-hot">熱銷</span>');
  if (p.onOffer) b.push('<span class="badge badge-offer">優惠</span>');
  if (p.isNew) b.push('<span class="badge badge-new">新品</span>');
  if (p.video) b.push('<span class="badge badge-video">影音</span>');
  if (p.image?.ai) b.push('<span class="badge badge-ai">示意圖</span>');
  if (!p.live) b.push('<span class="badge badge-sample">樣本・未核實</span>');
  return b.length ? `<span class="badges">${b.join('')}</span>` : '';
}

function priceLine(p, site, { long = false } = {}) {
  const m = esc(site.merchant);
  if (p.showPrice) return `<p class="price"><span class="price-num">${fmtPrice(p.price)}</span><span class="price-note">${fmtMD(p.priceAt)} ${m}標價${long ? '，實際以商品頁為準' : ''}</span></p>`;
  if (p.live) return `<p class="price price-soft">${p.priceNote ? esc(p.priceNote) : `價格以${m}商品頁為準`}</p>`;
  return '<p class="price price-soft">價格待核對</p>';
}

const favBtn = (p) => `<button class="fav" type="button" data-fav="${esc(p.id)}" aria-pressed="false" aria-label="收藏 ${esc(p.name)}" hidden>${icon('heart')}</button>`;

function card(p, site, r, hidden = false) {
  const c = catOf(site, p);
  const hay = `${p.name} ${p.tagline} ${c?.name ?? ''} ${p.highlights.join(' ')} ${(p.keywords ?? []).join(' ')}`.toLowerCase();
  return `<li class="card" data-id="${esc(p.id)}" data-hay="${esc(hay)}"${hidden ? ' hidden' : ''}>
<a class="card-link" href="${r}p/${esc(p.id)}.html">
<div class="card-media">${media(p, site, r)}${badges(p)}</div>
<div class="card-body"><h3 class="card-name">${esc(p.name)}</h3><p class="card-tag">${esc(p.tagline)}</p>${priceLine(p, site)}<span class="card-cta">查看商品</span></div>
</a>
${favBtn(p)}
</li>`;
}

const grid = (items, site, r, attrs = '', hidden = false) => `<ul class="grid"${attrs}>\n${items.map((p) => card(p, site, r, hidden)).join('\n')}\n</ul>`;

const head = (title, { en, more, note, id } = {}) => `<div class="section-head"><h2 class="section-title"${id ? ` id="${id}"` : ''}>${title}${en ? `<span class="section-en">${en}</span>` : ''}</h2>${more ? `<a class="more" href="${more}">查看全部 ›</a>` : ''}</div>${note ? `<p class="section-note">${note}</p>` : ''}`;

function section(title, list, site, r, opts = {}) {
  if (!list.length) return '';
  return `<section class="section">${head(title, opts)}${grid(list, site, r)}</section>`;
}

// Hero: seasonal campaign (text from layout.json, image optional with rights recorded). Without an image it is a drawn
// winter scene that shows no product.
function hero(site) {
  const h = site.home;
  const img = h.heroImage;
  const art = img
    ? `<img class="hero-img" src="${esc(img.src)}" alt="${esc(img.alt)}" width="1200" height="600" loading="eager" decoding="async">${img.ai ? '<span class="hero-cap">情境示意圖，非實際商品</span>' : ''}`
    : `<span class="hero-art" aria-hidden="true">${HERO_SCENE}</span>`;
  return `<section class="hero">
${art}
<div class="hero-copy">
<p class="hero-eyebrow">❄ ${esc(h.heroEyebrow ?? HERO_EYEBROW)}</p>
<h1 class="hero-title">${esc(h.heroTitle ?? HERO_TITLE)}</h1>
<p class="hero-sub">${esc(h.heroSub ?? HERO_SUB)}</p>
<a class="btn btn-hero" href="c/season.html">查看商品 ›</a>
</div>
</section>`;
}

function circles(site, r) {
  const all = [...site.categories, ...COLLECTIONS];
  return `<nav class="circles" aria-label="分類">${all.map((c) => `<a class="circle" href="${r}c/${esc(c.id)}.html"><span class="circle-ico">${catIcon(c)}</span><span class="circle-name">${esc(c.name)}</span></a>`).join('')}</nav>`;
}

function videos(list) {
  const body = list.length
    ? `<ul class="vids">${list.map((p) => `<li><a class="vid" href="p/${esc(p.id)}.html">${p.video.poster ? `<img src="${esc(p.video.poster)}" alt="" loading="lazy" decoding="async">` : '<span class="vid-ph" aria-hidden="true"></span>'}<span class="vid-play" aria-hidden="true">${icon('play')}</span><span class="vid-name">${esc(p.name)}</span></a></li>`).join('')}</ul>`
    : `<div class="vid-empty">${icon('play', 'vid-empty-ico')}<p>短影音準備中</p><p class="muted">影片素材的使用權與商品一致性核對完成後才會上架。</p></div>`;
  return `<section class="section">${head('短影音', { en: 'VIDEOS' })}${body}</section>`;
}

export function renderHome(site) {
  const h = site.home;
  const body = `${hero(site)}
${circles(site, '')}
${section('熱門推薦', h.recommend, site, '', { en: 'TRENDING NOW', more: 'c/hot.html', note: `編輯推薦，非銷量排行。${SECTION_NOTE}` })}
${videos(h.videos)}
${section('新品上架', h.fresh, site, '', { en: 'NEW IN', note: SECTION_NOTE })}
${section('優惠專區', h.offers, site, '', { en: 'DEALS', more: 'c/offers.html', note: `優惠內容與期限以商品頁為準。${SECTION_NOTE}` })}
${section(esc(h.seasonTitle ?? '季節精選'), h.seasonal, site, '', { en: 'SEASONAL', more: 'c/season.html', note: SECTION_NOTE })}
<section class="section">${head('全部商品', { en: 'ALL', id: 'all', note: SECTION_NOTE })}${grid(site.items, site, '')}</section>`;
  return shell(site, { title: `${BRAND}｜${BRAND_ZH}`, depth: 0, body, page: 'home', current: 'home', desc: `${BRAND} ${BRAND_ZH}：女裝、美妝、居家、寵物、3C 精選好物，點擊前往${site.merchant}購買。` });
}

function listPage(site, { key, title, items, note, empty, path }) {
  const body = `<section class="band"><h1>${esc(title)}</h1><p class="band-sub">共 ${items.length} 件</p></section>
${circles(site, '../')}
<section class="section">${items.length ? `<p class="section-note">${note}</p>${grid(items, site, '../')}` : `<p class="empty-state">${empty}</p><p class="empty-state"><a class="btn btn-ghost" href="../index.html">回首頁逛逛</a></p>`}</section>`;
  return { path, html: shell(site, { title: `${title}｜${BRAND}`, depth: 1, body, page: 'list', current: key, desc: `${BRAND} ${title}：精選好物。` }) };
}

export const renderCategory = (site, cat) => listPage(site, { key: cat.id, title: cat.name, path: `c/${cat.id}.html`, items: site.items.filter((p) => p.category === cat.id), note: SECTION_NOTE, empty: '這個分類的商品正在挑選中，很快就會上架。' }).html;

function collectionPages(site) {
  const h = site.home;
  return [
    listPage(site, { key: 'hot', title: '熱門推薦', path: 'c/hot.html', items: h.recommend, note: `編輯推薦，非銷量排行。${SECTION_NOTE}`, empty: '推薦商品整理中。' }),
    listPage(site, { key: 'offers', title: '優惠專區', path: 'c/offers.html', items: h.offers, note: `優惠內容與期限以商品頁為準。${SECTION_NOTE}`, empty: '目前沒有經核實的優惠活動。我們只列出確認過內容與期限的優惠。' }),
    listPage(site, { key: 'season', title: h.seasonTitle ?? '季節精選', path: 'c/season.html', items: h.seasonal.length ? h.seasonal : site.items, note: SECTION_NOTE, empty: '季節精選整理中。' }),
  ];
}

export function renderProduct(site, p) {
  const r = '../';
  const m = esc(site.merchant);
  const cat = catOf(site, p);
  const video = p.video ? `<div class="video"><video controls playsinline muted preload="metadata"${p.video.poster ? ` poster="${r}${esc(p.video.poster)}"` : ''}><source src="${r}${esc(p.video.src)}" type="video/mp4">您的瀏覽器無法播放影片。</video></div>` : '';
  const buy = () => `<a class="btn btn-buy" href="${esc(p.link.url)}" rel="sponsored noopener" target="_blank">前往${m}購買 ${icon('out')}</a>`;
  const cta = p.live ? buy() : '<span class="btn btn-disabled" aria-disabled="true">樣本・尚未上架</span>';
  const checked = p.live ? `<p class="muted">本站最後核對：${fmtDate(p.verified.at)}</p>` : '<p class="muted">此為內部預覽樣本，商品資訊尚未核實。</p>';
  const related = site.items.filter((x) => x.category === p.category && x.id !== p.id).slice(0, 12);
  const body = `<nav class="crumbs" aria-label="路徑"><a href="${r}index.html">首頁</a><span aria-hidden="true">›</span><a href="${r}c/${esc(cat.id)}.html">${esc(cat.name)}</a></nav>
<article class="product" data-view="${esc(p.id)}">
<div class="product-media">${media(p, site, r, { big: true })}${badges(p)}</div>
<div class="product-body">
<p class="product-cat">${esc(cat.name)}</p>
<h1 class="product-name">${esc(p.name)}</h1>
${priceLine(p, site, { long: true })}
${p.onOffer ? `<p class="offer">優惠：${esc(p.offer.text)}（至 ${fmtDate(p.offer.until)}，以商品頁為準）</p>` : ''}
<p class="product-tag">${esc(p.tagline)}</p>
${p.highlights.length ? `<ul class="highlights">${p.highlights.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
<div class="buy">${cta}<button class="btn btn-ghost fav-big" type="button" data-fav="${esc(p.id)}" aria-pressed="false" hidden>${icon('heart')}<span data-fav-label>加入收藏</span></button></div>
<p class="buy-note" role="note">${AFFILIATE_NOTE}價格、規格、庫存與售後以${m}商品頁為準。</p>
${checked}
${video}
</div>
</article>
${related.length ? section('同類推薦', related, site, r, { note: SECTION_NOTE }) : ''}
${p.live ? `<div class="sticky-buy">${buy()}<p class="sticky-note">${AFFILIATE_NOTE}</p></div>` : ''}`;
  return shell(site, { title: `${p.name}｜${BRAND}`, depth: 1, body, page: 'product', current: cat.id, desc: `${p.name}：${p.tagline}` });
}

// Lists kept in the visitor's browser. Every product card is in the page (hidden); site.js shows the saved ones in order.
function localPage(site, { key, title, empty, path }) {
  const body = `<section class="band"><h1>${title}</h1><p class="band-sub">只存在這台裝置的瀏覽器中，本站收不到。</p></section>
<section class="section" data-local="${key}">
<p class="empty-state" data-local-empty>${empty}</p>
<noscript><p class="empty-state">需要開啟 JavaScript 才能使用${title}。</p></noscript>
${grid(site.items, site, '', ' data-local-grid', true)}
<p class="local-tools" data-local-tools hidden><button class="btn btn-ghost" type="button" data-local-clear>清除${title}</button></p>
</section>`;
  return { path, html: shell(site, { title: `${title}｜${BRAND}`, depth: 0, body, page: key, desc: `${BRAND} ${title}` }) };
}

function searchPage(site) {
  const body = `<section class="band"><h1>搜尋商品</h1></section>
<section class="section" data-search-page>
<form class="search search-page" action="search.html" method="get" role="search"><label class="sr" for="q-page">搜尋商品</label><input id="q-page" name="q" type="search" placeholder="輸入商品、品牌或分類" autocomplete="off" enterkeyhint="search" maxlength="40"><button class="search-btn" type="submit" aria-label="搜尋">${icon('search')}</button></form>
<p class="count" aria-live="polite" data-count></p>
<p class="empty-state" data-empty hidden>找不到符合的商品，換個關鍵字試試。</p>
${grid(site.items, site, '', ' data-search-grid')}
</section>`;
  return { path: 'search.html', html: shell(site, { title: `搜尋｜${BRAND}`, depth: 0, body, page: 'search', desc: `${BRAND} 商品搜尋` }) };
}

function categoriesPage(site) {
  const row = (c, n) => `<li><a class="cat-row" href="c/${esc(c.id)}.html"><span class="circle-ico">${catIcon(c)}</span><span class="cat-row-name">${esc(c.name)}</span>${n == null ? '' : `<span class="cat-row-n">${n} 件</span>`}<span aria-hidden="true">›</span></a></li>`;
  const body = `<section class="band"><h1>全部分類</h1></section>
<section class="section"><ul class="cat-list">${site.categories.map((c) => row(c, c.count)).join('')}</ul>
<h2 class="section-title cat-sub">精選專區</h2><ul class="cat-list">${COLLECTIONS.map((c) => row(c, null)).join('')}</ul></section>`;
  return { path: 'categories.html', html: shell(site, { title: `分類｜${BRAND}`, depth: 0, body, page: 'categories', desc: `${BRAND} 全部分類` }) };
}

function prosePage(site, { path, title, en, sections, page }) {
  const body = `<section class="band"><p class="eyebrow">${en}</p><h1>${title}</h1></section>
<section class="prose">${sections}</section>`;
  return { path, html: shell(site, { title: `${title}｜${BRAND}`, depth: 0, body, page, desc: `${BRAND} ${title}` }) };
}

export function renderDisclosure(site) {
  const m = esc(site.merchant);
  return prosePage(site, { path: 'disclosure.html', title: '分潤揭露與使用說明', en: 'DISCLOSURE', page: 'disclosure', sections: `
<h2>分潤揭露</h2><p>${esc(disclosureText(site.merchant))}</p><p>${AFFILIATE_NOTE}</p>
<h2>購買流程</h2><p>${BRAND} 是選品與導購網站。點擊「前往${m}購買」後，您會到${m}的商品頁，並在${m}完成下單、付款與配送。本站不販售商品，也不處理付款、物流、訂單或信用卡資料。</p>
<h2>標示說明</h2><ul><li>「熱門推薦」為編輯推薦，不是銷量排行。</li><li>「熱銷」只用於有可查證銷售紀錄的商品。</li><li>「優惠」只用於已核對內容與期限的活動。</li><li>「新品」為最近加入本站的商品。</li><li>沒有授權商品照片時，本站以分類圖示代替，圖示不是商品照片。</li></ul>
<h2>價格與規格</h2><p>價格旁會標示我們從${m}讀取的日期。價格、規格、優惠與庫存可能隨時變動，請以${m}商品頁為準。</p>`}).html;
}

function aboutPage(site) {
  const m = esc(site.merchant);
  return prosePage(site, { path: 'about.html', title: '關於我們', en: 'ABOUT', page: 'about', sections: `
<p>${BRAND}（${BRAND_ZH}）是為台灣消費者整理生活好物的選品網站，涵蓋女裝時尚、美妝保養、居家生活、寵物用品與 3C 家電。</p>
<h2>我們怎麼選</h2><ul><li>只介紹在${m}上找得到的真實商品，連結逐一核對。</li><li>不捏造價格、銷量、折扣或評價。</li><li>商品資訊以賣場頁面為準，我們標示資料讀取的日期。</li></ul>
<h2>我們如何營運</h2><p>本站透過分潤連結獲得佣金，以此維持網站營運。詳見<a href="disclosure.html">分潤揭露</a>。</p>
<h2>聯絡我們</h2>${site.contact ? `<p>客服信箱：${contactHtml(site.contact)}（網站與合作問題；訂單請洽${m}）</p>` : '<p>對外聯絡信箱設定中。</p>'}`});
}

function contactPage(site) {
  const m = esc(site.merchant);
  return prosePage(site, { path: 'contact.html', title: '聯絡我們', en: 'CONTACT', page: 'contact', sections: `
${site.contact ? `<p>客服信箱：${contactHtml(site.contact)}</p><p>網站問題、商品資訊更正與合作提案，歡迎來信。</p>` : '<p>對外聯絡信箱設定中，開通後會公布在這裡。</p>'}
<h2>訂單與售後</h2><p>本站不經手訂單。商品、出貨、退換貨與付款問題，請在${m}的訂單頁直接聯絡賣家或${m}客服。</p>
<h2>商品資訊有誤？</h2><p>若您發現本站的商品資訊與${m}頁面不一致，一律以${m}頁面為準；也歡迎告訴我們，我們會盡快更正。</p>`});
}

function privacyPage(site) {
  const m = esc(site.merchant);
  return prosePage(site, { path: 'privacy.html', title: '隱私政策', en: 'PRIVACY', page: 'privacy', sections: `
<h2>我們不收集個人資料</h2><p>本站沒有會員、表單、購物車或付款功能，不要求您提供姓名、電話、地址或信用卡資料，也不使用 Cookie 或第三方廣告程式。</p>
${site.analytics ? '<h2>瀏覽統計</h2><p>本站使用 Cloudflare Web Analytics 統計頁面瀏覽次數。它不使用 Cookie、不建立個人檔案、不跨網站追蹤，只彙整匿名的瀏覽量、來源網站與裝置類型等總數。</p>' : '<h2>瀏覽統計</h2><p>本站目前沒有使用任何瀏覽統計或追蹤程式。</p>'}
<h2>收藏與足跡</h2><p>「收藏」與「足跡」只存在您這台裝置的瀏覽器（localStorage）中，不會傳送給本站。您可以在收藏或足跡頁面一鍵清除，或清除瀏覽器資料。</p>
<h2>網站主機</h2><p>本站為靜態網站，由網站主機服務商提供。主機商可能依其政策記錄基本連線資訊（例如 IP 位址與時間）以維持服務與安全。</p>
<h2>前往${m}之後</h2><p>點擊購買連結後，您會離開本站進入${m}。${m}如何處理您的資料，請參閱${m}的隱私權政策。分潤連結可能讓${m}得知您是經由本站前往。</p>
<h2>政策更新</h2><p>本政策如有更新，會公布在此頁面。最後更新：${fmtDate(site.now)}。</p>`});
}

export function renderNotFound(site) {
  return shell(site, { title: `找不到頁面｜${BRAND}`, depth: 0, absolute: true, body: `<section class="band"><h1>找不到這個頁面</h1><p class="band-sub"><a class="btn btn-ghost" href="${site.basePath}index.html">回到首頁</a></p></section>`, desc: '找不到頁面' });
}

// All pages of a site: [{ path, html }]
export function renderSite(site) {
  resetArtIds();
  return [
    { path: 'index.html', html: renderHome(site) },
    { path: 'disclosure.html', html: renderDisclosure(site) },
    aboutPage(site), contactPage(site), privacyPage(site), searchPage(site), categoriesPage(site),
    localPage(site, { key: 'favorites', title: '我的收藏', path: 'favorites.html', empty: '還沒有收藏的商品。在商品上按 ♡ 就能加入收藏。' }),
    localPage(site, { key: 'history', title: '瀏覽足跡', path: 'history.html', empty: '還沒有瀏覽紀錄。看過的商品會出現在這裡（最多 50 件）。' }),
    { path: '404.html', html: renderNotFound(site) },
    ...site.categories.map((c) => ({ path: `c/${c.id}.html`, html: renderCategory(site, c) })),
    ...collectionPages(site),
    ...site.items.map((p) => ({ path: `p/${p.id}.html`, html: renderProduct(site, p) })),
  ];
}
