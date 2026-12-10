import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setzeStatus } from "../../telegram-hub/src/lead-knopf.mjs";

const tmp = () => join(mkdtempSync(join(tmpdir(), "lk-")), "daten", "status.json");
const lies = (p) => JSON.parse(readFileSync(p, "utf8"));

test("gültiger Status wird mit Zeit gespeichert, fehlender Ordner angelegt", () => {
  const p = tmp();
  const r = setzeStatus(p, "abc123", "antwort", new Date("2026-12-10T10:00:00Z"));
  assert.equal(r.ok, true);
  assert.equal(r.text, "💬 Ответили");
  assert.deepEqual(lies(p), { abc123: { status: "antwort", zeit: "2026-12-10T10:00:00.000Z" } });
});

test("zweimal drücken überschreibt, andere Leads bleiben", () => {
  const p = tmp();
  setzeStatus(p, "a", "gesendet", new Date("2026-12-10T10:00:00Z"));
  setzeStatus(p, "b", "nein", new Date("2026-12-10T10:01:00Z"));
  setzeStatus(p, "a", "auftrag", new Date("2026-12-10T11:00:00Z"));
  const d = lies(p);
  assert.equal(d.a.status, "auftrag");
  assert.equal(d.b.status, "nein");
});

test("unbekannter Status: ok false, Datei unverändert", () => {
  const p = tmp();
  setzeStatus(p, "a", "gesendet");
  const vorher = readFileSync(p, "utf8");
  const r = setzeStatus(p, "a", "quatsch");
  assert.deepEqual(r, { ok: false, text: "Unbekannter Knopf" });
  assert.equal(readFileSync(p, "utf8"), vorher);
});

test("unbekannter Status ohne Datei legt keine an", () => {
  const p = tmp();
  setzeStatus(p, "a", "quatsch");
  assert.equal(existsSync(p), false);
});

test("parseKnopf: kaputte data → null, gültig → Status und kurz", async () => {
  const { parseKnopf } = await import("../../telegram-hub/src/lead-knopf.mjs");
  assert.equal(parseKnopf("kaputt"), null);
  assert.equal(parseKnopf("ld:gesendet"), null);
  assert.equal(parseKnopf(undefined), null);
  assert.deepEqual(parseKnopf("ld:antwort:abc"), { status: "antwort", kurz: "abc" });
});

test("lead-knopf.mjs importiert nichts aus lead-radar (nur Pfad-String)", () => {
  const src = readFileSync(new URL("../../telegram-hub/src/lead-knopf.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /import[^\n]*lead-radar/);
});
