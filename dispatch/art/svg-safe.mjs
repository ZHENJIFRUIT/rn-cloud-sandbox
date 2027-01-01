// RN-INFRA-013: strict allowlist validator for MAYA's hand-written SVG artwork. Pure; no I/O, no XML library.
// The SVG is parsed with a small tokenizer and accepted only if every element, attribute and value is on the
// allowlist below. Anything else is refused, never repaired or stripped: the file MAYA delivers is the file
// that was checked. Refused by construction: <script>, <style>, <foreignObject>, <image>, <use>, <a>, animation
// elements, event attributes (on*), href/xlink:href and every namespaced attribute, the style attribute,
// DOCTYPE/ENTITY/CDATA/comments/processing instructions, character or entity references other than &amp; &lt;
// &gt; &quot; &apos; in text, url() other than url(#local-id), and any javascript:/data:/http(s): value.
import { createHash } from 'node:crypto';

export const SVG_LIMITS = { bytes: 200_000, elements: 4000, depth: 24, value: 50_000, text: 2_000, canvas: 4096 };
const SVG_NS = 'http://www.w3.org/2000/svg';

const NUM = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const LEN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?(px|%)?$/;
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB = /^rgba?\([\x20\t\r\n]*\d{1,3}%?[\x20\t\r\n]*,[\x20\t\r\n]*\d{1,3}%?[\x20\t\r\n]*,[\x20\t\r\n]*\d{1,3}%?[\x20\t\r\n]*(,[\x20\t\r\n]*(0|1|0?\.\d+)[\x20\t\r\n]*)?\)$/;
const NAMED = new Set(['black', 'white', 'gray', 'grey', 'red', 'green', 'blue', 'yellow', 'orange', 'purple',
  'pink', 'brown', 'transparent', 'currentColor']);
