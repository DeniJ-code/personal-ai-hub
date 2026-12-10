import test from "node:test";
import assert from "node:assert/strict";
import { kurzId, bezirkAusPlz, leseBudget } from "../src/anfrage.mjs";

test("kurzId: Länge 10 und stabil", () => {
  const a = kurzId("freebeen:123");
  assert.equal(a.length, 10);
  assert.match(a, /^[0-9a-f]{10}$/);
  assert.equal(a, kurzId("freebeen:123"));
  assert.notEqual(a, kurzId("freebeen:124"));
});

test("bezirkAusPlz", () => {
  assert.equal(bezirkAusPlz("1130"), 13);
  assert.equal(bezirkAusPlz("1010"), 1);
  assert.equal(bezirkAusPlz("1230"), 23);
  assert.equal(bezirkAusPlz("1240"), null);
  assert.equal(bezirkAusPlz("4020"), null);
  assert.equal(bezirkAusPlz(null), null);
});

test("leseBudget", () => {
  assert.deepEqual(leseBudget("€ 350 bis 1000"), { min: 350, max: 1000, art: "fest" });
  assert.deepEqual(leseBudget("€ 1 bis € 7000"), { min: 1, max: 7000, art: "fest" });
  assert.deepEqual(leseBudget("1.200 €"), { min: 1200, max: 1200, art: "fest" });
  assert.deepEqual(leseBudget("Stundensatz 50 €"), { min: 50, max: 50, art: "stunde" });
  assert.deepEqual(leseBudget("12,50 €"), { min: 12, max: 12, art: "fest" });
  assert.deepEqual(leseBudget("1.200,50 €"), { min: 1200, max: 1200, art: "fest" });
  assert.equal(leseBudget("Festpreis"), null);
  assert.equal(leseBudget(""), null);
});

test("leseBudget: freelancer.at 'p.St.' und Varianten sind Stundensätze", () => {
  assert.deepEqual(leseBudget("€ 20 bis € 80 p.St."), { min: 20, max: 80, art: "stunde" });
  assert.equal(leseBudget("€ 40 bis 60 p. St.").art, "stunde");
  assert.equal(leseBudget("50 €/Std").art, "stunde");
  assert.equal(leseBudget("50 € pro Stunde").art, "stunde");
  assert.equal(leseBudget("Stundensatz 50 €").art, "stunde");
  assert.equal(leseBudget("€ 300 bis 500").art, "fest");
  assert.equal(leseBudget("Stadt 500 €").art, "fest");
});
