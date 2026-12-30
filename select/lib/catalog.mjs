// RN SELECT catalog rules (pure, no I/O). The public repository holds this engine only: no product, merchant
// name, merchant domain or affiliate link lives here. The real catalog and the link policy (merchant name and
// allowed link hosts) live in the private asset repository, which only the Owner account can write.
//
// Publication gate, in one place:
//   release  — only status "verified" products, each with a link, a verification by OWNER, NOVA or CLAUDE (CLAUDE
//              must cite its evidence in verified.ref; CODEX reviews it) no older than
//              VERIFY_MAX_DAYS, every check true, and media rights recorded. Any problem on a verified product fails
//              the whole build (fail closed); draft/candidate/retired products are left out.
//   preview  — verified + candidate products; candidates are labelled 樣本・未核實 and never get a clickable link.
// RN-SELECT-SAFETY-001: emergency SKU hold until independently reviewed reinstatement.
// The exact ID is already public in the generated storefront. No private catalog fields here.
// A new build must not resurrect this held SKU even if an older private catalog marks it verified.
export const SAFETY_HOLDS = Object.freeze(['RS-0101']);
export const CATALOG_SCHEMA = 'rn-select-catalog/1';
export const POLICY_SCHEMA = 'rn-select-policy/1';
export const MAX_PRODUCTS = 200; // target is 100; headroom for retired entries
export const MAX_CATEGORIES = 20;
export const VERIFY_MAX_DAYS = 30;
export const NEW_DAYS = 14;
export const STATUSES = ['draft', 'candidate', 'verified', 'retired'];
export const TYPES = ['traffic', 'conversion', 'revenue']; // internal (引流/成交/收益); never rendered to shoppers
export const VERIFIERS = ['OWNER', 'NOVA']; // sales evidence (熱銷) and offers: human seats only
export const VERIFY_BY = ['OWNER', 'NOVA', 'CLAUDE']; // product verification; CLAUDE must give verified.ref
// Collections built by the engine (not catalogue categories): their ids may not be used by a category.
export const RESERVED_CATS = ['all', 'hot', 'offers', 'season', 'new', 'video'];
// Category icons the renderer can draw (category.icon); without one a category shows its first character.
export const ICONS = ['fashion', 'beauty', 'home', 'pet', 'tech', 'warm', 'kitchen', 'care', 'gift', 'sport'];
export const CHECKS = ['link', 'spec', 'price', 'media'];
export const LICENSE_BASES = ['own', 'permitted', 'licensed'];
export const ID_RE = /^RS-\d{4}$/;
export const CAT_RE = /^[a-z][a-z0-9-]{1,31}$/;
export const ASSET_RE = /^assets\/[a-z0-9][a-z0-9_-]{0,63}\.(jpg|jpeg|png|webp|mp4)$/;
export const HOST_RE = /^(?=.{4,63}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const URLISH = /(https?:|www\.|:\/\/)/i;
const CTRL = /[\u0000-\u001f\u007f\u2028\u2029]/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keysOk = (o, req, opt = []) => Object.keys(o).every((k) => req.includes(k) || opt.includes(k)) && req.every((k) => k in o);
export const isoOk = (s) => typeof s === 'string' && ISO_RE.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 19) === s.slice(0, 19);
// Shopper-visible text: bounded, single line, no control characters and no embedded links (links come from link.url only).
export const textOk = (s, max, min = 1) => typeof s === 'string' && s.trim() === s && [...s].length >= min && [...s].length <= max && !CTRL.test(s) && !URLISH.test(s);

export function checkPolicy(p) {
  const errs = [];
  if (!isObj(p) || !keysOk(p, ['schema', 'merchantName', 'hosts'], ['market', 'currency', 'lang', 'contact', 'analytics', 'affiliateId'])) return { ok: false, errs: ['POLICY_SHAPE'] };
  // analytics: optional, off by default. Only Cloudflare Web Analytics (free, no cookies, no personal data); the token is
  // the public beacon token shown in the page, never a secret API token.
  if ('analytics' in p && !(isObj(p.analytics) && keysOk(p.analytics, ['provider', 'token']) && p.analytics.provider === 'cloudflare'
    && typeof p.analytics.token === 'string' && /^[a-f0-9]{32}$/.test(p.analytics.token))) errs.push('POLICY_ANALYTICS');
  // contact: optional public contact line (footer, 關於我們, 聯絡我們). An e-mail address is rendered as a mailto link;
  // anything else as plain text. Never a web link.
  if ('contact' in p && !textOk(p.contact, 60)) errs.push('POLICY_CONTACT');
  // affiliateId: the account's own affiliate id (digits). Used only by the link tool to refuse any other id; never rendered.
  if ('affiliateId' in p && !(typeof p.affiliateId === 'string' && /^\d{5,20}$/.test(p.affiliateId))) errs.push('POLICY_AFFILIATE_ID');
  if (p.schema !== POLICY_SCHEMA) errs.push('POLICY_SCHEMA');
  if (!textOk(p.merchantName, 12)) errs.push('POLICY_MERCHANT');
  if (!Array.isArray(p.hosts) || p.hosts.length < 1 || p.hosts.length > 5 || !p.hosts.every((h) => typeof h === 'string' && HOST_RE.test(h)) || new Set(p.hosts).size !== p.hosts.length) errs.push('POLICY_HOSTS');
  marketKeysOk(p, errs, 'POLICY_');
  return { ok: !errs.length, errs };
}

