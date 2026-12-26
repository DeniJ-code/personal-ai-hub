// Spracherkennung: ruft den Transkribier-Befehl des Bots auf (python + Skript, kompatibel zu transkribiere.py).
// Ausgabe des Skripts: erste Zeile = Sprache, Rest = Text.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseTranskript(ausgabe) {
  const zeilen = String(ausgabe ?? '').replace(/\r/g, '').split('\n');
  return zeilen.slice(1).join('\n').trim();
}

// befehl: Pfad zu einer ausführbaren Datei ODER "python3 /pfad/skript.py" (an Leerzeichen getrennt).
export function erzeugeTranskribierer(befehl, { timeoutMs = 120_000, ausfuehren = execFile } = {}) {
  return (datei) => new Promise((ok, fehler) => {
    if (!befehl) return fehler(new Error('transkribiere nicht konfiguriert'));
    const teile = existsSync(befehl) ? [befehl] : String(befehl).split(/\s+/).filter(Boolean);
    const [bin, ...args] = teile;
    ausfuehren(bin, [...args, datei], { timeout: timeoutMs, maxBuffer: 5 * 1024 * 1024 }, (err, stdout) => {
      if (err) return fehler(err);
      const text = parseTranskript(stdout);
      if (!text) return fehler(new Error('leere Transkription'));
      ok(text);
    });
  });
}

// ---------- Dauerhafter Worker (sprache/worker.py) ----------
export const WORKER_SKRIPT = fileURLToPath(new URL('../sprache/worker.py', import.meta.url));

// Startet den Worker erst beim ersten Auftrag (lazy) und hält ihn. Aufträge laufen strikt nacheinander.
// Stirbt der Worker (oder Timeout), schlägt der laufende Auftrag fehl; der nächste startet ihn neu.
// starte: () => Kindprozess (für Tests austauschbar).
export function erzeugeWorker({ python, skript = WORKER_SKRIPT, modell, timeoutMs = 180_000, starte } = {}) {
  starte ??= () => spawn(python, ['-I', '-u', skript, '--modell', modell], { stdio: ['pipe', 'pipe', 'pipe'] });
  const warteschlange = [];
  let proz = null;
  let puffer = '';
  let aktuell = null;
  let zaehler = 0;

  const beende = (job, fehler, wert) => {
    if (!job) return;
    clearTimeout(job.timer);
    if (aktuell === job) aktuell = null;
    if (fehler) job.fehler(fehler); else job.ok(wert);
  };

  function stelleSicher() {
    if (proz) return proz;
    const p = starte();
    proz = p;
    puffer = '';
    const ende = (grund) => {
      if (proz === p) proz = null;
      beende(aktuell?.proz === p ? aktuell : null, new Error(grund));
      pumpe();
    };
    p.stdout.on('data', (d) => {
      if (proz !== p) return;
      puffer += d.toString('utf8');
      let i;
      while ((i = puffer.indexOf('\n')) >= 0) {
        const zeile = puffer.slice(0, i).trim();
        puffer = puffer.slice(i + 1);
        if (!zeile) continue;
        let a;
        try { a = JSON.parse(zeile); } catch { continue; }
        if (!aktuell || a?.id !== aktuell.id) continue;
        if (a.fehler) beende(aktuell, new Error(String(a.fehler)));
        else beende(aktuell, null, { text: String(a.text ?? '').trim(), sprache: a.sprache ?? null });
        pumpe();
      }
    });
    p.stderr?.on('data', () => {}); // Meldungen der Bibliotheken verwerfen (Pipe darf nicht volllaufen)
    p.stdin.on('error', () => {});
    p.on('error', (e) => ende(`Worker-Start fehlgeschlagen: ${e.message}`));
    p.on('close', () => ende('Worker beendet'));
    return p;
  }

  function pumpe() {
    if (aktuell || !warteschlange.length) return;
    const job = warteschlange.shift();
    aktuell = job;
    let p;
    try { p = stelleSicher(); } catch (e) { beende(job, e); return pumpe(); }
    job.proz = p;
    job.timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* weg */ } }, timeoutMs);
    job.timer.unref?.();
    try { p.stdin.write(JSON.stringify({ id: job.id, datei: job.datei, sprache: job.sprache ?? null }) + '\n'); } catch { /* close-Handler meldet */ }
  }

  return {
    erkenne: (datei, { sprache } = {}) => new Promise((ok, fehler) => {
      warteschlange.push({ id: ++zaehler, datei, sprache, ok, fehler });
      pumpe();
    }),
    // Modell vorladen: ein leerer Auftrag startet den Prozess (Fehler egal, lazy Start bleibt Rückfall)
    waermeAuf: () => { stelleSicher(); },
    stop: () => { const p = proz; proz = null; try { p?.kill('SIGKILL'); } catch { /* weg */ } },
  };
}

