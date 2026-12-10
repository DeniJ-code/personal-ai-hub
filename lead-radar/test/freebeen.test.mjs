import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../src/quellen/freebeen.mjs";

const url = "https://freebeen.com/?title=webdesign";
const lies = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const html = lies("freebeen-1.html");

test("Fixture: Einträge, IDs, Links, Länder", () => {
  const liste = parse(html, url, new Date("2026-12-10"));
  assert.ok(liste.length >= 5);
  for (const a of liste) {
    assert.match(a.id, /^freebeen:\d+$/);
    assert.equal(a.quelle, "freebeen");
    assert.ok(a.titel.length > 0);
    assert.ok(a.link.startsWith("https://freebeen.com/?obj="));
    assert.equal(a.offen, true);
  }
  assert.ok(liste.some((a) => a.land === "DE"));
  assert.ok(liste.some((a) => a.land === "CH"));
  assert.equal(new Set(liste.map((a) => a.id)).size, liste.length);
  assert.equal(parse(lies("freebeen-2.html"), url).length > 0, true);
});

test("Datum, Ort, Budget", () => {
  const liste = parse(html, url, new Date("2026-12-10"));
  const bochum = liste.find((a) => a.id === "freebeen:248068");
  assert.equal(bochum.datum, "2026-12-10");
  assert.equal(bochum.plz, "44803");
  assert.equal(bochum.ort, "Bochum");
  assert.equal(bochum.budget, null);
  assert.ok(liste.some((a) => a.datum === "2026-12-09"));
  const mitBudget = liste.find((a) => a.budget);
  assert.ok(mitBudget.budget.min > 0);
});

test("Leere und kaputte Eingabe", () => {
  assert.deepEqual(parse("", url), []);
  assert.deepEqual(parse(null, url), []);
  assert.deepEqual(parse("<a href=?obj=1 class=card><h3>x", url), []);
});
