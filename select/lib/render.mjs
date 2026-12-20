// RN SELECT static page rendering (pure). Input is the `site` object from catalog.validate(); every shopper-visible
// string is escaped, the only outbound links are product links that passed linkOk(), and only "live" (verified)
// products get one. No cart, payment, account, stock, tracking or third-party resource of any kind.
export const BRAND = 'RN SELECT';
export const BRAND_ZH = '好物選集';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const disclosureText = (merchant) =>
  `本站含分潤連結：透過本站連結前往${merchant}購買，RN SELECT 可能獲得佣金。價格、規格、庫存與售後以${merchant}商品頁為準；本站不販售商品、不處理付款。`;

const fmtDate = (iso) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; manifest-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";

// Pages use links relative to their own folder, except the 404 page, which can be served at any URL: it links from
// the deployment root (site.basePath, e.g. "/" or "/rn-select/").
function layout(site, { title, depth, body, desc, current, absolute = false }) {
  const r = absolute ? site.basePath : depth ? '../'.repeat(depth) : '';
  const preview = site.mode === 'preview';
  const nav = [['index.html', '全部好物', 'home'], ['disclosure.html', '分潤揭露', 'disclosure']]
    .map(([h, t, k]) => `<a class="navlink" href="${r}${h}"${current === k ? ' aria-current="page"' : ''}>${t}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="referrer" content="strict-origin-when-cross-origin">
${preview ? '<meta name="robots" content="noindex, nofollow">\n' : ''}<meta name="theme-color" content="#14301f">
<meta name="description" content="${esc(desc)}">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${r}static/site.css">
<link rel="icon" href="${r}static/icon.png">
<script src="${r}static/site.js" defer></script>
</head>
<body>
${preview ? '<div class="preview-bar" role="note">內部預覽・未公開・樣本商品不可購買</div>\n' : ''}<header class="masthead">
  <a class="brand" href="${r}index.html"><span class="brand-en">${BRAND}</span><span class="brand-zh">${BRAND_ZH}</span></a>
  <nav class="nav" aria-label="主要導覽">${nav}</nav>
</header>
<p class="disclosure-strip" role="note">${esc(disclosureText(site.merchant))}</p>
<main id="main">
${body}
</main>
<footer class="footer">
  <p class="footer-brand">${BRAND}<span>${BRAND_ZH}</span></p>
  <p>${esc(disclosureText(site.merchant))}</p>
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

function card(p, site, r) {
  const cat = site.categories.find((c) => c.id === p.category)?.name ?? '';
  const hay = `${p.name} ${p.tagline} ${cat} ${p.highlights.join(' ')}`.toLowerCase();
  return `<li class="card" data-cat="${esc(p.category)}" data-hay="${esc(hay)}">
<a class="card-link" href="${r}p/${esc(p.id)}.html">
<div class="card-media">${media(p, r)}${p.video ? '<span class="badge badge-video">短影片</span>' : ''}${p.live ? '' : '<span class="badge badge-sample">樣本・未核實</span>'}</div>
<div class="card-body"><p class="card-cat">${esc(cat)}</p><h3 class="card-name">${esc(p.name)}</h3><p class="card-tag">${esc(p.tagline)}</p><span class="card-more">查看好物</span></div>
</a>
</li>`;
}

function grid(items, site, r, id = 'grid') {
  return `<ul class="grid" id="${id}">\n${items.map((p) => card(p, site, r)).join('\n')}\n</ul>`;
}

function chips(site, r, current) {
  const all = `<a class="chip" href="${r}index.html"${current ? '' : ' aria-current="page"'}>全部</a>`;
  return `<nav class="chips" aria-label="分類">${all}${site.categories.map((c) => `<a class="chip" href="${r}c/${esc(c.id)}.html"${current === c.id ? ' aria-current="page"' : ''}>${esc(c.name)}</a>`).join('')}</nav>`;
}

const search = `<div class="search" data-search hidden>
<label class="sr" for="q">搜尋好物</label>
<input id="q" type="search" placeholder="搜尋好物、分類或關鍵字" autocomplete="off" enterkeyhint="search">
<p class="count" aria-live="polite" data-count></p>
<p class="empty" data-empty hidden>找不到符合的好物，換個關鍵字試試。</p>
</div>`;

function carousel(list, site) {
  if (list.length < 2) return '';
  const slides = list.map((p, i) => `<li class="slide" id="slide-${i}"><a class="slide-link" href="p/${esc(p.id)}.html">${media(p, '', { big: i === 0 })}<span class="slide-cap"><span class="slide-name">${esc(p.name)}</span><span class="slide-tag">${esc(p.tagline)}</span></span>${p.live ? '' : '<span class="badge badge-sample">樣本・未核實</span>'}</a></li>`).join('');
  return `<section class="section" data-hide-on-search aria-roledescription="carousel" aria-label="推薦好物">
<div class="section-head"><h2 class="section-title">推薦好物</h2><button class="rail-toggle" type="button" data-rail-toggle hidden aria-pressed="false">暫停輪播</button></div>
<p class="section-note">編輯挑選，非銷量排行。</p>
<ul class="rail" data-rail>${slides}</ul>
</section>`;
}

function videos(list, site) {
  const body = list.length
    ? `<ul class="vids">${list.map((p) => `<li><a class="vid" href="p/${esc(p.id)}.html">${p.video.poster ? `<img src="${esc(p.video.poster)}" alt="" loading="lazy" decoding="async">` : '<span class="vid-ph" aria-hidden="true"></span>'}<span class="vid-play" aria-hidden="true">▶</span><span class="vid-name">${esc(p.name)}</span></a></li>`).join('')}</ul>`
    : '<div class="vid-empty"><span class="vid-play" aria-hidden="true">▶</span><p>推薦影片準備中</p><p class="muted">影片素材權利與商品一致性核對後才會上架。</p></div>';
  return `<section class="section" data-hide-on-search><h2 class="section-title">推薦影片</h2>${body}</section>`;
}

export function renderHome(site) {
  const h = site.home;
  const title = h.heroTitle ? esc(h.heroTitle) : '精選日常好物<br>一次看懂再下單';
  const sub = h.heroSub ? esc(h.heroSub) : `共 ${site.items.length} 件好物，依分類整理；點進商品頁可前往${esc(site.merchant)}查看最新價格與規格。`;
  const body = `<section class="hero">
<p class="eyebrow">CURATED BY RN</p>
<h1>${title}</h1>
<p class="hero-sub">${sub}</p>
</section>
${chips(site, '', null)}
${search}
${carousel(h.recommend, site)}
${h.fresh.length >= 2 ? `<section class="section" data-hide-on-search><h2 class="section-title">新品上架</h2>${grid(h.fresh, site, '', 'fresh')}</section>` : ''}
${h.featured.length >= 2 ? `<section class="section" data-hide-on-search><h2 class="section-title">本週精選</h2>${grid(h.featured, site, '', 'featured')}</section>` : ''}
${videos(h.videos, site)}
<section class="section"><h2 class="section-title">全部好物</h2>${grid(site.items, site, '')}</section>`;
  return layout(site, { title: `${BRAND}｜${BRAND_ZH}`, depth: 0, body, desc: `${BRAND} ${BRAND_ZH}：精選日常好物，附清楚分潤揭露。`, current: 'home' });
}

export function renderCategory(site, cat) {
  const items = site.items.filter((p) => p.category === cat.id);
  const body = `<section class="hero hero-sm"><p class="eyebrow">CATEGORY</p><h1>${esc(cat.name)}</h1><p class="hero-sub">共 ${items.length} 件</p></section>
${chips(site, '../', cat.id)}
${search}
<section class="section">${grid(items, site, '../')}</section>`;
  return layout(site, { title: `${cat.name}｜${BRAND}`, depth: 1, body, desc: `${BRAND} ${cat.name}分類好物。` });
}

export function renderProduct(site, p) {
  const r = '../';
  const cat = site.categories.find((c) => c.id === p.category);
  const video = p.video ? `<div class="video"><video controls playsinline muted preload="none"${p.video.poster ? ` poster="${r}${esc(p.video.poster)}"` : ''}><source src="${r}${esc(p.video.src)}" type="video/mp4">您的瀏覽器無法播放影片。</video></div>` : '';
  const cta = p.live
    ? `<a class="btn" href="${esc(p.link.url)}" rel="sponsored noopener" target="_blank">前往${esc(site.merchant)}查看</a>`
    : '<span class="btn btn-disabled" aria-disabled="true">樣本・尚未上架</span>';
  const checked = p.live ? `<p class="muted">最後核對：${fmtDate(p.verified.at)}</p>` : '<p class="muted">此為內部預覽樣本，商品資訊尚未核實。</p>';
  const body = `<nav class="crumbs" aria-label="路徑"><a href="${r}index.html">全部好物</a><span aria-hidden="true">／</span><a href="${r}c/${esc(cat.id)}.html">${esc(cat.name)}</a></nav>
<article class="product">
<div class="product-media">${media(p, r, { big: true })}</div>
<div class="product-body">
<p class="card-cat">${esc(cat.name)}</p>
<h1 class="product-name">${esc(p.name)}</h1>
<p class="product-tag">${esc(p.tagline)}</p>
${p.highlights.length ? `<ul class="highlights">${p.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
${p.priceNote ? `<p class="price-note">${esc(p.priceNote)}</p>` : ''}
${video}
<div class="buy">${cta}<p class="buy-note" role="note">${esc(disclosureText(site.merchant))}</p>${checked}</div>
</div>
</article>
${p.live ? `<div class="sticky-buy"><a class="btn" href="${esc(p.link.url)}" rel="sponsored noopener" target="_blank">前往${esc(site.merchant)}查看</a><p class="sticky-note">含分潤連結・價格以商品頁為準</p></div>` : ''}`;
  return layout(site, { title: `${p.name}｜${BRAND}`, depth: 1, body, desc: `${p.name}：${p.tagline}` });
}

export function renderDisclosure(site) {
  const m = esc(site.merchant);
  const body = `<section class="hero hero-sm"><p class="eyebrow">DISCLOSURE</p><h1>分潤揭露與使用說明</h1></section>
<section class="prose">
<h2>本站是什麼</h2><p>${BRAND}${BRAND_ZH}是好物整理網站，介紹我們挑選的商品，並附上前往${m}商品頁的連結。</p>
<h2>分潤揭露</h2><p>${esc(disclosureText(site.merchant))}</p>
<h2>本站不做的事</h2><ul><li>不販售商品、不設購物車、不收款。</li><li>不需要註冊會員，不收集您的個人資料。</li><li>不使用追蹤碼或第三方廣告程式。</li></ul>
<h2>價格與規格</h2><p>頁面上的資訊為整理時的內容，實際價格、規格、優惠與庫存以${m}商品頁為準。</p>
</section>`;
  return layout(site, { title: `分潤揭露｜${BRAND}`, depth: 0, body, desc: `${BRAND} 分潤揭露與使用說明。`, current: 'disclosure' });
}

export function renderNotFound(site) {
  return layout(site, { title: `找不到頁面｜${BRAND}`, depth: 0, absolute: true, body: `<section class="hero hero-sm"><h1>找不到這個頁面</h1><p class="hero-sub"><a class="btn btn-ghost" href="${site.basePath}index.html">回到全部好物</a></p></section>`, desc: '找不到頁面' });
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
