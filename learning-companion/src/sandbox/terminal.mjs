// Terminal per WebSocket: /ws/terminal/<containerId> <-> `docker exec -it <id> bash -l`.
// `ws` und `node-pty` sind optionale Pakete (npm install); fehlen sie, antwortet der Server mit 503
// (ohne node-pty: Rückfall auf `docker exec -i` + `script` im Container).
import { spawn } from 'node:child_process';
import { baueTerminalArgs } from './docker.mjs';

// Je nach Paket (ESM/CJS) liegt die gesuchte Eigenschaft am Namespace oder an `default`:
// das Modul nehmen, das sie wirklich hat (`ws` hat WebSocketServer am Namespace, nicht am Default).
export async function ladeTerminalModule(laden = (n) => import(n)) {
  const hole = async (n, eigenschaft) => {
    try {
      const m = await laden(n);
      if (m?.[eigenschaft]) return m;
      return m?.default?.[eigenschaft] ? m.default : null;
    } catch { return null; }
  };
  return { ws: await hole('ws', 'WebSocketServer'), pty: await hole('node-pty', 'spawn') };
}

const PFAD = /^\/ws\/terminal\/(lern-[0-9a-f]{12})$/;

// Gleiche Regeln wie bei HTTP (Login-Header, Host) plus Origin; danach Pfad und Container.
// → { ok:true, containerId } | { ok:false, status, text }
export function pruefeUpgrade(req, { config, port, sandbox, terminalModul }) {
  const nein = (status, text) => ({ ok: false, status, text });
  if (config.erlaubterLogin && req.headers['tailscale-user-login'] !== config.erlaubterLogin) return nein(403, 'Verboten');
  const host = String(req.headers.host ?? '').toLowerCase();
  if (!config.erlaubterLogin && host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return nein(403, 'Verboten');
  const origin = req.headers.origin;
  if (origin) {
    let o;
    try { o = new URL(origin); } catch { return nein(403, 'Verboten'); }
    if (o.host.toLowerCase() !== host) return nein(403, 'Verboten');
  }
  if (req.method !== 'GET') return nein(405, 'Nur GET');
  let pfad;
  try { pfad = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return nein(400, 'Ungueltige URL'); }
  const m = PFAD.exec(pfad);
  if (!m) return nein(404, 'Nicht gefunden');
  if (!terminalModul?.ws) return nein(503, 'Terminal nicht installiert');
  if (!sandbox.istAktiv(m[1])) return nein(404, 'Unbekannter Container');
  return { ok: true, containerId: m[1] };
}

function antwortFehler(socket, status, text) {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  socket.destroy();
}

// Einheitliche Schnittstelle über pty bzw. Pipe-Prozess
function starteProzess({ bin, id, pty, cols, rows }) {
  if (pty) {
    const p = pty.spawn(bin, baueTerminalArgs(id, { pty: true }), { name: 'xterm-256color', cols, rows, env: process.env });
    return {
      write: (d) => p.write(d), resize: (c, r) => { try { p.resize(c, r); } catch { /* beendet */ } }, kill: () => { try { p.kill(); } catch { /* weg */ } },
      onData: (cb) => p.onData(cb), onExit: (cb) => p.onExit(cb),
    };
  }
  const k = spawn(bin, baueTerminalArgs(id, { pty: false }), { stdio: ['pipe', 'pipe', 'pipe'] });
  k.stdin.on('error', () => {});
  return {
    write: (d) => k.stdin.write(d), resize: () => {}, kill: () => k.kill('SIGKILL'),
    onData: (cb) => { k.stdout.on('data', (d) => cb(d.toString('utf8'))); k.stderr.on('data', (d) => cb(d.toString('utf8'))); },
    onExit: (cb) => k.on('close', cb),
  };
}

// Pro Container höchstens eine Terminal-Verbindung (neue ersetzt die alte)
const offen = new Map();

export function behandleUpgrade(req, socket, head, { config, port, sandbox, terminalModul, wss }) {
  const r = pruefeUpgrade(req, { config, port, sandbox, terminalModul });
  if (!r.ok) return antwortFehler(socket, r.status, r.text);
  wss.handleUpgrade(req, socket, head, (ws) => {
    const id = r.containerId;
    offen.get(id)?.close();
    offen.set(id, ws);
    let proz;
    try { proz = starteProzess({ bin: sandbox.bin, id, pty: terminalModul.pty, cols: 80, rows: 24 }); } catch { ws.close(1011, 'Terminal-Start fehlgeschlagen'); return; }
    proz.onData((d) => {
      sandbox.haengeVerlaufAn(id, d);
      if (ws.readyState === 1) ws.send(d);
    });
    proz.onExit(() => { if (ws.readyState === 1) ws.close(1000, 'Terminal beendet'); });
    // Binär = Eingabe; Text = Steuerung ({"t":"resize","cols":n,"rows":n})
    ws.on('message', (daten, istBinaer) => {
      if (istBinaer) { proz.write(daten.toString('utf8')); return; }
      try {
        const c = JSON.parse(daten.toString('utf8'));
        if (c?.t === 'resize' && Number.isInteger(c.cols) && Number.isInteger(c.rows)) proz.resize(Math.min(300, Math.max(2, c.cols)), Math.min(100, Math.max(2, c.rows)));
      } catch { /* ignorieren */ }
    });
    ws.on('close', () => { if (offen.get(id) === ws) offen.delete(id); proz.kill(); });
    ws.on('error', () => proz.kill());
  });
}
