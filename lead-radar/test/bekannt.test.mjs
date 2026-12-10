import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ladeBekannt, nurNeue, merke } from "../src/bekannt.mjs";

const a = (id, extra = {}) => ({ id, quelle: "freebeen", titel: "T " + id, link: "http://x/" + id, offen: true, ...extra });

test("nurNeue: entfernt bekannte, geschlossene und doppelte", () => {
  const bekannt = { "q:1": { ergebnis: "gemeldet" } };
  const res = nurNeue([a("q:1"), a("q:2"), a("q:2"), a("q:3", { offen: false }), a("q:4")], bekannt);
  assert.deepEqual(res.map((x) => x.id), ["q:2", "q:4"]);
});

test("ladeBekannt: fehlende Datei → {}", () => {
  assert.deepEqual(ladeBekannt(join(tmpdir(), "gibt-es-nicht-" + Date.now() + ".json")), {});
});

test("merke + ladeBekannt: Rundreise", () => {
  const pfad = join(mkdtempSync(join(tmpdir(), "bekannt-")), "bekannt.json");
  const bekannt = ladeBekannt(pfad);
  merke(pfad, bekannt, a("q:9"), { ergebnis: "gemeldet", messageId: 42 });
  assert.equal(existsSync(pfad + ".tmp"), false);
  const neu = ladeBekannt(pfad);
  assert.equal(neu["q:9"].ergebnis, "gemeldet");
  assert.equal(neu["q:9"].messageId, 42);
  assert.equal(neu["q:9"].quelle, "freebeen");
  assert.equal(neu["q:9"].link, "http://x/q:9");
  assert.match(neu["q:9"].kurz, /^[0-9a-f]{10}$/);
  assert.ok(!Number.isNaN(Date.parse(neu["q:9"].gesehen)));
  assert.equal(bekannt["q:9"].ergebnis, "gemeldet"); // Objekt im Speicher auch aktualisiert
});
