// RN SELECT static page rendering (pure). Input is the `site` object from catalog.validate(); every shopper-visible
// string is escaped, the only outbound links are product links that passed linkOk(), and only "live" (verified)
// products get one. No cart, payment, account, stock, tracking or third-party resource of any kind.
//
// Disclosure placement (Owner/NOVA standard): no large banner on the home page; a short note on every product
// section; the standard sentence right under every buy button (and on the sticky buy bar); the full disclosure in
// the footer of every page and on disclosure.html.
export const BRAND = 'RN SELECT';
export const BRAND_ZH = '好物選集';
export const BRAND_TAG = 'Discover Something Wonderful.';
export const HERO_TITLE = '讓每一天，都有新的發現。';
export const HERO_SUB = '從世界各地，為你精選值得擁有的生活好物。';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The standard sentence (統一基本文字), used next to every buy button.
export const AFFILIATE_NOTE = '此為分潤連結，透過此連結購買，我們可能獲得佣金。';
// Short note on product sections of the home and category pages.
export const SECTION_NOTE = '本區商品含分潤連結，透過本站連結購買，我們可能獲得佣金。';
// Full disclosure: footer of every page and disclosure.html.
export const disclosureText = (merchant) =>
  `本站含分潤連結：透過本站連結前往${merchant}購買，RN SELECT 可能獲得佣金。價格、規格、庫存與售後以${merchant}商品頁為準；本站不販售商品、不處理付款。`;

const fmtDate = (iso) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
export const fmtPrice = (n) => `NT$${n.toLocaleString('en-US')}`;

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; manifest-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

