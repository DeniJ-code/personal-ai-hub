// Kapitel-Konspekt: fertiges Kapitel -> Markdown-Datei im Obsidian-Eingang (raw/) + Auftrag an das Obsidian-Topic.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { kapitelFertig } from './spiel/fortschritt.mjs';
import { ortstag } from './spiel/serie.mjs';

const execFileP = promisify(execFile);

// Sperre pro Kapitel innerhalb des Prozesses (zusätzlich schützt der Primärschlüssel in konspekte)
const laeuft = new Set();

const standardAuftrag = (config) => (topic, text) => execFileP(config.auftragBin, [topic, text]);

function baueAnfrage(kapitel, db) {
  const zeilen = [];
  for (const l of kapitel.lektionen) {
    zeilen.push(`## Урок: ${l.titel}`);
    const eintraege = db.prepare('SELECT art, text FROM gedaechtnis WHERE lektion_id = ? ORDER BY id').all(l.id);
    for (const art of ['tagebuch', 'luecke']) {
      for (const z of eintraege.filter((x) => x.art === art)) zeilen.push(`- ${art === 'tagebuch' ? 'Дневник' : 'Пробел'}: ${z.text}`);
    }
  }
  return [
    `Составь чистый конспект по главе «${kapitel.titel}» на русском языке в формате Markdown.`,
    'Структура: заголовок второго уровня для каждой темы урока, ключевые идеи, типичные ошибки (из пробелов ниже), в конце 3 вопроса для повторения.',
    'Термины и код оставляй в оригинале. Без frontmatter, без заголовка первого уровня, без упоминания сроков и дедлайнов. Отвечай только текстом конспекта.',
    '',
    'Материал:',
    ...zeilen,
  ].join('\n');
}

// Datei nie überschreiben: bei Namenskonflikt -2, -3, …
function schreibeNeu(ordner, basis, inhalt) {
  mkdirSync(ordner, { recursive: true });
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${basis}.md` : `${basis}-${n}.md`;
    try {
      writeFileSync(join(ordner, name), inhalt, { flag: 'wx' });
      return name;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

async function erzeuge({ db, kapitel, config, lauf, auftrag, jetzt, log }) {
  const arbeit = join(config.datenOrdner, 'arbeit', `konspekt-${kapitel.id}`);
  mkdirSync(arbeit, { recursive: true });
  const r = await lauf({
    text: baueAnfrage(kapitel, db),
    modell: 'sonnet',
    aufwand: 'medium',
    claudeBin: config.claudeBin,
    zeitzone: config.zeitzone,
    cwd: arbeit,
    werkzeuge: '',
    verboten: ['Read', 'Grep', 'Glob'], // das Modell schreibt nur Text, alles Material steht im Prompt
  });
  if (r.fehler || !r.text?.trim()) {
    log(`Konspekt ${kapitel.id}: Lauf fehlgeschlagen (${r.fehler ?? 'leer'})`);
    return null;
  }
  const tag = ortstag(jetzt.toISOString(), config.zeitzone);
  const kopf = `---\ntitle: "Конспект: ${kapitel.titel.replace(/"/g, '\\"')}"\nupdated: ${tag}\ntags: [typ/rohquelle, lernpfad]\n---\n\n`;
  const name = schreibeNeu(config.rawOrdner, `${tag}-lernpfad-${kapitel.id}`, kopf + r.text.trim() + '\n');
  db.prepare('INSERT OR IGNORE INTO konspekte (kapitel_id, datei, zeit) VALUES (?, ?, ?)').run(kapitel.id, name, jetzt.toISOString());
  try {
    await auftrag('obsidian', `Neuer Lernpfad-Konspekt in raw/: ${name}. Bitte nach Программирование einsortieren (eigene Notiz, Stil wie die Nachbarn, Übersicht + sortspec aktualisieren, Log.md). Inhalt nicht kürzen.`);
  } catch (e) {
    log(`Konspekt ${kapitel.id}: Auftrag fehlgeschlagen (${e.message}) – Datei ${name} liegt in raw/`);
  }
  return name;
}

// Gibt den Namen der zuletzt erzeugten Datei zurück, sonst null.
export async function pruefeKonspekt({ db, lp, config, lauf, auftrag, jetzt = new Date(), log = (m) => console.error(m) }) {
  auftrag ??= standardAuftrag(config);
  const erledigt = new Set(db.prepare('SELECT lektion_id FROM lektion_status WHERE erledigt_am IS NOT NULL').all().map((z) => z.lektion_id));
  let ergebnis = null;
  for (const kapitel of lp.kapitel) {
    if (laeuft.has(kapitel.id) || !kapitelFertig(kapitel, erledigt)) continue;
    laeuft.add(kapitel.id);
    try {
      if (db.prepare('SELECT 1 FROM konspekte WHERE kapitel_id = ?').get(kapitel.id)) continue;
      ergebnis = (await erzeuge({ db, kapitel, config, lauf, auftrag, jetzt, log })) ?? ergebnis;
    } catch (e) {
      log(`Konspekt ${kapitel.id}: ${e.message}`);
    } finally {
      laeuft.delete(kapitel.id);
    }
  }
  return ergebnis;
}
