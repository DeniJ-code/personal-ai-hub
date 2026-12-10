import test from "node:test";
import assert from "node:assert/strict";
import { STATUS, knoepfe, text } from "../src/nachricht.mjs";

const a = (extra) => ({ id: "freebeen:1", quelle: "freebeen", titel: "Website für Praxis", text: "", budget: null, ort: "Wien", plz: "1130", land: "AT", datum: "2026-12-09", link: "https://freebeen.com/x", offen: true, ...extra });
const b = (extra) => ({ id: "freebeen:1", passt: true, grund: "", zusammenfassung: "Kleine Praxis braucht eine Seite.", warum: "Passt zu Visitenkarte", preis: "300–600 €", entwurf: "Guten Tag,\nich helfe gern.", ...extra });

test("knoepfe: 4 Knöpfe, aktueller Status markiert, callback ≤ 64 Bytes", () => {
  const k = knoepfe("abc1234567", "antwort");
  const alle = k.inline_keyboard.flat();
  assert.equal(k.inline_keyboard.length, 2);
  assert.equal(alle.length, 4);
  const antwort = alle.find((x) => x.callback_data === "ld:antwort:abc1234567");
  assert.ok(antwort.text.startsWith("• "));
  assert.equal(alle.filter((x) => x.text.startsWith("• ")).length, 1);
  for (const x of alle) assert.ok(Buffer.byteLength(x.callback_data) <= 64);
  assert.equal(alle[0].text, STATUS.gesendet);
  assert.equal(knoepfe("abc1234567", null).inline_keyboard.flat().some((x) => x.text.startsWith("• ")), false);
});

test("text: langer Entwurf wird gekürzt", () => {
  const t = text(a(), b({ entwurf: "x".repeat(6000) }), { klein: false });
  assert.ok(t.length <= 3500);
  assert.ok(t.includes("…"));
  assert.ok(t.includes("```"));
});

test("text: Budget, Klein-Vermerk, Link", () => {
  const t1 = text(a(), b(), { klein: false });
  assert.ok(t1.includes("Budget nicht angegeben"));
  assert.ok(!t1.includes("klein, aber gut"));
  assert.ok(t1.includes("https://freebeen.com/x"));
  assert.ok(t1.includes("Цена: 300–600 €"));
  const t2 = text(a({ budget: { min: 50, max: 80, art: "fest" } }), b(), { klein: true });
  assert.ok(t2.includes("klein, aber gut für erste Bewertungen"));
  assert.ok(!t2.includes("Budget nicht angegeben"));
});

test("text: Stundensatz mit €/ч", () => {
  const a = { titel: "T", plz: "1130", link: "https://x", quelle: "freelancer_at", budget: { min: 20, max: 80, art: "stunde" } };
  const b = { zusammenfassung: "z", warum: "w", preis: "p", entwurf: "e" };
  assert.match(text(a, b), /Бюджет: 20–80 €\/ч/);
});
