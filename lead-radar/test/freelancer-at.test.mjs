import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../src/quellen/freelancer-at.mjs";

const url = "https://freelancer.at/auftraege/design-en-multimedia/webdesign";
const html = readFileSync(new URL("./fixtures/freelancer_at-1.html", import.meta.url), "utf8");

test("Fixture: Einträge, IDs, Links, Status", () => {
  const liste = parse(html, url, new Date("2026-12-10"));
  assert.ok(liste.length >= 5);
  for (const a of liste) {
    assert.match(a.id, /^freelancer_at:\d+$/);
    assert.equal(a.quelle, "freelancer_at");
    assert.ok(a.titel.length > 0);
    assert.ok(a.link.startsWith("https://freelancer.at/j/"));
  }
  assert.ok(liste.some((a) => a.offen === false));
  assert.ok(liste.some((a) => a.offen === true));
  assert.equal(new Set(liste.map((a) => a.id)).size, liste.length);
  const erste = liste[0];
  assert.equal(erste.id, "freelancer_at:108406");
  assert.deepEqual(erste.budget, { min: 50, max: 350, art: "fest" });
  assert.equal(erste.ort, "Wien");
  assert.equal(erste.land, "AT");
  assert.equal(erste.datum, "2026-10-07");
  assert.deepEqual(liste[1].budget, { min: 1, max: 7000, art: "fest" });
  assert.equal(liste[1].land, "AT");
  assert.ok(erste.text.includes("Lifestyle-Website"));
  assert.ok(liste[2].text.includes("Unterstützung")); // Entities entschlüsselt
});

test("leere Seite → []", () => {
  assert.deepEqual(parse("<html></html>", url), []);
});

test("Datum: Monatskürzel deutsch/englisch, Jahr nicht in der Zukunft", () => {
  const heute = new Date("2026-12-10");
  const mk = (d) =>
    `<div class="projectResult"><h2><a href="https://freelancer.at/j/x/1">T</a></h2>` +
    `<span>Platziert:</span> ${d}</div>`;
  const datum = (d) => parse(mk(d), url, heute)[0].datum;
  assert.equal(datum("23 Jan"), "2026-01-23");
  assert.equal(datum("12 Dez"), "2025-12-12");
  assert.equal(datum("12 Dec"), "2025-12-12");
  assert.equal(datum("5 Mär"), "2026-03-05");
  assert.equal(datum("5 Mar"), "2026-03-05");
  assert.equal(datum("10 Dec"), "2026-12-10");
  assert.equal(datum("??"), null);
});

test("Fixture 2: Einträge mit 'p.St.' haben Budget-Art stunde", () => {
  const h2 = readFileSync(new URL("./fixtures/freelancer_at-2.html", import.meta.url), "utf8");
  const liste = parse(h2, url, new Date("2026-12-10"));
  const st = liste.filter((a) => a.budget?.art === "stunde");
  assert.ok(st.length >= 3);
});
