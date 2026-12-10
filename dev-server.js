// Máy chủ thử trên máy cá nhân (giả lập Vercel). Chạy: ADMIN_PASSWORD=abc node dev-server.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(root, 'public');
const port = Number(process.env.PORT) || 3000;
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname.startsWith('/api/')) {
    const name = u.pathname.slice(5);
    if (!/^[a-z]+$/.test(name) || !fs.existsSync(path.join(root, 'api', name + '.js'))) { res.statusCode = 404; return res.end('{}'); }
    let raw = ''; for await (const c of req) raw += c;
    req.query = Object.fromEntries(u.searchParams);
    req.body = raw && (req.headers['content-type'] || '').includes('json') ? JSON.parse(raw) : raw;
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o)); };
    res.send = (d) => res.end(d);
    const mod = await import('./api/' + name + '.js');
    return mod.default(req, res);
  }
  let p = u.pathname === '/' ? '/index.html' : u.pathname === '/admin' ? '/admin.html' : u.pathname === '/admin2' ? '/admin2.html' : u.pathname;
  const file = path.join(pub, path.normalize(p));
  if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log('http://localhost:' + port));
