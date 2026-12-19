import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 5173);
const pages = new Map([
  ['/', 'PR User.html'],
  ['/PR%20User.html', 'PR User.html'],
  ['/PR User.html', 'PR User.html'],
  ['/PR%20Admin.html', 'PR Admin.html'],
  ['/PR Admin.html', 'PR Admin.html'],
  ['/pancham-supabase.js', 'pancham-supabase.js'],
  ['/pancham-catalog.js', 'pancham-catalog.js'],
  ['/pancham-admin.js', 'pancham-admin.js'],
  ['/pancham-series-details.js', 'pancham-series-details.js'],
]);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const filename = pages.get(url.pathname);
  if (!filename || req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  const file = path.join(root, filename);
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(req.method === 'HEAD' ? '' : fs.readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`Pancham Records is ready at http://localhost:${port}`));
