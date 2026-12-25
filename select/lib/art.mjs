// RN SELECT original artwork, drawn here as SVG (own work, no stock photo, no AI image, no third-party asset).
// Category art is an object illustration in a circle; the hero is a cosy winter living-room scene. Neither shows a
// product sold on the site, so neither can pass for a product photo.

const g = (id, a, b, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

// Object illustrations, viewBox 0 0 100 100. Each id prefix is unique so several can share a page.
const OBJ = {
  fashion: (k) => `<defs>${g(`${k}c`, '#efe3d3', '#cdb89c')}</defs>
<path d="M36 22 L50 30 L64 22 L78 30 L74 50 L68 48 L68 84 L32 84 L32 48 L26 50 L22 30 Z" fill="url(#${k}c)" stroke="#b49c7e" stroke-width="1.5" stroke-linejoin="round"/>
<path d="M50 30 L44 44 L50 84 M50 30 L56 44 L50 84" fill="none" stroke="#b49c7e" stroke-width="1.5"/>
<circle cx="46" cy="56" r="1.8" fill="#8a7158"/><circle cx="46" cy="66" r="1.8" fill="#8a7158"/><circle cx="54" cy="56" r="1.8" fill="#8a7158"/><circle cx="54" cy="66" r="1.8" fill="#8a7158"/>
<path d="M36 22 Q50 14 64 22 L58 27 Q50 22 42 27 Z" fill="#e8d6bf"/>`,
  beauty: (k) => `<defs>${g(`${k}t`, '#f25a4a', '#b8202b')}${g(`${k}b`, '#e9c98a', '#b88a3e', 1, 0)}</defs>
<path d="M42 20 Q50 12 58 20 L58 44 L42 44 Z" fill="url(#${k}t)"/>
<rect x="39" y="44" width="22" height="12" rx="2" fill="url(#${k}b)"/>
<rect x="37" y="56" width="26" height="30" rx="3" fill="#2b2b2b"/><rect x="40" y="58" width="5" height="26" rx="2" fill="#fff" opacity=".18"/>
<path d="M66 70 Q72 60 70 50 Q78 62 72 74 Z" fill="#f4a3a0" opacity=".8"/>`,
  home: (k) => `<defs>${g(`${k}s`, '#fff6dc', '#ffd98a')}${g(`${k}m`, '#ffffff', '#e6e1da')}</defs>
<circle cx="50" cy="40" r="26" fill="#fff3c9" opacity=".7"/>
<path d="M34 46 L40 20 L60 20 L66 46 Z" fill="url(#${k}s)" stroke="#e6b65a" stroke-width="1.2"/>
<rect x="48" y="46" width="4" height="26" fill="#9c7a52"/><ellipse cx="50" cy="76" rx="16" ry="5" fill="#9c7a52"/>
<rect x="64" y="62" width="16" height="16" rx="3" fill="url(#${k}m)" stroke="#cfc6ba"/><path d="M80 66 q6 0 6 5 t-6 5" fill="none" stroke="#cfc6ba" stroke-width="2"/>
<path d="M69 58 q-2 -4 1 -7 M75 58 q-2 -4 1 -7" stroke="#d8d2ca" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
  pet: (k) => `<defs>${g(`${k}f`, '#f3c27a', '#d89442')}</defs>
<path d="M24 34 Q20 60 34 62 L36 36 Z" fill="#c07a32"/><path d="M76 34 Q80 60 66 62 L64 36 Z" fill="#c07a32"/>
<ellipse cx="50" cy="52" rx="24" ry="26" fill="url(#${k}f)"/>
<ellipse cx="50" cy="66" rx="13" ry="10" fill="#fbe3c0"/>
<circle cx="41" cy="48" r="3.4" fill="#2b1d12"/><circle cx="59" cy="48" r="3.4" fill="#2b1d12"/><circle cx="42" cy="47" r="1" fill="#fff"/><circle cx="60" cy="47" r="1" fill="#fff"/>
<ellipse cx="50" cy="60" rx="5" ry="3.6" fill="#2b1d12"/><path d="M50 63 Q50 70 44 70 M50 63 Q50 70 56 70" fill="none" stroke="#2b1d12" stroke-width="1.6" stroke-linecap="round"/>
<path d="M47 71 Q50 78 53 71 Z" fill="#ef6f6c"/>`,
  tech: (k) => `<defs>${g(`${k}c`, '#ffffff', '#dfe4ea')}</defs>
<rect x="28" y="34" width="44" height="40" rx="16" fill="url(#${k}c)" stroke="#c4ccd6" stroke-width="1.4"/>
<path d="M28 50 H72" stroke="#c4ccd6" stroke-width="1.2"/><circle cx="50" cy="60" r="1.6" fill="#7fd18b"/>
<path d="M38 22 q-6 0 -6 7 v6 q0 4 4 4 h2 z" fill="#fff" stroke="#c4ccd6"/><path d="M38 22 v24" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
<path d="M62 22 q6 0 6 7 v6 q0 4 -4 4 h-2 z" fill="#fff" stroke="#c4ccd6"/><path d="M62 22 v24" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`,
  warm: (k) => `<defs>${g(`${k}h`, '#f5ede2', '#dccbb4')}</defs>
<circle cx="50" cy="20" r="8" fill="#efe6d8"/><circle cx="46" cy="18" r="2" fill="#fff" opacity=".7"/>
<path d="M24 64 Q24 26 50 26 Q76 26 76 64 Z" fill="url(#${k}h)"/>
<path d="M34 34 V62 M42 29 V62 M50 27 V62 M58 29 V62 M66 34 V62" stroke="#c9b597" stroke-width="2" stroke-dasharray="3 3"/>
<rect x="20" y="62" width="60" height="16" rx="7" fill="#d9c6aa"/><path d="M24 70 H76" stroke="#c2ab8a" stroke-width="2" stroke-dasharray="2 3"/>`,
  kitchen: (k) => `<defs>${g(`${k}p`, '#f16b4b', '#c93d24')}</defs>
<rect x="24" y="44" width="52" height="30" rx="8" fill="url(#${k}p)"/><rect x="20" y="40" width="60" height="7" rx="3.5" fill="#ffd2c3"/>
<rect x="44" y="32" width="12" height="8" rx="3" fill="#3a3a3a"/><path d="M14 52 h10 M76 52 h10" stroke="#3a3a3a" stroke-width="4" stroke-linecap="round"/>
<path d="M40 26 q-3 -6 1 -10 M50 26 q-3 -6 1 -10 M60 26 q-3 -6 1 -10" stroke="#d8d2ca" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
  care: (k) => `<defs>${g(`${k}b`, '#ffffff', '#f1e4ef')}</defs>
<rect x="38" y="18" width="10" height="10" rx="2" fill="#d98fb0"/><path d="M48 22 h10" stroke="#d98fb0" stroke-width="3" stroke-linecap="round"/>
<rect x="34" y="28" width="30" height="54" rx="9" fill="url(#${k}b)" stroke="#d9c3d3" stroke-width="1.4"/>
<rect x="40" y="46" width="18" height="14" rx="3" fill="#f6d6e5"/><circle cx="70" cy="70" r="7" fill="#fff" stroke="#d9c3d3"/><circle cx="68" cy="68" r="2" fill="#f6d6e5"/>`,
  gift: (k) => `<defs>${g(`${k}x`, '#f46a4e', '#c93d24')}</defs>
<rect x="24" y="44" width="52" height="38" rx="3" fill="url(#${k}x)"/><rect x="20" y="34" width="60" height="12" rx="3" fill="#f68a6f"/>
<rect x="46" y="34" width="8" height="48" fill="#ffe2a8"/>
<path d="M50 34 Q36 18 30 28 Q30 34 50 34 Q64 34 70 28 Q64 18 50 34 Z" fill="#ffd27a" stroke="#e8b14e" stroke-width="1.2"/>`,
  sport: (k) => `<defs>${g(`${k}s`, '#ffffff', '#e8e8e8')}</defs>
<circle cx="50" cy="52" r="28" fill="url(#${k}s)" stroke="#cfcfcf" stroke-width="1.4"/>
<path d="M50 38 l12 9 -5 14 h-14 l-5 -14 z" fill="#2b2b2b"/><path d="M50 38 V24 M62 47 l13 -4 M57 61 l8 12 M43 61 l-8 12 M38 47 l-13 -4" stroke="#2b2b2b" stroke-width="1.6"/>`,
  star: (k) => `<defs>${g(`${k}s`, '#ffcf5a', '#f08a24')}</defs>
<path d="M50 16 L59 38 L83 40 L65 56 L71 80 L50 67 L29 80 L35 56 L17 40 L41 38 Z" fill="url(#${k}s)" stroke="#e07b1c" stroke-width="1.4" stroke-linejoin="round"/>
<path d="M44 40 L50 26" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6"/>`,
  tag: (k) => `<defs>${g(`${k}t`, '#ff7a5c', '#d63e22')}</defs>
<path d="M22 50 L48 24 H76 V52 L50 78 Z" fill="url(#${k}t)" stroke="#b9341b" stroke-width="1.4" stroke-linejoin="round"/>
<circle cx="66" cy="34" r="5" fill="#fff"/><path d="M40 58 L58 40 M44 46 h.1 M54 56 h.1" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`,
};
// Collections draw a fixed object; catalogue categories use their icon.
export const ART_KEYS = Object.keys(OBJ);
let n = 0;
export function objectArt(key, cls = 'art') {
  const f = OBJ[key];
  if (!f) return '';
  const k = `a${(n++).toString(36)}`;
  return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true" focusable="false">${f(k)}</svg>`;
}
export const resetArtIds = () => { n = 0; };

// Hero scene, viewBox 0 0 1200 480: snowy window, warm lamp, sofa with a coral knit blanket, mug, cat, plant, gifts.
// The left third stays light so the campaign text reads on top of it.
export const HERO_SCENE = `<svg class="hero-scene" viewBox="0 0 1200 480" preserveAspectRatio="xMaxYMid slice" aria-hidden="true" focusable="false">
<defs>
${g('hsWall', '#fff7f2', '#ffe4d8')}${g('hsSky', '#dfe9f3', '#f7fbff')}${g('hsSofa', '#f3ddd0', '#e2bfae')}${g('hsBlanket', '#f47a5c', '#d64a2e')}${g('hsFloor', '#f0d6c8', '#e6c2b0')}${g('hsMug', '#ffffff', '#ece6df')}${g('hsCat', '#a1866f', '#6f5847')}
<radialGradient id="hsGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff1c4" stop-opacity=".95"/><stop offset="1" stop-color="#fff1c4" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1200" height="480" fill="url(#hsWall)"/>
<rect x="560" y="40" width="300" height="300" rx="14" fill="#fff"/><rect x="574" y="54" width="272" height="272" rx="8" fill="url(#hsSky)"/>
<path d="M574 270 Q660 230 740 262 T846 250 V326 H574 Z" fill="#ffffff"/>
<path d="M600 300 l14 -46 14 46 z M640 300 l18 -62 18 62 z M790 296 l12 -40 12 40 z" fill="#cfe0d6"/>
<g fill="#fff"><circle cx="610" cy="90" r="4"/><circle cx="660" cy="130" r="3"/><circle cx="720" cy="80" r="5"/><circle cx="780" cy="140" r="3"/><circle cx="820" cy="96" r="4"/><circle cx="690" cy="190" r="3"/><circle cx="760" cy="210" r="4"/><circle cx="625" cy="215" r="3"/></g>
<rect x="706" y="54" width="8" height="272" fill="#fff"/><rect x="574" y="186" width="272" height="8" fill="#fff"/>
<circle cx="1040" cy="150" r="130" fill="url(#hsGlow)"/>
<path d="M1000 110 L1018 60 H1062 L1080 110 Z" fill="#fff3d6" stroke="#ecc47a" stroke-width="2"/><rect x="1036" y="110" width="8" height="200" fill="#a37f58"/><ellipse cx="1040" cy="314" rx="34" ry="8" fill="#a37f58"/>
<rect x="0" y="380" width="1200" height="100" fill="url(#hsFloor)"/>
<rect x="520" y="250" width="470" height="150" rx="40" fill="url(#hsSofa)"/><rect x="500" y="300" width="80" height="110" rx="30" fill="#e8c9b8"/><rect x="930" y="300" width="80" height="110" rx="30" fill="#e8c9b8"/>
<rect x="560" y="330" width="390" height="60" rx="22" fill="#f6e5da"/>
<path d="M760 250 Q800 230 880 246 L930 380 Q860 400 790 392 Z" fill="url(#hsBlanket)"/>
<path d="M790 262 L826 386 M818 252 L856 390 M846 248 L886 388 M874 250 L912 384" stroke="#f9a690" stroke-width="5" stroke-dasharray="7 7"/>
<ellipse cx="660" cy="300" rx="70" ry="44" fill="url(#hsCat)"/><circle cx="604" cy="268" r="32" fill="url(#hsCat)"/>
<path d="M582 248 l6 -26 16 18 z M614 240 l14 -22 6 26 z" fill="#6f5847"/><path d="M590 270 q4 4 8 0 M610 270 q4 4 8 0" stroke="#3b2d22" stroke-width="2.5" fill="none" stroke-linecap="round"/>
<path d="M726 316 q40 10 30 -30" stroke="#6f5847" stroke-width="14" fill="none" stroke-linecap="round"/>
<rect x="1060" y="330" width="70" height="60" rx="6" fill="#f2694c"/><rect x="1060" y="320" width="70" height="16" rx="4" fill="#f78c71"/><rect x="1091" y="320" width="8" height="70" fill="#ffe2a8"/>
<rect x="1100" y="364" width="56" height="30" rx="5" fill="#fff" stroke="#e7d7cc"/><rect x="1124" y="364" width="6" height="30" fill="#f2694c"/>
<path d="M458 400 Q440 320 470 290 Q474 340 470 400 Z M470 400 Q470 300 512 280 Q500 340 484 400 Z M462 400 Q420 330 430 300 Q456 340 470 400 Z" fill="#7aa58a"/><path d="M440 396 h60 l-8 44 h-44 z" fill="#f4ede6" stroke="#e0d4ca"/>
<rect x="340" y="352" width="120" height="10" rx="5" fill="#caa88a"/><rect x="352" y="362" width="8" height="40" fill="#caa88a"/><rect x="440" y="362" width="8" height="40" fill="#caa88a"/>
<rect x="378" y="318" width="34" height="34" rx="6" fill="url(#hsMug)" stroke="#d9cfc5"/><path d="M412 326 q14 0 14 9 t-14 9" fill="none" stroke="#d9cfc5" stroke-width="4"/>
<path d="M386 310 q-6 -12 2 -20 M398 310 q-6 -12 2 -20" stroke="#e8ded4" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`;
