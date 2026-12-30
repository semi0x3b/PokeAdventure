import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from '../api/game.mjs';
import { createHandler } from '../api/sync.mjs';
import { memoryStore } from '../lib/sync-store.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.SERVE_DIST === '1' ? path.join(projectRoot, 'dist') : projectRoot;
const port = Number(process.env.PORT || 4173);
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.webmanifest':'application/manifest+json', '.woff':'font/woff', '.woff2':'font/woff2', '.txt':'text/plain; charset=utf-8' };
const allowedExtensions = new Set(Object.keys(mimeTypes).filter(ext=>ext!=='.mjs'));
// 로컬 기기 맞추기는 메모리 저장소(서버를 끄면 사라짐). 시험 기록이 Neon 에 가지 않는다. SYNC_ENABLED=0 이면 410.
const syncStore = memoryStore();
const syncApi = createHandler(() => syncStore, () => process.env.SYNC_ENABLED !== '0', () => 'local-only');
const policy = JSON.parse(await fs.readFile(path.join(projectRoot,'vercel.json'),'utf8')).headers?.[0]?.headers || [];
const server = http.createServer(async (req, res) => {
  for(const {key,value} of policy)res.setHeader(key,value);
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (url.pathname === '/api/game' || url.pathname === '/api/game.mjs') return api(req, res);
  if (url.pathname === '/api/sync') return syncApi(req, res);
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  const segments = decoded.split('/');
  if (segments.some(segment => segment.startsWith('.') || ['api', 'lib', 'tools', 'node_modules', 'docs', 'lat.md'].includes(segment))) { res.writeHead(404).end(); return; }
  const file = path.resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`);
  if (!file.startsWith(`${root}${path.sep}`) || !allowedExtensions.has(path.extname(file))) { res.writeHead(404).end(); return; }
  try {
    const content = await fs.readFile(file);
    res.setHeader('Content-Type', mimeTypes[path.extname(file)] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.writeHead(200).end(req.method === 'HEAD' ? undefined : content);
  } catch { res.writeHead(404).end('파일을 찾을 수 없습니다.'); }
});
server.requestTimeout = 15000;
server.listen(port, '127.0.0.1', () => console.log(`게임 미리보기: http://127.0.0.1:${port}`));
