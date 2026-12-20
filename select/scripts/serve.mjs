#!/usr/bin/env node
// Local preview server for a built RN SELECT folder (development only, binds 127.0.0.1, GET only, no listing).
//   node select/scripts/serve.mjs <builtDir> [port]   → http://127.0.0.1:8790/
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';

const ROOT = resolve(process.argv[2] ?? '.');
const PORT = Number(process.argv[3] ?? 8790);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.txt': 'text/plain' };
createServer(async (req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (p.endsWith('/')) p += 'index.html';
  const f = resolve(join(ROOT, p));
  if (req.method !== 'GET' || !f.startsWith(ROOT + sep) || !/^\/[A-Za-z0-9._/-]*$/.test(p)) { res.writeHead(404).end(); return; }
  try { res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }).end(await readFile(f)); }
  catch { try { res.writeHead(404, { 'content-type': TYPES['.html'] }).end(await readFile(join(ROOT, '404.html'))); } catch { res.writeHead(404).end(); } }
}).listen(PORT, '127.0.0.1', () => console.log(`preview http://127.0.0.1:${PORT}/`));
