// 로컬 미리보기 서버 — public/ 정적 파일 + functions/api 를 실제로 실행한다.
// D1 바인딩이 없으므로 API 는 메모리 저장소로 동작한다. (운영은 D1)
//   npm run dev  →  http://127.0.0.1:8821
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8821);

const fnMod = await import(pathToFileURL(path.join(ROOT, 'functions/api/[[path]].js')).href);
const onRequest = fnMod.onRequest;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const buf = await readBody(req);
      const headers = {};
      Object.entries(req.headers).forEach(([k, v]) => { if (typeof v === 'string') headers[k] = v; });
      const request = new Request(url.href, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : buf
      });
      const response = await onRequest({
        request,
        env: { ...process.env },
        params: { path: url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean) },
        waitUntil: () => {},
        next: async () => new Response('not found', { status: 404 })
      });
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    let filePath = path.join(PUBLIC, decodeURIComponent(url.pathname));
    if (url.pathname === '/' || url.pathname === '') filePath = path.join(PUBLIC, 'index.html');
    if (!filePath.startsWith(PUBLIC)) { res.writeHead(403); res.end('forbidden'); return; }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(PUBLIC, 'index.html');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(filePath));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('dev server error: ' + (e && e.stack ? e.stack : e));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('💬 부자사람 로터리 AI 카톡 클럽 dev server → http://127.0.0.1:' + PORT);
});
