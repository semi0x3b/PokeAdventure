// Vercel 과 같은 캐시 머리글로 dist 를 내주는 시험 서버. 내줄 폴더는 매 요청 current.txt 에서 읽는다.
import http from 'node:http'; import fs from 'node:fs/promises'; import path from 'node:path'; import crypto from 'node:crypto';
const [,, stateFile, port] = process.argv;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.webmanifest':'application/manifest+json','.mp3':'audio/mpeg','.svg':'image/svg+xml'};
http.createServer(async(req,res)=>{
  const root=(await fs.readFile(stateFile,'utf8')).trim();
  const url=new URL(req.url,'http://x'); let p=decodeURIComponent(url.pathname); if(p==='/')p='/index.html';
  const file=path.join(root,p);
  try{const body=await fs.readFile(file); const etag='"'+crypto.createHash('md5').update(body).digest('hex')+'"';
    res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
    res.setHeader('Cache-Control',p==='/sw.js'?'no-cache':'public, max-age=0, must-revalidate'); res.setHeader('ETag',etag);
    if(req.headers['if-none-match']===etag){res.writeHead(304).end();return;}
    res.writeHead(200).end(body);}catch{res.writeHead(404).end();}
}).listen(Number(port),'127.0.0.1');
