// Status für die Startseite und "Lektion erledigt".
import { alleLektionen, findeLektion } from '../lernpfad.mjs';
import { XP, rang } from '../spiel/xp.mjs';
import { ortstag, serie } from '../spiel/serie.mjs';
import { rostig } from '../spiel/rost.mjs';
import { tempo } from '../spiel/tempo.mjs';
import { fortschritt } from '../spiel/fortschritt.mjs';
import { leseEinstellungen } from './einstellungen.mjs';

export const FRAGEN_WIEDERHOLUNG = 3;

export function baueStatus({ config, db, lp, jetzt = new Date() }) {
  const tag = (iso) => ortstag(iso, config.zeitzone);
  const heute = tag(jetzt.toISOString());
  const erledigtZeilen = db.prepare('SELECT lektion_id, erledigt_am FROM lektion_status WHERE erledigt_am IS NOT NULL').all();
  const erledigtIds = new Set(erledigtZeilen.map((z) => z.lektion_id));
  const erledigtAm = new Map(erledigtZeilen.map((z) => [z.lektion_id, z.erledigt_am]));
  const xpZeilen = db.prepare('SELECT zeit, punkte FROM xp').all();
  const xpGesamt = xpZeilen.reduce((s, z) => s + z.punkte, 0);
  const einst = leseEinstellungen(db);

  const geschenke = new Map(db.prepare('SELECT kapitel_id, text FROM geschenke').all().map((z) => [z.kapitel_id, z.text]));
  const fort = new Map(fortschritt(lp, erledigtIds).map((f) => [f.kapitelId, f]));
  const kapitel = lp.kapitel.map((k) => ({
    id: k.id,
    titel: k.titel,
    erledigt: fort.get(k.id).erledigt,
    gesamt: fort.get(k.id).gesamt,
    boss: k.boss?.titel ?? null,
    geschenk: geschenke.get(k.id) || null,
    geschenkGefragt: geschenke.has(k.id),
    lektionen: k.lektionen.map((l) => ({ id: l.id, titel: l.titel, erledigt: erledigtIds.has(l.id), erledigtAm: erledigtAm.get(l.id) ?? null, skill: l.skill })),
  }));

  // Skills: Reihenfolge des ersten Auftretens
  const skillIds = [...new Set(alleLektionen(lp).map((l) => l.skill))];
  const skills = skillIds.map((id) => {
    const ls = alleLektionen(lp).filter((l) => l.skill === id);
    const fertige = ls.filter((l) => erledigtIds.has(l.id));
    const letzte = fertige.map((l) => erledigtAm.get(l.id)).sort().at(-1);
    // Gruppen (Wechsel-Option) zählen einmal und gelten als erledigt, sobald ein Mitglied erledigt ist
    const gruppen = new Set(ls.filter((l) => l.gruppe).map((l) => l.gruppe));
    const einheitenGesamt = ls.filter((l) => !l.gruppe).length + gruppen.size;
    const einheitenFertig = fertige.filter((l) => !l.gruppe).length + new Set(fertige.filter((l) => l.gruppe).map((l) => l.gruppe)).size;
    return { id, stand: einheitenFertig / einheitenGesamt, rostig: rostig(letzte ? tag(letzte) : null, heute) };
  });

  // aktuell = erste nicht erledigte Lektion; Kapitel-Nummer/Position als Zusatz für die Anzeige
  let aktuell = null;
  for (const [ki, k] of lp.kapitel.entries()) {
    const fertigeGruppen = new Set(k.lektionen.filter((l) => l.gruppe && erledigtIds.has(l.id)).map((l) => l.gruppe));
    const li = k.lektionen.findIndex((l) => !erledigtIds.has(l.id) && !(l.gruppe && fertigeGruppen.has(l.gruppe)));
    if (li >= 0) {
      const l = k.lektionen[li];
      aktuell = { lektionId: l.id, titel: l.titel, skill: l.skill, kapitelId: k.id, kapitelNr: ki + 1, kapitelTitel: k.titel, nr: li + 1, stunden: l.stunden };
      break;
    }
  }

  const faellig = db.prepare('SELECT id, lektion_id, faellig_am FROM wiederholungen WHERE erledigt_am IS NULL AND faellig_am <= ? ORDER BY faellig_am, id').all(heute);
  const wiederholungFaellig = faellig.map((w) => ({
    id: w.id, lektionId: w.lektion_id, titel: findeLektion(lp, w.lektion_id)?.titel ?? w.lektion_id, faelligAm: w.faellig_am,
  }));

  return {
    rang: rang(xpGesamt),
    xp: xpGesamt,
    serie: serie(xpZeilen.map((z) => tag(z.zeit)), heute),
    tempo: einst.tempoAnzeigen ? tempo(lp, erledigtIds, heute, config.startDatum, config.zielDatum) : null,
    kapitel,
    skills,
    aktuell,
    wiederholungFaellig,
    konstanten: { xpWiederholung: XP.wiederholung, fragenWiederholung: FRAGEN_WIEDERHOLUNG },
  };
}

// Idempotent: nur beim ersten Mal wird erledigt_am gesetzt und 20 XP gebucht. Gibt false zurück bei unbekannter Lektion.
// onNeu wird nach dem Commit nur bei der ersten Erledigung aufgerufen.
export function markiereErledigt({ db, lp, id, jetzt = new Date(), onNeu }) {
  if (!findeLektion(lp, id)) return false;
  const zeit = jetzt.toISOString();
  let erstmals = false;
  db.exec('BEGIN');
  try {
    // Upsert: auch eine vorhandene Zeile mit erledigt_am NULL wird erledigt; changes > 0 nur beim ersten Mal
    const neu = db.prepare('INSERT INTO lektion_status (lektion_id, erledigt_am) VALUES (?, ?) ON CONFLICT(lektion_id) DO UPDATE SET erledigt_am = excluded.erledigt_am WHERE lektion_status.erledigt_am IS NULL').run(id, zeit).changes > 0;
    if (neu) db.prepare('INSERT INTO xp (zeit, art, punkte, bezug) VALUES (?, ?, ?, ?)').run(zeit, 'lektion', XP.lektion, id);
    db.exec('COMMIT');
    erstmals = neu;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  if (erstmals) onNeu?.();
  return true;
}

// Nimmt "erledigt" zurück: erledigt_am = NULL und genau die Lektions-XP (art 'lektion') entfernen.
// Besprechungs-XP und ein geschriebener Konspekt bleiben. Idempotent; false bei unbekannter Lektion.
export function nimmZurueck({ db, lp, id }) {
  if (!findeLektion(lp, id)) return false;
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE lektion_status SET erledigt_am = NULL WHERE lektion_id = ?').run(id);
    db.prepare("DELETE FROM xp WHERE art = 'lektion' AND bezug = ?").run(id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return true;
}