// The only links the site ever renders: https, an exact allowed host, default port, no credentials, bounded length.
export function linkOk(url, policy) {
  if (typeof url !== 'string' || url.length > 300 || /[\s"'<>\\`]/.test(url)) return false;
  let u; try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && u.port === '' && policy.hosts.includes(u.hostname) && u.href === url;
}

function checkMedia(m, kind, errs, pre) {
  const req = kind === 'image' ? ['src', 'alt', 'license'] : ['src', 'license'];
  if (!isObj(m) || !keysOk(m, req, kind === 'video' ? ['poster'] : ['ai'])) { errs.push(`${pre}${kind.toUpperCase()}_SHAPE`); return; }
  const ext = kind === 'image' ? /\.(jpg|jpeg|png|webp)$/ : /\.mp4$/;
  if (typeof m.src !== 'string' || !ASSET_RE.test(m.src) || !ext.test(m.src)) errs.push(`${pre}${kind.toUpperCase()}_SRC`);
  if (kind === 'image' && !textOk(m.alt, 60)) errs.push(`${pre}IMAGE_ALT`);
  // ai: true marks a generated image. Allowed only as a labelled scene (hero, preview); never as a released product photo.
  if (kind === 'image' && 'ai' in m && typeof m.ai !== 'boolean') errs.push(`${pre}IMAGE_AI`);
  if (kind === 'video' && 'poster' in m && (typeof m.poster !== 'string' || !ASSET_RE.test(m.poster) || !/\.(jpg|jpeg|png|webp)$/.test(m.poster))) errs.push(`${pre}VIDEO_POSTER`);
  const l = m.license;
  if (!isObj(l) || !keysOk(l, ['basis', 'ref']) || !LICENSE_BASES.includes(l.basis) || !textOk(l.ref, 80)) errs.push(`${pre}${kind.toUpperCase()}_LICENSE`);
}

// Shape and content of one product, independent of mode.
export function checkProduct(p, cats, policy) {
  const errs = [];
  const pre = `${isObj(p) && ID_RE.test(p.id ?? '') ? p.id : '?'}:`;
  const req = ['id', 'status', 'name', 'category', 'type', 'tagline', 'highlights', 'addedAt'];
  const opt = ['priceNote', 'price', 'priceAt', 'offer', 'hot', 'image', 'video', 'link', 'verified', 'rank', 'market', 'currency', 'lang', 'keywords'];
  if (!isObj(p) || !keysOk(p, req, opt)) return [`${pre}SHAPE`];
  if (!ID_RE.test(p.id)) errs.push(`${pre}ID`);
  if (!STATUSES.includes(p.status)) errs.push(`${pre}STATUS`);
  if (!textOk(p.name, 40)) errs.push(`${pre}NAME`);
  if (!cats.has(p.category)) errs.push(`${pre}CATEGORY`);
  if (!TYPES.includes(p.type)) errs.push(`${pre}TYPE`);
  if (!textOk(p.tagline, 60)) errs.push(`${pre}TAGLINE`);
  if (!Array.isArray(p.highlights) || p.highlights.length > 5 || !p.highlights.every((h) => textOk(h, 40))) errs.push(`${pre}HIGHLIGHTS`);
  if (!isoOk(p.addedAt)) errs.push(`${pre}ADDED_AT`);
  if ('priceNote' in p && !textOk(p.priceNote, 30)) errs.push(`${pre}PRICE_NOTE`);
  // keywords: extra search terms (not shown on the page), up to 10, each up to 12 characters.
  if ('keywords' in p && !(Array.isArray(p.keywords) && p.keywords.length <= 10 && p.keywords.every((k) => textOk(k, 12)))) errs.push(`${pre}KEYWORDS`);
  // price: whole units of the product currency (default TWD); shown only on live products, whose price check is true.
  if ('price' in p && !(Number.isInteger(p.price) && p.price >= 1 && p.price <= 9999999)) errs.push(`${pre}PRICE`);
  // priceAt: when the price was read from the merchant. Shown next to the price ("12/17 <merchant>標價"); a price older than
  // VERIFY_MAX_DAYS is not shown. A price without priceAt is not allowed (a price must say when it was true).
  if ('priceAt' in p && !isoOk(p.priceAt)) errs.push(`${pre}PRICE_AT`);
  if ('price' in p && !('priceAt' in p)) errs.push(`${pre}PRICE_NO_DATE`);
  // offer: the only way into 優惠專區. Recorded by OWNER/NOVA from the merchant page, with an end time; text is shown.
  if ('offer' in p) {
    const o = p.offer;
    if (!isObj(o) || !keysOk(o, ['by', 'at', 'until', 'text']) || !VERIFIERS.includes(o.by) || !isoOk(o.at) || !isoOk(o.until)
      || Date.parse(o.until) <= Date.parse(o.at) || !textOk(o.text, 20)) errs.push(`${pre}OFFER`);
  }
  // hot: the only way to show 熱銷. Evidence of sales recorded by OWNER/NOVA; the basis text is kept internal.
  if ('hot' in p) {
    const h = p.hot;
    if (!isObj(h) || !keysOk(h, ['by', 'at', 'basis']) || !VERIFIERS.includes(h.by) || !isoOk(h.at) || !textOk(h.basis, 80)) errs.push(`${pre}HOT`);
  }
  if ('rank' in p && !(Number.isInteger(p.rank) && p.rank >= 0 && p.rank <= 9999)) errs.push(`${pre}RANK`);
  marketKeysOk(p, errs, pre);
  if ('image' in p) checkMedia(p.image, 'image', errs, pre);
  if ('video' in p) checkMedia(p.video, 'video', errs, pre);
  if ('link' in p && (!isObj(p.link) || !keysOk(p.link, ['url']) || !linkOk(p.link.url, policy))) errs.push(`${pre}LINK`);
  if ('verified' in p) {
    const v = p.verified;
    if (!isObj(v) || !keysOk(v, ['by', 'at', 'checks'], ['ref']) || !VERIFY_BY.includes(v.by) || !isoOk(v.at)
      || ('ref' in v && !textOk(v.ref, 120)) || (v.by === 'CLAUDE' && !('ref' in v))
      || !isObj(v.checks) || !keysOk(v.checks, CHECKS) || !CHECKS.every((c) => typeof v.checks[c] === 'boolean')) errs.push(`${pre}VERIFIED_SHAPE`);
  }
  return errs;
}

// Release readiness of a verified product (assumes checkProduct passed).
export function releaseErrors(p, nowIso, policy = {}) {
  const pre = `${p.id}:`;
  const errs = [];
  if (p.market && p.market !== (policy.market ?? 'TW')) errs.push(`${pre}RELEASE_MARKET_MISMATCH`);
  if (!p.link) errs.push(`${pre}RELEASE_NO_LINK`);
  const v = p.verified;
  if (!v) return [...errs, `${pre}RELEASE_NOT_VERIFIED`];
  const now = Date.parse(nowIso);
  const at = Date.parse(v.at);
  if (at > now) errs.push(`${pre}RELEASE_VERIFIED_IN_FUTURE`);
  if (at < Date.parse(p.addedAt)) errs.push(`${pre}RELEASE_VERIFIED_BEFORE_ADDED`);
  if (now - at > VERIFY_MAX_DAYS * 86400e3) errs.push(`${pre}RELEASE_VERIFICATION_STALE`);
  if (p.image?.ai === true) errs.push(`${pre}RELEASE_AI_PRODUCT_IMAGE`);
  for (const c of CHECKS) if (v.checks[c] !== true) errs.push(`${pre}RELEASE_CHECK_${c.toUpperCase()}`);
  return errs;
}

const order = (a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || Date.parse(b.addedAt) - Date.parse(a.addedAt) || a.id.localeCompare(b.id);

// validate(catalog, policy, { mode, now }) → { ok, errs, site } where site is everything the renderer may use.
// Reserved for later markets. Release requires a product's market to equal the policy market (default TW); nothing
// is shown to shoppers and no claim is made that links work outside that market.
export const MARKET_RE = /^[A-Z]{2}$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;
export const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;
const marketKeysOk = (o, errs, pre) => {
  if ('market' in o && !(typeof o.market === 'string' && MARKET_RE.test(o.market))) errs.push(`${pre}MARKET`);
  if ('currency' in o && !(typeof o.currency === 'string' && CURRENCY_RE.test(o.currency))) errs.push(`${pre}CURRENCY`);
  if ('lang' in o && !(typeof o.lang === 'string' && LANG_RE.test(o.lang))) errs.push(`${pre}LANG`);
};

// Layout (independent of the catalogue): which listed products the home page highlights, and its hero text.
export const LAYOUT_SCHEMA = 'rn-select-layout/1';
export const LAYOUT_LIMITS = { recommend: 14, featured: 8, videos: 4, seasonal: 14 };
export function checkLayout(layout, products) {
  if (layout == null) return { ok: true, errs: [], layout: {} };
  const errs = [];
  if (!isObj(layout) || !keysOk(layout, ['schema'], ['heroTitle', 'heroSub', 'heroEyebrow', 'heroImage', 'weeklyTheme', 'seasonTitle', 'recommend', 'featured', 'videos', 'seasonal', 'newCount'])) return { ok: false, errs: ['LAYOUT_SHAPE'] };
  if (layout.schema !== LAYOUT_SCHEMA) errs.push('LAYOUT_SCHEMA');
  if ('heroTitle' in layout && !textOk(layout.heroTitle, 24)) errs.push('LAYOUT_HERO_TITLE');
  if ('heroSub' in layout && !textOk(layout.heroSub, 80)) errs.push('LAYOUT_HERO_SUB');
  if ('heroImage' in layout) checkMedia(layout.heroImage, 'image', errs, 'LAYOUT_HERO_');
  if ('weeklyTheme' in layout && !textOk(layout.weeklyTheme, 16)) errs.push('LAYOUT_WEEKLY_THEME');
  if ('heroEyebrow' in layout && !textOk(layout.heroEyebrow, 24)) errs.push('LAYOUT_HERO_EYEBROW');
  if ('seasonTitle' in layout && !textOk(layout.seasonTitle, 12)) errs.push('LAYOUT_SEASON_TITLE');
  if ('newCount' in layout && !(Number.isInteger(layout.newCount) && layout.newCount >= 0 && layout.newCount <= 12)) errs.push('LAYOUT_NEW_COUNT');
  const ids = new Set(products.map((p) => p?.id));
  for (const [k, max] of Object.entries(LAYOUT_LIMITS)) {
    if (!(k in layout)) continue;
    const a = layout[k];
    if (!Array.isArray(a) || a.length > max || new Set(a).size !== a.length || !a.every((x) => typeof x === 'string' && ID_RE.test(x))) { errs.push(`LAYOUT_${k.toUpperCase()}`); continue; }
    for (const x of a) if (!ids.has(x)) errs.push(`LAYOUT_UNKNOWN_ID:${x}`);
  }
  return { ok: !errs.length, errs, layout };
}

export const BASE_PATH_RE = /^\/([a-z0-9][a-z0-9-]{0,62}\/){0,3}$/;
export function validate(catalog, policy, { mode, now, basePath = '/', layout = null }) {
  const errs = [];
  if (!['release', 'preview'].includes(mode)) return { ok: false, errs: ['MODE'] };
  if (typeof basePath !== 'string' || !BASE_PATH_RE.test(basePath)) return { ok: false, errs: ['BASE_PATH'] };
  if (!isoOk(now)) return { ok: false, errs: ['NOW'] };
  const pol = checkPolicy(policy);
  if (!pol.ok) return { ok: false, errs: pol.errs };
  if (!isObj(catalog) || !keysOk(catalog, ['schema', 'updatedAt', 'categories', 'products'])) return { ok: false, errs: ['CATALOG_SHAPE'] };
  if (catalog.schema !== CATALOG_SCHEMA) errs.push('CATALOG_SCHEMA');
  if (!isoOk(catalog.updatedAt)) errs.push('CATALOG_UPDATED_AT');
  const { categories, products } = catalog;
  if (!Array.isArray(categories) || categories.length < 1 || categories.length > MAX_CATEGORIES) return { ok: false, errs: [...errs, 'CATEGORIES'] };
  const cats = new Map();
  for (const c of categories) {
    if (!isObj(c) || !keysOk(c, ['id', 'name'], ['icon']) || !CAT_RE.test(c.id ?? '') || RESERVED_CATS.includes(c.id) || !textOk(c.name, 12) || cats.has(c.id)
      || ('icon' in c && !ICONS.includes(c.icon))) { errs.push('CATEGORY_ENTRY'); continue; }
    cats.set(c.id, c.name);
  }
  if (!Array.isArray(products) || products.length > MAX_PRODUCTS) return { ok: false, errs: [...errs, 'PRODUCTS'] };
  const seen = new Set();
  for (const p of products) {
    const e = checkProduct(p, cats, policy);
    if (isObj(p) && typeof p.id === 'string') { if (seen.has(p.id)) e.push(`${p.id}:DUPLICATE_ID`); seen.add(p.id); }
    errs.push(...e);
  }
  if (errs.length) return { ok: false, errs };
  const eligible = products.filter((p) => !SAFETY_HOLDS.includes(p.id));
  const listed = eligible.filter((p) => p.status === 'verified' || (mode === 'preview' && p.status === 'candidate'));
  for (const p of eligible.filter((x) => x.status === 'verified')) errs.push(...releaseErrors(p, now, policy));
  if (mode === 'release' && !listed.length) errs.push('RELEASE_EMPTY');
  if (errs.length) return { ok: false, errs };
  const lay = checkLayout(layout, products);
  if (!lay.ok) return { ok: false, errs: lay.errs };
  const nowMs = Date.parse(now);
  const warnings = products.filter((p) => SAFETY_HOLDS.includes(p.id)).map((p) => `${p.id}:SAFETY_HOLD`);
  const items = listed.sort(order).map((p) => {
    const live = p.status === 'verified';
    // 熱銷 needs a live product and sales evidence no older than VERIFY_MAX_DAYS; otherwise it is not shown.
    const hotAge = p.hot ? nowMs - Date.parse(p.hot.at) : NaN;
    const hot = live && hotAge >= 0 && hotAge <= VERIFY_MAX_DAYS * 86400e3;
    if (p.hot && !hot) warnings.push(`${p.id}:HOT_NOT_SHOWN`);
    // 新品 only for items added in the last NEW_DAYS (and not in the future).
    const age = nowMs - Date.parse(p.addedAt);
    const isNew = age >= 0 && age <= NEW_DAYS * 86400e3;
    // Prices are shown for live products only, and only in TWD for now (other markets are reserved, not rendered).
    const priceAge = p.priceAt ? nowMs - Date.parse(p.priceAt) : NaN;
    const priceFresh = priceAge >= 0 && priceAge <= VERIFY_MAX_DAYS * 86400e3;
    const showPrice = live && 'price' in p && priceFresh && (p.currency ?? policy.currency ?? 'TWD') === 'TWD';
    if (live && 'price' in p && !priceFresh) warnings.push(`${p.id}:PRICE_NOT_SHOWN`);
    // 優惠 only while the recorded offer is running (at ≤ now < until) and was recorded no more than VERIFY_MAX_DAYS ago.
    const o = p.offer;
    const onOffer = !!o && live && Date.parse(o.at) <= nowMs && nowMs < Date.parse(o.until) && nowMs - Date.parse(o.at) <= VERIFY_MAX_DAYS * 86400e3;
    if (o && !onOffer) warnings.push(`${p.id}:OFFER_NOT_SHOWN`);
    return { ...p, live, hot, isNew, showPrice, onOffer };
  });
  // Every catalogue category keeps its page (an empty one says so), so navigation stays stable as products come and go.
  const usedCats = categories.map((c) => ({ id: c.id, name: c.name, icon: c.icon ?? null, count: items.filter((p) => p.category === c.id).length }));
  const byId = new Map(items.map((p) => [p.id, p]));
  // Layout ids that are not listed in this mode (draft/retired, or candidates in a release) are left out and reported.
  const pick = (ids, ok = () => true) => ids.filter((id) => { const p = byId.get(id); if (p && ok(p)) return true; warnings.push(`LAYOUT_SKIPPED:${id}`); return false; }).map((id) => byId.get(id));
  const L = lay.layout;
  const home = {
    heroTitle: L.heroTitle ?? null, heroSub: L.heroSub ?? null, heroImage: L.heroImage ?? null, weeklyTheme: L.weeklyTheme ?? null,
    heroEyebrow: L.heroEyebrow ?? null, seasonTitle: L.seasonTitle ?? null,
    recommend: L.recommend ? pick(L.recommend) : items.slice(0, 8),
    seasonal: L.seasonal ? pick(L.seasonal) : [],
    offers: items.filter((p) => p.onOffer),
    featured: L.featured ? pick(L.featured) : items.slice(0, 4),
    videos: L.videos ? pick(L.videos, (p) => p.video) : items.filter((p) => p.video).slice(0, 4),
    fresh: [...items].sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt) || a.id.localeCompare(b.id)).slice(0, L.newCount ?? 6),
  };
  return { ok: true, errs: [], warnings, site: { mode, now, basePath, merchant: policy.merchantName, contact: policy.contact ?? null, analytics: policy.analytics ?? null, categories: usedCats, items, home } };
}
