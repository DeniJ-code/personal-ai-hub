// HTTP-Server (nur 127.0.0.1): API + statische Dateien aus public/.
// /vendor/* kommt aus node_modules (falls installiert), sonst aus public/vendor, sonst 404.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ladeConfig, APP_ORDNER } from './config.mjs';
import { oeffneDb } from './db.mjs';
import { ladeLernpfad } from './lernpfad.mjs';
import { baueStatus, markiereErledigt, nimmZurueck } from './api/status.mjs';
import { behandleChatRoute } from './api/chats.mjs';
import { behandleBelohnungRoute } from './api/belohnung.mjs';
import { speichereUpload, verarbeiteSprache, leseBody, ENDUNG_AUDIO, MAX_BYTES } from './api/dateien.mjs';
import { pruefeKonspekt } from './konspekt.mjs';
import { starteLauf } from './assistent/lauf.mjs';
import { erzeugeTranskribierer, erzeugeWorker, erzeugeSitzungen, schreibeAbschnitt, raeumeAbschnitte } from './sprache.mjs';
import { behandleSandboxRoute } from './api/sandbox.mjs';
import { erzeugeDocker } from './sandbox/docker.mjs';
import { ladeKatalog } from './sandbox/katalog.mjs';
import { ladeTerminalModule, behandleUpgrade, pruefeUpgrade } from './sandbox/terminal.mjs';
import { leseEinstellungen, schreibeEinstellungen } from './api/einstellungen.mjs';
import { STANDARD_ZEITZONE } from './spiel/serie.mjs';

const PUBLIC = join(APP_ORDNER, 'public');
const TYPEN = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};
// /vendor/<alias>/… -> node_modules/<paket>/…
// mermaid: node_modules/mermaid/dist/…, sonst public/vendor/mermaid.min.js (Seite fällt ohne beides auf Code-Blöcke zurück)
const VENDOR = { 'fontsource-inter': '@fontsource/inter', 'fontsource-jetbrains-mono': '@fontsource/jetbrains-mono', mermaid: 'mermaid/dist',
  xterm: '@xterm/xterm', 'xterm-fit': '@xterm/addon-fit' };

function json(res, status, daten) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(daten));
}

async function leseJson(req) {
  const teile = [];
  let groesse = 0;
  for await (const t of req) {
    groesse += t.length;
    if (groesse > 100_000) throw Object.assign(new Error('zu groß'), { status: 413 });
    teile.push(t);
  }
  let d;
  try { d = JSON.parse(Buffer.concat(teile).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('kein JSON'), { status: 400 }); }
  if (d === null || typeof d !== 'object' || Array.isArray(d)) throw Object.assign(new Error('kein JSON-Objekt'), { status: 400 });
  return d;
}

// Sicher innerhalb von basis auflösen (kein Ausbrechen per ../).
function innerhalb(basis, rel) {
  const voll = resolve(basis, '.' + sep + rel);
  return voll === resolve(basis) || voll.startsWith(resolve(basis) + sep) ? voll : null;
}

