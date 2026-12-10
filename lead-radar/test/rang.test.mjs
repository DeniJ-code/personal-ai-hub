import test from "node:test";
import assert from "node:assert/strict";
import { stufe, klein, sortiere, KERN, ERWEITERT } from "../src/rang.mjs";

const b = (extra) => ({ id: "x:1", quelle: "freebeen", titel: "Website", text: "", budget: null, ort: "", plz: null, land: null, datum: "2026-12-01", link: "", offen: true, ...extra });

test("Konstanten", () => {
  assert.deepEqual(KERN, [13, 12, 14, 15, 23]);
  assert.deepEqual(ERWEITERT, [5, 6, 7, 10, 16]);
});

test("stufe: PLZ-Bezirke", () => {
  assert.equal(stufe(b({ plz: "1130", land: "AT" })), 1);
  assert.equal(stufe(b({ plz: "1100", land: "AT" })), 2);
  assert.equal(stufe(b({ plz: "1020", land: "AT" })), 3);
});

test("stufe: Österreich, Remote, Ausland", () => {
  assert.equal(stufe(b({ plz: "4020", land: "AT" })), 4);
  assert.equal(stufe(b({ titel: "Remote Entwickler", plz: "80331", land: "DE" })), 4);
  assert.equal(stufe(b({ plz: "80331", land: "DE" })), 5);
});

test("stufe: freelancer.at ohne PLZ", () => {
  const f = (ort) => b({ quelle: "freelancer_at", ort, plz: null, land: null });
  assert.equal(stufe(f("Aus der Ferne")), 4);
  assert.equal(stufe(f("Linz")), 4);
  assert.equal(stufe(f("Wien")), 3);
  assert.equal(stufe(f("Vienna Wien, Austria")), 3);
});

test("stufe: freebeen mit Klartext-Land", () => {
  assert.equal(stufe(b({ plz: null, land: "Spanien", ort: "Madrid" })), 5);
});

test("klein", () => {
  assert.equal(klein(b({ budget: { min: 10, max: 50, art: "fest" } })), true);
  assert.equal(klein(b({ budget: { min: 10, max: 100, art: "fest" } })), false);
  assert.equal(klein(b({ budget: null })), false);
});

test("sortiere: kleine hinten, dann Stufe, dann neuer zuerst", () => {
  const kleinKern = b({ id: "a", plz: "1130", land: "AT", budget: { min: 10, max: 50, art: "fest" } });
  const grossRest = b({ id: "b", plz: "80331", land: "DE", budget: { min: 100, max: 800, art: "fest" } });
  const altKern = b({ id: "c", plz: "1130", land: "AT", datum: "2026-11-01" });
  const neuKern = b({ id: "d", plz: "1120", land: "AT", datum: "2026-12-05" });
  assert.deepEqual(sortiere([kleinKern, grossRest, altKern, neuKern]).map((x) => x.id), ["d", "c", "b", "a"]);
});

test("klein: Stundensatz ist nie klein", () => {
  assert.equal(klein(b({ budget: { min: 20, max: 80, art: "stunde" } })), false);
  assert.equal(klein(b({ budget: { min: 10, max: 50, art: "fest" } })), true);
});
