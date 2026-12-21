import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const cfgFile = process.env.TRAINING_CONFIG || path.join(root, 'config', 'config.json');
const config = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : { port: 8741, erlaubterLogin: '', datenOrdner: 'daten' };
const port = Number(process.env.PORT || config.port || 8741);
const store = openStore(process.env.TRAINING_DATEN || path.resolve(root, config.datenOrdner || "daten"));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src https://www.youtube-nocookie.com; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const HEAD = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };

function send(res, code, body, type, extra) {
  res.writeHead(code, { ...HEAD, 'Content-Type': type, ...extra });
  res.end(body);
}
const json = (res, code, obj) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' });

let loginGemeldet = false;
export function erlaubt(req) {
  const gesehen = req.headers['tailscale-user-login'];
  if (!config.erlaubterLogin) {
    if (gesehen && !loginGemeldet) { loginGemeldet = true; console.error(`Tailscale-Login gesehen: ${String(gesehen)} – in config/config.json als erlaubterLogin eintragen`); }
    // Lokal ohne Tailscale: nur 127.0.0.1/localhost (Schutz gegen DNS-Rebinding)
    const host = String(req.headers.host ?? '').toLowerCase();
    return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  }
  return gesehen === config.erlaubterLogin;
}

function readBody(req, max = 2_000_000) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('zu groß')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

export const server = http.createServer(async (req, res) => {
  try {
    if (!erlaubt(req)) return json(res, 403, { fehler: 'Verboten' });
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/state') {
      if (req.method === 'GET') return json(res, 200, store.get());
      if (req.method === 'PUT') {
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, { fehler: 'JSON erwartet' });
        let body;
        try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { fehler: 'Ungültiges JSON' }); }
        const merged = store.put(body);
        return merged ? json(res, 200, merged) : json(res, 400, { fehler: 'Ungültiger Zustand' });
      }
      return json(res, 405, { fehler: 'Methode nicht erlaubt' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { fehler: 'Methode nicht erlaubt' });
    let p = decodeURIComponent(url.pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(pub, p);
    if (!file.startsWith(pub + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return json(res, 404, { fehler: 'Nicht gefunden' });
    const ext = path.extname(file);
    const cache = ext === '.woff2' || ext === '.png' ? 'public, max-age=604800' : 'no-cache';
    return send(res, 200, req.method === 'HEAD' ? '' : fs.readFileSync(file), TYPES[ext] || 'application/octet-stream', { 'Cache-Control': cache });
  } catch (e) {
    console.error('Fehler:', e.message);
    json(res, 500, { fehler: 'Serverfehler' });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(port, '127.0.0.1', () => console.log(`Training läuft auf http://127.0.0.1:${port}`));
}
