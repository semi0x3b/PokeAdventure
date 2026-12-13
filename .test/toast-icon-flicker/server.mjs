// 운영(Vercel)과 같은 캐시 머리글로 빌드 결과물을 내주는 시험 서버. 응답마다 지연을 넣어 느린 회선을 흉내 낸다.
// 사용: node .test/toast-icon-flicker/server.mjs <dist 폴더> <포트> [응답 지연 ms]
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const [, , root, port, latency = '0'] = process.argv;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };
const base = path.resolve(root);

http.createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const file = path.join(base, pathname === '/' ? '/index.html' : pathname);
  if (!file.startsWith(base + path.sep)) { response.writeHead(404).end(); return; }
  try {
    const body = await fs.readFile(file);
    const etag = '"' + crypto.createHash('md5').update(body).digest('hex') + '"';
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    response.setHeader('Cache-Control', pathname === '/sw.js' ? 'no-cache' : 'public, max-age=0, must-revalidate');
    response.setHeader('ETag', etag);
    await new Promise(resolve => setTimeout(resolve, Number(latency)));
    if (request.headers['if-none-match'] === etag) { response.writeHead(304).end(); return; }
    response.writeHead(200).end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(port), '127.0.0.1');
