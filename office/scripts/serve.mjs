#!/usr/bin/env node
// Local preview server (development only, binds 127.0.0.1). Serves office/app/** and infra/rnstatus.mjs from
// the repository root, nothing else. Usage: node office/scripts/serve.mjs [port]  → http://127.0.0.1:8787/office/app/
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const PORT = Number(process.argv[2] ?? 8787);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
export const allowed = (p) => /^\/office\/(?:app|3d)\/[A-Za-z0-9._/-]*$/.test(p) && !p.includes('..') || p === '/infra/rnstatus.mjs';

createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/' || p === '/office/app') { res.writeHead(302, { location: '/office/app/' }).end(); return; }
  if (p.endsWith('/')) p += 'index.html';
  if (req.method !== 'GET' || !allowed(p)) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(PORT, '127.0.0.1', () => console.log(`preview http://127.0.0.1:${PORT}/office/app/`));
