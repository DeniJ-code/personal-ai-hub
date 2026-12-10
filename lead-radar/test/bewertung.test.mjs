import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { baueAuftrag, leseBewertung, bewerte } from "../src/bewertung.mjs";

const hier = dirname(fileURLToPath(import.meta.url));
const FAKE = join(hier, "fake-claude.sh");
const k = (id) => ({ id, quelle: "freebeen", titel: "T " + id, text: "Text", budget: null, ort: "Wien", land: "AT", datum: "2026-12-01", link: "http://x/" + id, offen: true });
const kand = [k("q:1"), k("q:2")];
const block = (o) => "Hier:\n```json\n" + JSON.stringify(o) + "\n```\n";
const gut = [
  { id: "q:1", passt: true, grund: "ок", zusammenfassung: "Сайт", warum: "Подходит", preis: "350–500 €", entwurf: "Hallo, ..." },
  { id: "q:2", passt: false, grund: "банк", zusammenfassung: "", warum: "", preis: "", entwurf: "" },
];

test("baueAuftrag: Regeln und ids enthalten", () => {
  const p = baueAuftrag(kand);
  for (const s of ["Versicherungen", "Glücksspiel", "300–600 €", "400–900 €", "q:1", "q:2"]) assert.ok(p.includes(s), s);
});

test("leseBewertung: gültiger Block", () => {
  const r = leseBewertung(block(gut), kand);
  assert.equal(r.length, 2);
  assert.equal(r[0].passt, true);
});

test("leseBewertung: nimmt den letzten Block", () => {
  const r = leseBewertung(block([]) + block(gut), kand);
  assert.equal(r.length, 2);
});

test("leseBewertung: wirft ohne Block, bei kaputtem JSON, unbekannter id, fehlenden Feldern", () => {
  assert.throws(() => leseBewertung("nichts", kand));
  assert.throws(() => leseBewertung("```json\n{kaputt\n```", kand));
  assert.throws(() => leseBewertung(block([{ ...gut[0], id: "x:9" }]), kand));
  assert.throws(() => leseBewertung(block([{ ...gut[0], entwurf: "" }]), kand));
});

test("leseBewertung: fehlende Kandidaten sind erlaubt", () => {
  assert.equal(leseBewertung(block([gut[1]]), kand).length, 1);
});

test("bewerte: Fake-Claude liefert Bewertungen", async () => {
  const datei = join(mkdtempSync(join(tmpdir(), "bw-")), "antwort.txt");
  writeFileSync(datei, block(gut));
  process.env.FAKE_CLAUDE_ANTWORT = datei;
  delete process.env.FAKE_CLAUDE_EXIT;
  const r = await bewerte(kand, { claudeBin: FAKE });
  assert.equal(r.length, 2);
});

test("bewerte: Exit 1 → Fehler mit stderr", async () => {
  process.env.FAKE_CLAUDE_EXIT = "1";
  await assert.rejects(bewerte(kand, { claudeBin: FAKE }), /fake-fehler/);
  delete process.env.FAKE_CLAUDE_EXIT;
});

test("bewerte: Zeitüberschreitung → Fehler", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bw-"));
  const slow = join(dir, "slow.sh");
  writeFileSync(slow, "#!/bin/sh\nexec sleep 5\n", { mode: 0o755 });
  await assert.rejects(bewerte(kand, { claudeBin: slow, zeitMs: 200 }), /Zeit/i);
});

test("bewerte: leere Liste ruft nichts auf", async () => {
  assert.deepEqual(await bewerte([], { claudeBin: "/bin/false" }), []);
});

test("leseBewertung: doppelte ids -> nur der erste Eintrag", () => {
  const r = leseBewertung(block([gut[0], { ...gut[0], passt: false, grund: "zweiter" }]), kand);
  assert.equal(r.length, 1);
  assert.equal(r[0].passt, true);
});

test("leseBewertung: passt:false ohne grund wirft", () => {
  assert.throws(() => leseBewertung(block([{ ...gut[1], grund: " " }]), kand), /grund/);
});

test("baueAuftrag: Backticks im Fremdtext werden entschärft", () => {
  const p = baueAuftrag([{ ...k("q:7"), titel: "a ```b", text: "```json x" }]);
  assert.ok(!p.includes("a ```b"));
  assert.ok(p.includes("a '''b"));
  assert.ok(!p.includes("```json x") && p.includes("'''json x"));
});

test("bewerte: Aufruf mit --safe-mode, --tools '' und Auftrag über stdin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bw-"));
  const antwort = join(dir, "a.txt"); writeFileSync(antwort, block(gut));
  Object.assign(process.env, { FAKE_CLAUDE_ANTWORT: antwort, FAKE_CLAUDE_ARGS: join(dir, "args"), FAKE_CLAUDE_STDIN: join(dir, "stdin") });
  await bewerte(kand, { claudeBin: FAKE });
  const args = readFileSync(join(dir, "args"), "utf8").split("\n");
  delete process.env.FAKE_CLAUDE_ARGS; delete process.env.FAKE_CLAUDE_STDIN;
  assert.ok(args.includes("--safe-mode"));
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.ok(readFileSync(join(dir, "stdin"), "utf8").includes("q:2"));
});

test("leseBewertung: passt:true ohne grund wird akzeptiert", () => {
  const { grund, ...ohne } = gut[0];
  const r = leseBewertung(block([ohne]), kand);
  assert.equal(r[0].grund, "");
});
