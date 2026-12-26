// Tests für den Dirigenten (Rückkanal, Lagebild, Tagebuch). Start: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { neueGruppe, ergebnis, faellige, ruecklaufText, leseLage, notiere, MAX_RUNDEN, SAMMEL_MS } from "../src/dirigent.mjs";

function speicher() {
  const daten = {};
  return { lade: (n, s) => (n in daten ? structuredClone(daten[n]) : s), speichere: (n, w) => { daten[n] = structuredClone(w); } };
}

test("Gruppe ist erst fertig, wenn alle Ziele geantwortet haben", () => {
  const sp = speicher();
  const id = neueGruppe(sp, { runde: 1, ziele: ["deals", "notizen"] });
  assert.equal(ergebnis(sp, id, "deals", "3 Angebote gefunden"), null);
  const g = ergebnis(sp, id, "notizen", "Notiz angelegt");
  assert.equal(g.runde, 1);
  assert.deepEqual(g.ergebnisse.map((e) => e.ziel), ["deals", "notizen"]);
  assert.equal(ergebnis(sp, id, "deals", "nochmal"), null, "Gruppe ist danach weg");
});

test("zwei Weitergaben an dasselbe Topic brauchen zwei Ergebnisse", () => {
  const sp = speicher();
  const id = neueGruppe(sp, { runde: 1, ziele: ["deals", "deals"] });
  assert.equal(ergebnis(sp, id, "deals", "eins"), null);
  assert.ok(ergebnis(sp, id, "deals", "zwei"));
});

test("unbekannte Gruppe oder fremdes Ziel → null", () => {
  const sp = speicher();
  assert.equal(ergebnis(sp, "gibtsnicht", "deals", "x"), null);
  const id = neueGruppe(sp, { runde: 1, ziele: ["deals"] });
  assert.equal(ergebnis(sp, id, "notizen", "x"), null);
});

test("faellige: nach 20 min Rücklauf mit Teilergebnis", () => {
  const sp = speicher();
  const jetzt = 1_000_000;
  const id = neueGruppe(sp, { runde: 2, ziele: ["deals", "angebote"], jetzt });
  ergebnis(sp, id, "deals", "fertig");
  assert.deepEqual(faellige(sp, jetzt + SAMMEL_MS - 1), []);
  const [g] = faellige(sp, jetzt + SAMMEL_MS + 1);
  assert.equal(g.runde, 2);
  assert.deepEqual(g.offen, ["angebote"]);
  assert.match(ruecklaufText(g), /angebote.*keine Antwort/s);
  assert.deepEqual(faellige(sp, jetzt + SAMMEL_MS * 2), [], "nur einmal");
});

test("ruecklaufText kürzt lange Ergebnisse und nennt die Runde", () => {
  const g = { runde: 1, offen: [], ergebnisse: [{ ziel: "deals", text: "x".repeat(5000) }] };
  const t = ruecklaufText(g);
  assert.ok(t.length < 4500);
  assert.match(t, /Runde 1\/3/);
  assert.match(t, /gekürzt/);
  assert.equal(MAX_RUNDEN, 3);
});

test("ruecklaufText in der letzten Runde verbietet weitere Weitergaben", () => {
  const t = ruecklaufText({ runde: 3, offen: [], ergebnisse: [{ ziel: "notizen", text: "ok" }] });
  assert.match(t, /keine weitere WEITERGABE/);
});

test("leseLage: fehlend oder leer → leer, lang → gekürzt", () => {
  const dir = mkdtempSync(join(tmpdir(), "lage-"));
  assert.equal(leseLage(join(dir, "fehlt.md")), "");
  writeFileSync(join(dir, "leer.md"), "  \n");
  assert.equal(leseLage(join(dir, "leer.md")), "");
  writeFileSync(join(dir, "lang.md"), "a".repeat(6000));
  assert.ok(leseLage(join(dir, "lang.md")).length <= 4100);
});

test("notiere schreibt Tagesdatei und löscht alte (> 14 Tage)", () => {
  const dir = mkdtempSync(join(tmpdir(), "tb-"));
  mkdirSync(join(dir, "tagebuch"));
  writeFileSync(join(dir, "tagebuch", "2026-11-01.jsonl"), "{}\n");
  const jetzt = new Date("2026-12-14T19:00:00Z");
  notiere(dir, { topic: "deals", frage: "f".repeat(1000), antwort: "a" }, jetzt, "UTC");
  const zeile = JSON.parse(readFileSync(join(dir, "tagebuch", "2026-12-14.jsonl"), "utf8").trim());
  assert.equal(zeile.topic, "deals");
  assert.ok(zeile.frage.length <= 400);
  assert.equal(existsSync(join(dir, "tagebuch", "2026-11-01.jsonl")), false);
});

test("stille Gruppe (Abendrunde): Rücklauf erlaubt STILL", () => {
  const sp = speicher();
  const id = neueGruppe(sp, { runde: 1, ziele: ["deals"], stumm: true });
  const g = ergebnis(sp, id, "deals", "Gedächtnis aktualisiert");
  assert.equal(g.stumm, true);
  assert.match(ruecklaufText(g), /nur mit dem Wort STILL/);
  const laut = ergebnis(sp, neueGruppe(sp, { runde: 1, ziele: ["deals"] }), "deals", "x");
  assert.doesNotMatch(ruecklaufText(laut), /STILL/);
});
