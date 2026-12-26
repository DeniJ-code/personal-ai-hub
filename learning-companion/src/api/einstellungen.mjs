// Einstellungen (Tabelle einstellungen): tempoAnzeigen (Standard true), thema (auto|tag|nacht).
const THEMEN = ['auto', 'tag', 'nacht'];

export function leseEinstellungen(db) {
  const zeilen = Object.fromEntries(db.prepare('SELECT schluessel, wert FROM einstellungen').all().map((z) => [z.schluessel, z.wert]));
  return {
    tempoAnzeigen: zeilen.tempoAnzeigen === undefined ? true : zeilen.tempoAnzeigen === '1',
    thema: THEMEN.includes(zeilen.thema) ? zeilen.thema : 'auto',
  };
}

// Prüft und speichert; wirft bei ungültigen Werten einen Fehler mit .status = 400.
export function schreibeEinstellungen(db, eingabe) {
  const fehler = (m) => Object.assign(new Error(m), { status: 400 });
  if (typeof eingabe !== 'object' || eingabe === null) throw fehler('Objekt erwartet');
  const sql = db.prepare('INSERT INTO einstellungen (schluessel, wert) VALUES (?, ?) ON CONFLICT(schluessel) DO UPDATE SET wert = excluded.wert');
  if ('tempoAnzeigen' in eingabe && typeof eingabe.tempoAnzeigen !== 'boolean') throw fehler('tempoAnzeigen: boolean');
  if ('thema' in eingabe && !THEMEN.includes(eingabe.thema)) throw fehler('thema: auto|tag|nacht');
  if ('tempoAnzeigen' in eingabe) sql.run('tempoAnzeigen', eingabe.tempoAnzeigen ? '1' : '0');
  if ('thema' in eingabe) sql.run('thema', eingabe.thema);
  return leseEinstellungen(db);
}