// Pages use links relative to their own folder, except the 404 page, which can be served at any URL: it links from
// the deployment root (site.basePath, e.g. "/" or "/rn-select/").
function layout(site, { title, depth, body, desc, home = false, absolute = false }) {
  const r = absolute ? site.basePath : depth ? '../'.repeat(depth) : '';
  const preview = site.mode === 'preview';
  const brand = `<a class="brand" href="${r}index.html"><span class="brand-en">${BRAND}</span><span class="brand-zh">${BRAND_ZH}</span>${home ? `<span class="brand-tag">${BRAND_TAG}</span>` : ''}</a>`;
  const nav = home ? '' : `<nav class="nav" aria-label="主要導覽"><a class="navlink" href="${r}index.html#all">全部好物</a></nav>`;
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
${preview ? '<meta name="robots" content="noindex, nofollow">\n' : ''}<meta name="theme-color" content="#163d35">
<meta name="description" content="${esc(desc)}">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${r}static/site.css">
<link rel="icon" href="${r}static/icon.png">
<script src="${r}static/site.js" defer></script>
</head>
<body>
${preview ? '<div class="preview-bar" role="note">內部預覽・未公開・樣本商品不可購買</div>\n' : ''}<header class="masthead${home ? ' masthead-home' : ''}">
  ${brand}
  ${nav}
</header>
<main id="main">
${body}
</main>
<footer class="footer">
  <p class="footer-brand">${BRAND}<span>${BRAND_ZH}</span></p>
  <p class="footer-disclosure">${esc(disclosureText(site.merchant))}</p>
  <p><a href="${r}disclosure.html">分潤揭露與使用說明</a></p>
  <p class="muted">資料更新：${fmtDate(site.now)}</p>
</footer>
</body>
</html>
`;
}

function media(p, r, { big = false } = {}) {
  if (p.image) {
    return `<img src="${r}${esc(p.image.src)}" alt="${esc(p.image.alt)}" width="600" height="600" loading="${big ? 'eager' : 'lazy'}" decoding="async">`;
  }
  return `<div class="ph" aria-hidden="true"><span>${esc([...p.name][0])}</span></div>`;
}

// Badges say only what the data proves: 新品 (added in the last NEW_DAYS), 熱銷 (recorded sales evidence), 短影片,
// 示意圖 (generated image; preview only, release refuses it), 樣本・未核實 (not verified, no link).
function badges(p) {
  const b = [];
  if (p.hot) b.push('<span class="badge badge-hot">熱銷</span>');
  if (p.isNew) b.push('<span class="badge badge-new">新品</span>');
  if (p.video) b.push('<span class="badge badge-video">短影片</span>');
  if (p.image?.ai) b.push('<span class="badge badge-ai">示意圖</span>');
  const top = b.length ? `<span class="badges">${b.join('')}</span>` : '';
  return top + (p.live ? '' : '<span class="badge badge-sample">樣本・未核實</span>');
}

function priceLine(p) {
  if (p.showPrice) return `<p class="price"><span class="price-num">${fmtPrice(p.price)}</span>${p.priceNote ? `<span class="price-note">${esc(p.priceNote)}</span>` : ''}</p>`;
  if (p.live) return `<p class="price price-soft">${p.priceNote ? esc(p.priceNote) : '價格以商品頁為準'}</p>`;
  return '<p class="price price-soft">價格待核對</p>';
}

function card(p, site, r) {
  const cat = site.categories.find((c) => c.id === p.category)?.name ?? '';
  const hay = `${p.name} ${p.tagline} ${cat} ${p.highlights.join(' ')}`.toLowerCase();
  return `<li class="card" data-cat="${esc(p.category)}" data-hay="${esc(hay)}">
<a class="card-link" href="${r}p/${esc(p.id)}.html">
<div class="card-media">${media(p, r)}${badges(p)}</div>
<div class="card-body"><h3 class="card-name">${esc(p.name)}</h3><p class="card-tag">${esc(p.tagline)}</p>${priceLine(p)}</div>
</a>
</li>`;
}

function grid(items, site, r, id = 'grid') {
  return `<ul class="grid" id="${id}">\n${items.map((p) => card(p, site, r)).join('\n')}\n</ul>`;
}

function chips(site, r, current) {
  const all = `<a class="chip" href="${r}index.html#all"${current ? '' : ' aria-current="page"'}>全部</a>`;
  return `<nav class="chips" id="cats" aria-label="分類">${all}${site.categories.map((c) => `<a class="chip" href="${r}c/${esc(c.id)}.html"${current === c.id ? ' aria-current="page"' : ''}>${esc(c.name)}</a>`).join('')}</nav>`;
}

const search = `<div class="search" data-search hidden>
<label class="sr" for="q">搜尋好物</label>
<input id="q" type="search" placeholder="搜尋好物、分類或關鍵字" autocomplete="off" enterkeyhint="search">
<p class="count" aria-live="polite" data-count></p>
<p class="empty" data-empty hidden>找不到符合的好物，換個關鍵字試試。</p>
</div>`;

const head = (title, { id, more, note, extra = '' }) => `<div class="section-head"><h2 class="section-title"${id ? ` id="${id}"` : ''}>${title}</h2>${extra}${more ? `<a class="more" href="${more}">探索更多</a>` : ''}</div>${note ? `<p class="section-note">${note}</p>` : ''}`;

// Hero: a lifestyle scene. Uses layout.heroImage (rights recorded; a generated scene is labelled 情境示意圖) or, without
// one, a drawn brand scene that shows no product.
function hero(site) {
  const h = site.home;
  const img = h.heroImage;
  const fig = img
    ? `<figure class="hero-media"><img src="${esc(img.src)}" alt="${esc(img.alt)}" width="1200" height="900" loading="eager" decoding="async">${img.ai ? '<figcaption class="hero-cap">情境示意圖，非實際商品</figcaption>' : ''}</figure>`
    : '<figure class="hero-media hero-art" aria-hidden="true"><span class="art-window"></span><span class="art-light"></span><span class="art-arch"></span><span class="art-table"></span><span class="art-vase"></span><span class="art-cup"></span></figure>';
  return `<section class="hero">
${fig}
<div class="hero-copy">
<h1>${esc(h.heroTitle ?? HERO_TITLE)}</h1>
<p class="hero-sub">${esc(h.heroSub ?? HERO_SUB)}</p>
<a class="btn btn-hero" href="#all">探索今日好物</a>
</div>
</section>`;
}

function carousel(list) {
  if (list.length < 2) return '';
  const slides = list.map((p, i) => `<li class="slide" id="slide-${i}"><a class="slide-link" href="p/${esc(p.id)}.html">${media(p, '', { big: i === 0 })}${badges(p)}<span class="slide-cap"><span class="slide-name">${esc(p.name)}</span>${p.showPrice ? `<span class="slide-price">${fmtPrice(p.price)}</span>` : `<span class="slide-tag">${esc(p.tagline)}</span>`}</span></a></li>`).join('');
  return `<section class="section" data-hide-on-search aria-roledescription="carousel" aria-label="推薦好物">
${head('推薦好物', { note: `編輯挑選，非銷量排行。${SECTION_NOTE}`, extra: '<button class="rail-toggle" type="button" data-rail-toggle hidden aria-pressed="false">暫停輪播</button>' })}
<ul class="rail" data-rail>${slides}</ul>
</section>`;
}

function weekly(list, theme) {
  if (list.length < 2) return '';
  const tiles = list.map((p) => `<li class="tile"><a class="tile-link" href="p/${esc(p.id)}.html"><span class="tile-media">${media(p, '')}${badges(p)}</span><span class="tile-name">${esc(p.name)}</span></a></li>`).join('');
  return `<section class="section" data-hide-on-search aria-label="MAYA 本週精選">
${head('MAYA 本週精選', { more: '#all', note: `${theme ? `本週主題：${esc(theme)}。` : ''}${SECTION_NOTE}` })}
<ul class="tiles">${tiles}</ul>
</section>`;
}

function videos(list) {
  const body = list.length
    ? `<ul class="vids">${list.map((p) => `<li><a class="vid" href="p/${esc(p.id)}.html">${p.video.poster ? `<img src="${esc(p.video.poster)}" alt="" loading="lazy" decoding="async">` : '<span class="vid-ph" aria-hidden="true"></span>'}<span class="vid-play" aria-hidden="true">▶</span><span class="vid-name">${esc(p.name)}</span></a></li>`).join('')}</ul>`
    : '<div class="vid-empty"><span class="vid-play" aria-hidden="true">▶</span><p>推薦影片準備中</p><p class="muted">影片素材權利與商品一致性核對後才會上架。</p></div>';
  return `<section class="section section-dark" data-hide-on-search>${head('推薦影片', {})}${body}</section>`;
}

export function renderHome(site) {
  const h = site.home;
  const body = `${hero(site)}
${chips(site, '', null)}
${search}
${carousel(h.recommend)}
${h.fresh.length >= 2 ? `<section class="section" data-hide-on-search>${head('新品上架', { note: SECTION_NOTE })}${grid(h.fresh, site, '', 'fresh')}</section>` : ''}
${weekly(h.featured, h.weeklyTheme)}
${videos(h.videos)}
<section class="section">${head('全部好物', { id: 'all', note: SECTION_NOTE })}${grid(site.items, site, '')}</section>`;
  return layout(site, { title: `${BRAND}｜${BRAND_ZH}`, depth: 0, body, desc: `${BRAND} ${BRAND_ZH}：精選生活好物，附清楚分潤揭露。`, home: true });
}

export function renderCategory(site, cat) {
  const items = site.items.filter((p) => p.category === cat.id);
  const body = `<section class="band"><p class="eyebrow">CATEGORY</p><h1>${esc(cat.name)}</h1><p class="band-sub">共 ${items.length} 件</p></section>
${chips(site, '../', cat.id)}
${search}
<section class="section"><p class="section-note">${SECTION_NOTE}</p>${grid(items, site, '../')}</section>`;
  return layout(site, { title: `${cat.name}｜${BRAND}`, depth: 1, body, desc: `${BRAND} ${cat.name}分類好物。` });
}

export function renderProduct(site, p) {
  const r = '../';
  const m = esc(site.merchant);
  const cat = site.categories.find((c) => c.id === p.category);
  const video = p.video ? `<div class="video"><video controls playsinline muted preload="none"${p.video.poster ? ` poster="${r}${esc(p.video.poster)}"` : ''}><source src="${r}${esc(p.video.src)}" type="video/mp4">您的瀏覽器無法播放影片。</video></div>` : '';
  const cta = p.live
    ? `<a class="btn" href="${esc(p.link.url)}" rel="sponsored noopener" target="_blank">前往${m}查看</a>`
    : '<span class="btn btn-disabled" aria-disabled="true">樣本・尚未上架</span>';
  const checked = p.live ? `<p class="muted">最後核對：${fmtDate(p.verified.at)}</p>` : '<p class="muted">此為內部預覽樣本，商品資訊尚未核實。</p>';
  const body = `<nav class="crumbs" aria-label="路徑"><a href="${r}index.html">首頁</a><span aria-hidden="true">／</span><a href="${r}c/${esc(cat.id)}.html">${esc(cat.name)}</a></nav>
<article class="product">
<div class="product-media">${media(p, r, { big: true })}${badges(p)}</div>
<div class="product-body">
<p class="card-cat">${esc(cat.name)}</p>
<h1 class="product-name">${esc(p.name)}</h1>
${priceLine(p)}
<p class="product-tag">${esc(p.tagline)}</p>
${p.highlights.length ? `<ul class="highlights">${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
${video}
<div class="buy">${cta}<p class="buy-note" role="note">${AFFILIATE_NOTE}價格、規格與庫存以${m}商品頁為準。</p>${checked}</div>
</div>
</article>
${p.live ? `<div class="sticky-buy"><a class="btn" href="${esc(p.link.url)}" rel="sponsored noopener" target="_blank">前往${m}查看</a><p class="sticky-note">${AFFILIATE_NOTE}</p></div>` : ''}`;
  return layout(site, { title: `${p.name}｜${BRAND}`, depth: 1, body, desc: `${p.name}：${p.tagline}` });
}

export function renderDisclosure(site) {
  const m = esc(site.merchant);
  const body = `<section class="band"><p class="eyebrow">DISCLOSURE</p><h1>分潤揭露與使用說明</h1></section>
<section class="prose">
<h2>本站是什麼</h2><p>${BRAND}${BRAND_ZH}是好物整理網站，介紹我們挑選的商品，並附上前往${m}商品頁的連結。</p>
<h2>分潤揭露</h2><p>${esc(disclosureText(site.merchant))}</p><p>${AFFILIATE_NOTE}</p>
<h2>標示說明</h2><ul><li>「推薦好物」「MAYA 本週精選」為編輯挑選，不是銷量排行。</li><li>「熱銷」只用於有可查證銷量紀錄的商品。</li><li>「新品」為最近加入本站的商品。</li></ul>
<h2>本站不做的事</h2><ul><li>不販售商品、不設購物車、不收款。</li><li>不需要註冊會員，不收集您的個人資料。</li><li>不使用追蹤碼或第三方廣告程式。</li></ul>
<h2>價格與規格</h2><p>頁面上的資訊為整理時的內容，實際價格、規格、優惠與庫存以${m}商品頁為準。</p>
</section>`;
  return layout(site, { title: `分潤揭露｜${BRAND}`, depth: 0, body, desc: `${BRAND} 分潤揭露與使用說明。` });
}

export function renderNotFound(site) {
  return layout(site, { title: `找不到頁面｜${BRAND}`, depth: 0, absolute: true, body: `<section class="band"><h1>找不到這個頁面</h1><p class="band-sub"><a class="btn btn-ghost" href="${site.basePath}index.html">回到首頁</a></p></section>`, desc: '找不到頁面' });
}

// All pages of a site: [{ path, html }]
export function renderSite(site) {
  return [
    { path: 'index.html', html: renderHome(site) },
    { path: 'disclosure.html', html: renderDisclosure(site) },
    { path: '404.html', html: renderNotFound(site) },
    ...site.categories.map((c) => ({ path: `c/${c.id}.html`, html: renderCategory(site, c) })),
    ...site.items.map((p) => ({ path: `p/${p.id}.html`, html: renderProduct(site, p) })),
  ];
}
