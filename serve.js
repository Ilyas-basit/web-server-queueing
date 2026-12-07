// ============================================================
// serve.js — a tiny web server for the dashboard
//
// Browsers refuse to load JavaScript modules (import/export) from a file opened
// by double-click (file://). They need an http:// address. This script serves
// the project folder on http://localhost:5173
//
// Run it with:   npm start
// ============================================================

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));   // the project folder
const port = process.env.PORT || 5173;

// What kind of file is it? The browser needs to know.
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const relative = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  const file = normalize(join(root, relative));

  // Never serve anything outside the project folder
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(port, () => {
  console.log(`Dashboard: http://localhost:${port}`);
});
