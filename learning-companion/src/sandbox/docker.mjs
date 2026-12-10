// Container-Verwaltung für die Sandbox. Befehl: config.dockerBin (docker oder podman, rootless).
// Alle Aufrufe laufen über eine austauschbare run()-Funktion (Tests ohne Docker).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { parseCheckAusgabe } from './katalog.mjs';

export const STANDARD_IMAGE = 'lern-assistent-sandbox:1';
export const LABEL = 'lern-assistent=1';
export const LEBENSDAUER_MS = 60 * 60 * 1000;
export const VERLAUF_MAX = 8 * 1024;
const HOME = '/home/lernen';

// Echter Aufruf: sammelt Ausgabe, optional Eingabe (stdin) und Zeitlimit.
export function echtesRun(bin, args, { input, timeoutMs = 60_000, env } = {}) {
  return new Promise((fertig) => {
    let kind;
    try { kind = spawn(bin, args, { stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'], env: env ?? process.env }); } catch (e) {
      return fertig({ code: -1, stdout: '', stderr: e.message });
    }
    let out = '', err = '', fertigGemeldet = false;
    const ende = (r) => { if (!fertigGemeldet) { fertigGemeldet = true; clearTimeout(t); fertig(r); } };
    const t = setTimeout(() => { kind.kill('SIGKILL'); ende({ code: -1, stdout: out, stderr: `${err}\nZeitlimit` }); }, timeoutMs);
    kind.stdout.setEncoding('utf8'); kind.stderr.setEncoding('utf8');
    kind.stdout.on('data', (d) => { if (out.length < 1_000_000) out += d; });
    kind.stderr.on('data', (d) => { if (err.length < 100_000) err += d; });
    kind.on('error', (e) => ende({ code: -1, stdout: out, stderr: e.message }));
    kind.on('close', (code) => ende({ code: code ?? -1, stdout: out, stderr: err }));
    if (input != null) { kind.stdin.on('error', () => {}); kind.stdin.end(input); }
  });
}

// Argumente für `docker run` (ohne Programmname). Reihenfolge und Werte sind fest vorgegeben.
// stufe 0 = alle Limits; 1 = ohne cpus/memory/memory-swap/init (Rootless ohne cgroup-Delegation); 2 = zusätzlich ohne pids-limit.
// Immer dabei: network none, read-only, tmpfs, cap-drop ALL, no-new-privileges, Benutzer lernen.
export function baueRunArgs({ name, image = STANDARD_IMAGE, stufe = 0 }) {
  return [
    'run', '-d',
    '--name', name,
    '--label', LABEL,
    '--network', 'none',
    ...(stufe < 1 ? ['--memory', '256m', '--memory-swap', '256m', '--cpus', '0.5'] : []),
    ...(stufe < 2 ? ['--pids-limit', '128'] : []),
    '--read-only',
    ...(stufe < 1 ? ['--init'] : []),
    '--tmpfs', `${HOME}:rw,exec,nosuid,uid=1000,gid=1000,mode=755,size=64m`,
    '--tmpfs', '/tmp:rw,nosuid,size=16m',
    '--security-opt', 'no-new-privileges',
    '--cap-drop', 'ALL',
    '--user', 'lernen',
    '--workdir', HOME,
    '--hostname', 'sandbox',
    image, 'sleep', 'infinity',
  ];
}

// Skript ausführen (Text als Argument, nicht über stdin: Befehle im Skript können stdin nicht verschlucken)
export const baueSkriptArgs = (id, skript, umgebung = {}) => [
  'exec', '-e', `HOME=${HOME}`, ...Object.entries(umgebung).flatMap(([k, v]) => ['-e', `${k}=${v}`]), '-w', HOME, id, 'bash', '-c', skript,
];

// Terminal: mit echtem pty (node-pty) `-it`; ohne pty über `script` im Container
export function baueTerminalArgs(id, { pty }) {
  const basis = ['exec', pty ? '-it' : '-i', '-e', `HOME=${HOME}`, '-e', 'TERM=xterm-256color', '-w', HOME, id];
  return pty ? [...basis, 'bash', '-l'] : [...basis, 'script', '-q', '-c', 'bash -l', '/dev/null'];
}

// "2026-12-10 10:00:00 +0100 CET" -> Millisekunden (oder null)
export function parseErstelltAm(text) {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.\d+)? ([+-]\d{4})/.exec(String(text).trim());
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}${m[3].slice(0, 3)}:${m[3].slice(3)}`);
  return Number.isNaN(t) ? null : t;
}

export function erzeugeDocker(config = {}, { run = echtesRun, jetzt = Date.now, lebensdauerMs = LEBENSDAUER_MS } = {}) {
  const bin = config.dockerBin ?? 'docker';
  const image = config.sandboxImage ?? STANDARD_IMAGE;
  const aktiv = new Map(); // containerName -> { aufgabeId, timer, verlauf }
  let verfuegbarBis = 0, verfuegbarWert = false;

  const verfuegbar = async () => {
    if (jetzt() < verfuegbarBis) return verfuegbarWert;
    const r = await run(bin, ['info', '--format', '{{.ServerVersion}}'], { timeoutMs: 8000 });
    verfuegbarWert = r.code === 0;
    verfuegbarBis = jetzt() + (verfuegbarWert ? 10_000 : 3000);
    return verfuegbarWert;
  };

  const zuEntfernen = new Set(); // Container, deren `rm` fehlgeschlagen ist (nächster Sweep versucht es erneut)

  // Aus der Verwaltung nehmen und entfernen; schlägt `rm` fehl, bleibt der Name für den nächsten Sweep gemerkt
  const entferne = async (id) => {
    const e = aktiv.get(id);
    if (e) { clearTimeout(e.timer); aktiv.delete(id); }
    const r = await run(bin, ['rm', '-f', id], { timeoutMs: 20_000 });
    if (r.code === 0 || /no such container/i.test(r.stderr ?? '')) zuEntfernen.delete(id); else zuEntfernen.add(id);
  };

  async function starte(aufgabe, aufgabeId = null) {
    const id = `lern-${randomBytes(6).toString('hex')}`;
    // vor dem Start eintragen: ein Sweep hält den Container nie für verwaist, auch bei Zeitlimit von `docker run`
    const eintrag = { aufgabeId, timer: null, verlauf: '', gestartet: jetzt(), startwert: null, bereit: false };
    aktiv.set(id, eintrag);
    let r = await run(bin, baueRunArgs({ name: id, image }), { timeoutMs: 60_000 });
    // Fallback: scheitert der Start an Ressourcen-Limits (kein cgroup-Zugriff, kein docker-init), ohne diese Limits erneut
    for (let stufe = 1; r.code !== 0 && stufe <= 2; stufe++) {
      const grenze = stufe === 1 ? /cpus|cpu|memory|swap|cgroup|\binit\b|nano/i : /pids|cgroup/i;
      if (!grenze.test(r.stderr ?? '')) break;
      console.error(`Sandbox: Start mit Limits fehlgeschlagen (${String(r.stderr).trim().slice(-150)}) – neuer Versuch ohne ${stufe === 1 ? 'CPU-/Speicher-Limits und --init' : 'pids-Limit'}`);
      await run(bin, ['rm', '-f', id], { timeoutMs: 20_000 });
      r = await run(bin, baueRunArgs({ name: id, image, stufe }), { timeoutMs: 60_000 });
    }
    if (r.code !== 0) { await entferne(id); throw new Error(`Container-Start fehlgeschlagen: ${r.stderr.trim().slice(-300)}`); }
    eintrag.timer = setTimeout(() => { entferne(id).catch(() => {}); }, lebensdauerMs);
    eintrag.timer.unref?.();
    if (aufgabe?.setup) {
      const s = await run(bin, baueSkriptArgs(id, aufgabe.setup), { timeoutMs: 60_000 });
      if (s.code !== 0) { await entferne(id); throw new Error(`Setup fehlgeschlagen: ${s.stderr.trim().slice(-300)}`); }
      // Erwartungswert für die Prüfung vom Server lesen (nicht aus einer vom Benutzer beschreibbaren Datei)
      if (aufgabe.startwert) {
        const w = await run(bin, baueSkriptArgs(id, aufgabe.startwert), { timeoutMs: 20_000 });
        const wert = w.stdout.trim();
        if (w.code === 0 && /^[\w.-]{1,100}$/.test(wert)) eintrag.startwert = wert;
      }
    }
    eintrag.bereit = true; // erst jetzt für Prüfung, Terminal und Wiederverwendung sichtbar
    return { containerId: id };
  }

  const NOTIZ = 'Не удалось выполнить проверку. Попробуй ещё раз.';
  async function pruefe(id, aufgabe) {
    const e = aktiv.get(id);
    if (!e?.bereit) throw new Error('Container nicht aktiv');
    const r = await run(bin, baueSkriptArgs(id, aufgabe.check, e.startwert ? { LERN_START: e.startwert } : {}), { timeoutMs: 30_000 });
    const p = parseCheckAusgabe(r.stdout);
    if (r.code !== 0 || p.punkte.length !== aufgabe.punkte.length) {
      return { ok: false, punkte: aufgabe.punkte.map((text) => ({ text, ok: false })), notiz: NOTIZ };
    }
    return p;
  }

  async function setzeZurueck(id, aufgabe) {
    const aufgabeId = aktiv.get(id)?.aufgabeId ?? null;
    await entferne(id);
    return starte(aufgabe, aufgabeId);
  }

  // Sweep: entfernt alle Label-Container, die dieser Prozess nicht verwaltet (verwaist, z. B. nach Neustart oder
  // abgebrochenem Start), verwaltete über lebensdauerMs und früher fehlgeschlagene `rm`.
  async function aufraeumen() {
    if (!(await verfuegbar())) return 0;
    const r = await run(bin, ['ps', '-a', '--filter', `label=${LABEL}`, '--format', '{{.Names}}\t{{.CreatedAt}}'], { timeoutMs: 15_000 });
    if (r.code !== 0) return 0;
    const gesehen = new Set();
    let n = 0;
    for (const z of r.stdout.split('\n')) {
      const [name, erstellt] = z.split('\t');
      if (!name) continue;
      gesehen.add(name);
      const e = aktiv.get(name);
      if (e) {
        const t = parseErstelltAm(erstellt ?? '') ?? e.gestartet;
        if (jetzt() - t > lebensdauerMs) { await entferne(name); n++; }
      } else { await entferne(name); n++; }
    }
    for (const id of [...zuEntfernen]) if (!gesehen.has(id)) await entferne(id); // Rest aus früheren Fehlern
    return n;
  }

  return {
    bin, image, verfuegbar, starte, pruefe, setzeZurueck, aufraeumen,
    stoppe: entferne,
    stoppeAlle: async () => { await Promise.all([...aktiv.keys()].map((id) => entferne(id).catch(() => {}))); },
    istAktiv: (id) => aktiv.get(id)?.bereit === true,
    containerFuer: (aufgabeId) => [...aktiv].find(([, e]) => e.bereit && e.aufgabeId === aufgabeId)?.[0] ?? null,
    // Terminal-Ausgabe der letzten ~8 KB je Container (für die Prüfung erzeugter Aufgaben)
    haengeVerlaufAn(id, text) {
      const e = aktiv.get(id);
      if (e?.bereit) e.verlauf = (e.verlauf + text).slice(-VERLAUF_MAX);
    },
    verlauf: (id) => (aktiv.get(id)?.bereit ? aktiv.get(id).verlauf : ''),
  };
}