async function sendeDatei(res, kandidaten) {
  for (const datei of kandidaten) {
    if (!datei) continue;
    try {
      const inhalt = await readFile(datei);
      res.writeHead(200, { 'content-type': TYPEN[extname(datei)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(inhalt);
      return;
    } catch { /* nächster Kandidat */ }
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Nicht gefunden');
}

// lauf / transkribiere / auftrag sind für Tests austauschbar; konspektFertig(promise) erlaubt Tests, auf den Hintergrund-Konspekt zu warten.
// sandbox / katalog / terminalModul sind für Tests austauschbar (ohne Docker, ohne ws).
export async function starteServer({ config, db, lp, lauf = starteLauf, transkribiere, erkenne, auftrag, konspektFertig, sandbox, katalog, terminalModul, konspektBeimStart = false, vorwaermen = false }) {
  transkribiere ??= erzeugeTranskribierer(config.transkribiere);
  // Dauerhafter Worker für Abschnitte (lazy gestartet); ohne Config bzw. Test-Fake: Rückfall auf den Einmal-Aufruf
  let worker = null;
  if (!erkenne && config.whisperPython && config.whisperModell) {
    worker = erzeugeWorker({ python: config.whisperPython, modell: config.whisperModell });
    erkenne = worker.erkenne;
  }
  erkenne ??= async (datei) => ({ text: await transkribiere(datei), sprache: null });
  const sitzungen = erzeugeSitzungen({ erkenne });
  sandbox ??= erzeugeDocker(config);
  katalog ??= ladeKatalog(undefined, (e) => console.error(`Katalog: ${e.message}`));
  terminalModul ??= await ladeTerminalModule();
  const ctx = { config, db, lp, lauf, leseJson, json, sandbox, katalog, terminalModul };
  let loginGemeldet = false;
  const server = createServer(async (req, res) => {
    try {
      // Erste Einrichtung: Login einmal pro Prozess ins Log (nur dieser Header), damit man erlaubterLogin findet
      const gesehen = req.headers['tailscale-user-login'];
      if (!config.erlaubterLogin && gesehen && !loginGemeldet) {
        loginGemeldet = true;
        console.error(`Tailscale-Login gesehen: ${String(gesehen)} – in config/config.json als erlaubterLogin eintragen`);
      }
      if (config.erlaubterLogin && req.headers['tailscale-user-login'] !== config.erlaubterLogin) {
        // Nur den empfangenen Login ins Log (nie alle Header): so findet man den Wert für config.erlaubterLogin
        console.error(`403: Tailscale-User-Login "${String(req.headers['tailscale-user-login'] ?? '')}" ist nicht erlaubt`);
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end('Verboten');
      }
      let pfad;
      try { pfad = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return json(res, 400, { fehler: 'ungültige URL' }); }

      if (pfad.startsWith('/api/')) {
        const m = req.method;
        // Lokal (ohne Tailscale-Login): nur Host 127.0.0.1:<port> / localhost:<port> (Schutz gegen DNS-Rebinding)
        if (!config.erlaubterLogin) {
          const port = server.address()?.port;
          const host = String(req.headers.host ?? '').toLowerCase();
          if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return json(res, 403, { fehler: 'Verboten' });
        }
        // Schutz gegen fremde Webseiten: schreibende Aufrufe nur same-origin und mit passendem Content-Type
        if (m !== 'GET' && m !== 'HEAD') {
          // DELETE ohne Body braucht keinen Content-Type (Same-Origin-Prüfung gilt trotzdem)
          const site = req.headers['sec-fetch-site'];
          if (site && site !== 'same-origin' && site !== 'none') return json(res, 403, { fehler: 'Verboten' });
          const ct = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
          const ok = m === 'DELETE' ? true : pfad === '/api/dateien' ? ct === 'multipart/form-data'
            : (pfad === '/api/sprache' || pfad === '/api/sprache/teil') ? (ct === 'audio/webm' || ct === 'audio/ogg' || ct === 'audio/mp4')
              : (ct === 'application/json' || (m === 'POST' && /\/erledigt$/.test(pfad)));
          if (!ok) return json(res, 415, { fehler: 'Неверный тип содержимого' });
        }
        if (pfad === '/api/status' && m === 'GET') return json(res, 200, baueStatus({ config, db, lp }));
        const erl = pfad.match(/^\/api\/lektion\/([^/]+)\/erledigt$/);
        if (erl && m === 'POST') {
          // Konspekt-Prüfung im Hintergrund (blockiert die Antwort nicht)
          const onNeu = () => {
            const p = pruefeKonspekt({ db, lp, config, lauf, auftrag }).catch((e) => console.error(`Konspekt: ${e.message}`));
            konspektFertig?.(p);
          };
          if (!markiereErledigt({ db, lp, id: erl[1], onNeu })) return json(res, 404, { fehler: 'Lektion unbekannt' });
          return json(res, 200, { ok: true });
        }
        if (erl && m === 'DELETE') {
          if (!nimmZurueck({ db, lp, id: erl[1] })) return json(res, 404, { fehler: 'Lektion unbekannt' });
          return json(res, 200, { ok: true });
        }
        // zeitzone (aus der Config, nur lesbar) braucht der Browser für Tag/Nacht-Automatik und Datumsanzeige
        if (pfad === '/api/einstellungen' && m === 'GET') return json(res, 200, { ...leseEinstellungen(db), zeitzone: config.zeitzone ?? STANDARD_ZEITZONE });
        if (pfad === '/api/einstellungen' && m === 'PUT') return json(res, 200, schreibeEinstellungen(db, await leseJson(req)));
        if (pfad === '/api/dateien' && m === 'POST') {
          const chatId = Number(new URL(req.url, 'http://x').searchParams.get('chatId'));
          return json(res, 200, await speichereUpload({ config, db, req, chatId }));
        }
        if (pfad === '/api/sprache' && m === 'POST') return json(res, 200, await verarbeiteSprache({ config, req, transkribiere }));
        if (pfad === '/api/sprache/teil' && m === 'POST') {
          const q = new URL(req.url, 'http://x').searchParams;
          const ct = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
          const nr = /^\d{1,3}$/.test(q.get('nr') ?? '') ? Number(q.get('nr')) : NaN;
          const text = await sitzungen.teil(q.get('sitzung') ?? '', nr, async () => {
            const body = await leseBody(req, MAX_BYTES);
            return body.length < 1024 ? null : schreibeAbschnitt(config, body, ENDUNG_AUDIO[ct]);
          });
          return json(res, 200, { text });
        }
        if (pfad === '/api/sprache/ende' && m === 'POST') {
          const b = await leseJson(req);
          return json(res, 200, await sitzungen.ende(String(b.sitzung ?? '')));
        }
        if (await behandleChatRoute(ctx, req, res, pfad)) return;
        if (await behandleBelohnungRoute(ctx, req, res, pfad)) return;
        if (await behandleSandboxRoute(ctx, req, res, pfad)) return;
        return json(res, 404, { fehler: 'Unbekannte Route' });
      }

      if (req.method !== 'GET') return json(res, 405, { fehler: 'Nur GET' });
      if (pfad.startsWith('/vendor/')) {
        const [, , alias, ...rest] = pfad.split('/');
        const paket = VENDOR[alias];
        const rel = rest.join('/');
        return sendeDatei(res, [
          paket && innerhalb(join(APP_ORDNER, 'node_modules', paket), rel),
          innerhalb(join(PUBLIC, 'vendor'), pfad.slice('/vendor/'.length)),
          alias === 'mermaid' ? innerhalb(join(PUBLIC, 'vendor'), rel) : null,
        ]);
      }
      const rel = pfad === '/' ? 'index.html' : pfad.slice(1);
      return sendeDatei(res, [innerhalb(PUBLIC, rel)]);
    } catch (e) {
      json(res, e.status ?? 500, { fehler: e.status ? e.message : 'Interner Fehler' });
    }
  });

  // WebSocket-Upgrade nur für das Terminal; ohne Paket `ws` antwortet pruefeUpgrade mit 503
  let wss = null;
  if (terminalModul.ws) wss = new terminalModul.ws.WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    const opt = { config, port: server.address()?.port, sandbox, terminalModul, wss };
    if (wss) return behandleUpgrade(req, socket, head, opt);
    const r = pruefeUpgrade(req, opt);
    const status = r.ok ? 503 : r.status;
    socket.end(`HTTP/1.1 ${status} ${{ 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 400: 'Bad Request' }[status] ?? 'Service Unavailable'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });

  await new Promise((ok, fehler) => { server.once('error', fehler); server.listen(config.port ?? 0, '127.0.0.1', ok); });
  // Neuer Versuch für fertige Kapitel ohne Konspekt (früherer Lauf fehlgeschlagen); pruefeKonspekt arbeitet ein Kapitel nach dem anderen
  if (vorwaermen) { raeumeAbschnitte(config); try { worker?.waermeAuf(); } catch (e) { console.error(`Worker: ${e.message}`); } }
  if (konspektBeimStart) {
    konspektFertig?.(pruefeKonspekt({ db, lp, config, lauf, auftrag }).catch((e) => console.error(`Konspekt: ${e.message}`)));
  }
  return {
    port: server.address().port,
    stop: async () => {
      wss?.clients.forEach((c) => c.terminate());
      await new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
      worker?.stop();
      await sandbox.stoppeAlle?.();
    },
  };
}

// Direktstart: node src/server.mjs [config.json]
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = ladeConfig(process.argv[2]);
  if (!existsSync(config.lernpfadDatei)) { console.error(`Lernpfad fehlt: ${config.lernpfadDatei}`); process.exit(1); }
  const db = oeffneDb(join(config.datenOrdner, 'lern.db'));
  const lp = ladeLernpfad(config.lernpfadDatei);
  const sandbox = erzeugeDocker(config);
  // Beim Start sind alle Label-Container verwaist; danach alle 10 min Sweep (Lebensdauer, fehlgeschlagene rm)
  const sweep = () => sandbox.aufraeumen().catch((e) => console.error(`Sandbox-Aufräumen: ${e.message}`));
  sweep();
  setInterval(sweep, 10 * 60 * 1000).unref();
  const s = await starteServer({ config, db, lp, sandbox, konspektBeimStart: true, vorwaermen: true });
  console.log(`Lern-Assistent läuft auf http://127.0.0.1:${s.port}`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => s.stop().then(() => process.exit(0)));
}