// ---------- Sitzungen: Abschnitte während der Aufnahme ----------
const SITZUNG_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const MAX_ABSCHNITTE = 100;
const MAX_SITZUNGEN = 20;

export function erzeugeSitzungen({ erkenne, ttlMs = 10 * 60_000, jetzt = () => Date.now() }) {
  const sitzungen = new Map();
  const fehler = (status, text) => Object.assign(new Error(text), { status });

  const aufraeumen = () => { for (const [id, s] of sitzungen) if (jetzt() - s.zuletzt > ttlMs) sitzungen.delete(id); };

  return {
    anzahl: () => sitzungen.size,
    // ladeDatei: async () => { pfad, loesche } | null (null = leerer Abschnitt). Der Abschnitt wird sofort registriert,
    // damit ende() auch auf noch hochladende Abschnitte wartet.
    async teil(id, nr, ladeDatei) {
      aufraeumen();
      if (!SITZUNG_ID.test(String(id)) || !Number.isInteger(nr) || nr < 0 || nr >= MAX_ABSCHNITTE) throw fehler(400, 'Неверный запрос');
      let s = sitzungen.get(id);
      if (!s) {
        if (sitzungen.size >= MAX_SITZUNGEN) throw fehler(429, 'Слишком много записей');
        s = { teile: new Map(), kette: Promise.resolve(), sprache: null, zuletzt: jetzt() };
        sitzungen.set(id, s);
      }
      if (s.teile.has(nr)) throw fehler(409, 'Фрагмент уже есть');
      s.zuletzt = jetzt();
      // pro Sitzung der Reihe nach: die erkannte Sprache des ersten Abschnitts gilt fest für die folgenden
      // Upload sofort einlesen (nicht erst, wenn der vorige Abschnitt fertig erkannt ist)
      const geladen = Promise.resolve().then(ladeDatei);
      geladen.catch(() => {});
      const p = s.kette.then(async () => {
        const d = await geladen;
        if (!d) return '';
        try {
          const r = await erkenne(d.pfad, { sprache: s.sprache });
          if (r.sprache && !s.sprache && r.text) s.sprache = r.sprache;
          return r.text;
        } finally { d.loesche?.(); }
      });
      s.kette = p.catch(() => {});
      s.teile.set(nr, p);
      p.catch(() => {}); // Fehler meldet der Aufrufer bzw. ende()
      try { return await p; } catch (e) { throw e?.status ? e : fehler(502, 'Не удалось распознать запись'); }
    },
    // Wartet auf alle Abschnitte und setzt den Text nach Nummer zusammen; die Sitzung ist danach weg.
    async ende(id) {
      aufraeumen();
      const s = sitzungen.get(id);
      if (!s) throw fehler(404, 'Запись не найдена');
      const nummern = [...s.teile.keys()].sort((a, b) => a - b);
      const ergebnisse = await Promise.allSettled(nummern.map((n) => s.teile.get(n)));
      sitzungen.delete(id);
      const fehlgeschlagen = ergebnisse.some((e) => e.status === 'rejected');
      const text = ergebnisse.filter((e) => e.status === 'fulfilled').map((e) => e.value.trim()).filter(Boolean).join(' ');
      if (!text) throw fehler(502, 'Не удалось распознать запись');
      return fehlgeschlagen ? { text, unvollstaendig: true } : { text };
    },
  };
}

// Hilfen für die Route: Abschnitt-Datei aus dem Body schreiben (Endung nach Content-Type).
export function schreibeAbschnitt(config, body, endung) {
  const ordner = join(config.datenOrdner, 'tmp');
  mkdirSync(ordner, { recursive: true });
  const pfad = join(ordner, `teil-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${endung}`);
  writeFileSync(pfad, body);
  return { pfad, loesche: () => rmSync(pfad, { force: true }) };
}

// Übrig gebliebene Abschnitt-Dateien (Absturz mitten in der Aufnahme) beim Start entfernen.
export function raeumeAbschnitte(config) {
  const ordner = join(config.datenOrdner, 'tmp');
  try { for (const n of readdirSync(ordner)) if (/^teil-/.test(n)) rmSync(join(ordner, n), { force: true }); } catch { /* kein Ordner */ }
}