const LOCAL_URL = /^url\(#([A-Za-z][A-Za-z0-9_-]{0,63})\)$/;
const NUM_LIST = /^[0-9eE.,+\-\x20\t\r\n]*$/;
const PATH_D = /^[MmZzLlHhVvCcSsQqTtAa0-9eE.,+\-\x20\t\r\n]*$/;
const TRANSFORM = /^[\x20\t\r\n]*((matrix|translate|scale|rotate|skewX|skewY)[\x20\t\r\n]*\([0-9eE.,+\-\x20\t\r\n]*\)[\x20\t\r\n,]*)*$/;
const FONT = /^[A-Za-z0-9 ,'-]{1,80}$/;
const LABEL = /^[^<>&"'\u0000-\u001f]{0,200}$/u;

// XML whitespace is exactly space, tab, CR and LF (not NBSP or other Unicode spaces that JS \s accepts).
const xtrim = (v) => v.replace(/^[\x20\t\r\n]+|[\x20\t\r\n]+$/g, '');
const color = (v) => HEX.test(v) || RGB.test(v) || NAMED.has(v);
const paint = (v) => v === 'none' || color(v) || LOCAL_URL.test(v);
const oneOf = (...xs) => (v) => xs.includes(v);
const re = (r) => (v) => r.test(v);
const num = re(NUM); const len = re(LEN); const opacity = (v) => NUM.test(v) && +v >= 0 && +v <= 1;

// attribute → value check
const A = {
  id: re(ID), x: len, y: len, x1: len, y1: len, x2: len, y2: len, cx: len, cy: len, r: len, rx: len, ry: len,
  fx: len, fy: len, width: len, height: len, offset: (v) => LEN.test(v),
  d: re(PATH_D), points: re(NUM_LIST), transform: re(TRANSFORM), gradientTransform: re(TRANSFORM),
  fill: paint, stroke: paint, 'stop-color': color, 'clip-path': re(LOCAL_URL),
  'stroke-width': len, 'stroke-miterlimit': num, 'stroke-dasharray': (v) => v === 'none' || NUM_LIST.test(v),
  'stroke-dashoffset': len, opacity, 'fill-opacity': opacity, 'stroke-opacity': opacity, 'stop-opacity': opacity,
  'stroke-linecap': oneOf('butt', 'round', 'square'), 'stroke-linejoin': oneOf('miter', 'round', 'bevel'),
  'fill-rule': oneOf('nonzero', 'evenodd'), 'clip-rule': oneOf('nonzero', 'evenodd'),
  'font-family': re(FONT), 'font-size': len, 'font-weight': oneOf('normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900'),
  'letter-spacing': len, 'text-anchor': oneOf('start', 'middle', 'end'),
  'dominant-baseline': oneOf('auto', 'middle', 'central', 'hanging', 'alphabetic'),
  gradientUnits: oneOf('userSpaceOnUse', 'objectBoundingBox'), clipPathUnits: oneOf('userSpaceOnUse', 'objectBoundingBox'),
  spreadMethod: oneOf('pad', 'reflect', 'repeat'),
  viewBox: (v) => xtrim(v).split(/[\x20\t\r\n,]+/).length === 4 && xtrim(v).split(/[\x20\t\r\n,]+/).every((n) => NUM.test(n)),
  preserveAspectRatio: re(/^(none|x(Min|Mid|Max)Y(Min|Mid|Max))( (meet|slice))?$/),
  xmlns: (v) => v === SVG_NS, version: oneOf('1.1'), role: oneOf('img'), 'aria-label': re(LABEL),
};
const SHAPE = ['id', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-path', 'clip-rule'];
const TEXT = [...SHAPE, 'x', 'y', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'text-anchor', 'dominant-baseline'];
// element → allowed attributes; `t` marks elements that may hold text
const E = {
  svg: { a: ['xmlns', 'version', 'viewBox', 'width', 'height', 'preserveAspectRatio', 'role', 'aria-label', 'fill', 'stroke', 'font-family'] },
  g: { a: [...SHAPE, 'font-family', 'font-size', 'font-weight', 'text-anchor'] },
  defs: { a: [] },
  title: { a: [], t: true }, desc: { a: [], t: true },
  rect: { a: [...SHAPE, 'x', 'y', 'width', 'height', 'rx', 'ry'] },
  circle: { a: [...SHAPE, 'cx', 'cy', 'r'] },
  ellipse: { a: [...SHAPE, 'cx', 'cy', 'rx', 'ry'] },
  line: { a: [...SHAPE, 'x1', 'y1', 'x2', 'y2'] },
  polyline: { a: [...SHAPE, 'points'] }, polygon: { a: [...SHAPE, 'points'] },
  path: { a: [...SHAPE, 'd'] },
  text: { a: TEXT, t: true }, tspan: { a: TEXT, t: true },
  linearGradient: { a: ['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform', 'spreadMethod'] },
  radialGradient: { a: ['id', 'cx', 'cy', 'r', 'fx', 'fy', 'gradientUnits', 'gradientTransform', 'spreadMethod'] },
  stop: { a: ['offset', 'stop-color', 'stop-opacity'] },
  clipPath: { a: ['id', 'clipPathUnits', 'transform'] },
};
const TEXT_REF = /&(?!(amp|lt|gt|quot|apos);)/;
const BAD_VALUE = /(javascript|vbscript|data|https?|file|ftp)\s*:|expression\s*\(|@import|\\/i;

export function validateSvg(input) {
  // Fail closed: an unexpected exception is a refusal, never a crash of the caller.
  try { return validateSvgInner(input); } catch { return { ok: false, errs: ['SVG_INVALID'] }; }
}

function validateSvgInner(input) {
  const errs = [];
  const fail = (e) => { if (errs.length < 20) errs.push(e); };
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(`${input}`, 'utf8');
  const result = (extra = {}) => ({ ok: !errs.length, errs, bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), ...extra });
  if (buf.length > SVG_LIMITS.bytes) { fail('SVG_TOO_BIG'); return result(); }
  let s;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { fail('NOT_UTF8'); return result(); }
  // XML 1.0 Char production only (tab, LF, CR, U+0020–U+D7FF, U+E000–U+FFFD, U+10000–U+10FFFF), minus BOM and bidi controls.
  if (/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]|[\ufeff\u202a-\u202e\u2066-\u2069]/u.test(s)) { fail('CONTROL_CHAR'); return result(); }
  if (s.includes('<!')) fail('DTD_COMMENT_OR_CDATA');
  const prolog = /^<\?xml version="1\.0" encoding="UTF-8"\?>[\x20\t\r\n]*/.exec(s);
  let i = prolog ? prolog[0].length : 0;
  while (/[\x20\t\r\n]/.test(s[i] ?? '')) i++;
  if (s.indexOf('<?', i) >= 0) fail('PROCESSING_INSTRUCTION');
  if (errs.length) return result();
  const stack = []; const ids = new Set(); const refs = new Set(); let elements = 0; let roots = 0; let root = null;
  while (i < s.length && errs.length === 0) {
    if (s[i] !== '<') {
      const j = s.indexOf('<', i); const text = s.slice(i, j < 0 ? s.length : j); i = j < 0 ? s.length : j;
      if (!xtrim(text)) continue;
      const top = stack.at(-1);
      if (!top || !E[top].t) fail(`TEXT_OUTSIDE_TEXT_ELEMENT:${top ?? 'root'}`);
      else if (text.length > SVG_LIMITS.text) fail('TEXT_TOO_LONG');
      else if (TEXT_REF.test(text) || text.includes('>')) fail('BAD_TEXT_REFERENCE');
      continue;
    }
    if (s.startsWith('</', i)) {
      const m = /^<\/([A-Za-z][A-Za-z0-9]*)[\x20\t\r\n]*>/.exec(s.slice(i, i + 80));
      if (!m || stack.at(-1) !== m[1]) { fail('BAD_END_TAG'); break; }
      stack.pop(); i += m[0].length;
      continue;
    }
    const m = /^<([A-Za-z][A-Za-z0-9:_.-]*)/.exec(s.slice(i, i + 80));
    if (!m) { fail('BAD_TAG'); break; }
    const name = m[1];
    if (!Object.hasOwn(E, name)) { fail(`ELEMENT_NOT_ALLOWED:${name.slice(0, 30)}`); break; }
    if (stack.length === 0) { roots++; root = name; if (roots > 1 || name !== 'svg') { fail('ROOT_MUST_BE_ONE_SVG'); break; } }
    if (stack.length >= SVG_LIMITS.depth) { fail('TOO_DEEP'); break; }
    if (++elements > SVG_LIMITS.elements) { fail('TOO_MANY_ELEMENTS'); break; }
    i += m[0].length;
    const attrs = {};
    for (;;) {
      const ws = /^[\x20\t\r\n]*/.exec(s.slice(i, i + 200))[0]; i += ws.length;
      if (s.startsWith('/>', i)) { i += 2; break; }
      if (s[i] === '>') { i += 1; stack.push(name); break; }
      if (!ws) { fail('ATTRIBUTE_SPACING'); break; }
      const an = /^([A-Za-z][A-Za-z0-9:_.-]*)[\x20\t\r\n]*=[\x20\t\r\n]*("([^"<]*)"|'([^'<]*)')/.exec(s.slice(i, i + SVG_LIMITS.value + 200));
      if (!an) { fail('BAD_ATTRIBUTE'); break; }
      i += an[0].length;
      const key = an[1]; const value = an[3] ?? an[4];
      if (/^on/i.test(key)) { fail(`EVENT_ATTRIBUTE:${key.slice(0, 30)}`); break; }
      if (!E[name].a.includes(key) || !Object.hasOwn(A, key)) { fail(`ATTRIBUTE_NOT_ALLOWED:${name}.${key.slice(0, 30)}`); break; }
      if (Object.hasOwn(attrs, key)) { fail(`DUPLICATE_ATTRIBUTE:${key}`); break; }
      if (value.length > SVG_LIMITS.value || value.includes('&') || (key !== 'xmlns' && BAD_VALUE.test(value))) { fail(`BAD_VALUE:${name}.${key}`); break; }
      if (!A[key](value)) { fail(`BAD_VALUE:${name}.${key}`); break; }
      attrs[key] = value;
      if (key === 'id') { if (ids.has(value)) fail(`DUPLICATE_ID:${value}`); ids.add(value); }
      const u = LOCAL_URL.exec(value); if (u) refs.add(u[1]);
    }
    if (errs.length) break;
    if (name === 'svg' && stack.length <= 1 && roots === 1 && elements === 1) {
      if (attrs.xmlns !== SVG_NS) fail('SVG_NAMESPACE_REQUIRED');
      const vb = attrs.viewBox === undefined ? undefined : xtrim(attrs.viewBox).split(/[\x20\t\r\n,]+/).map(Number);
      if (!vb || !(vb[2] > 0 && vb[3] > 0 && vb[2] <= SVG_LIMITS.canvas && vb[3] <= SVG_LIMITS.canvas)) fail('VIEWBOX_REQUIRED_WITHIN_LIMITS');
      for (const k of ['width', 'height']) {
        if (attrs[k] !== undefined && !(NUM.test(attrs[k].replace(/px$/, '')) && +attrs[k].replace(/px$/, '') > 0 && +attrs[k].replace(/px$/, '') <= SVG_LIMITS.canvas)) fail(`CANVAS_${k.toUpperCase()}`);
      }
    } else if (name === 'svg') fail('NESTED_SVG');
  }
  if (!errs.length) {
    if (stack.length || root !== 'svg') fail('UNCLOSED_OR_MISSING_ROOT');
    if (xtrim(s.slice(i))) fail('CONTENT_AFTER_ROOT');
    for (const r of refs) if (!ids.has(r)) fail(`DANGLING_REFERENCE:${r}`);
  }
  return result({ elements });
}
