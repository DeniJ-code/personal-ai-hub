import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { laufe } from "../bin/radar.mjs";
import { ladeBekannt } from "../src/bekannt.mjs";

const fix = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");
const quellen = {
  freelancer_at: { aktiv: true, urls: ["https://f.at/1", "https://f.at/2"] },
  freebeen: { aktiv: true, urls: ["https://fb.com/1", "https://fb.com/2"] },
  willhaben: { aktiv: false, urls: ["https://w.at/1"] },
};
const seiten = {
  "https://f.at/1": fix("freelancer_at-1.html"), "https://f.at/2": fix("freelancer_at-2.html"),
  "https://fb.com/1": fix("freebeen-1.html"), "https://fb.com/2": fix("freebeen-2.html"),
};
const bauen = (extra = {}) => {
  const pfad = join(mkdtempSync(join(tmpdir(), "radar-")), "bekannt.json");
  const gesendet = [], ereignisse = [];
  let n = 0;
  const o = {
    quellen, heute: new Date("2026-12-10T10:00:00Z"), pauseMs: 0, maxKandidaten: 1000, bekanntPfad: pfad,
    holeSeite: async (u) => seiten[u],
    bewerte: async (ks) => ks.map((k) => ({ id: k.id, passt: ks.indexOf(k) % 2 === 0, grund: "nein", zusammenfassung: "z", warum: "w", preis: "p", entwurf: "e" })),
    sende: async (t, extra) => { gesendet.push({ t, extra }); return 100 + ++n; },
    melde: async (t, opt) => { ereignisse.push({ t, ...opt }); },
    ...extra,
  };
  return { o, pfad, gesendet, ereignisse };
};

test("erster Lauf meldet Treffer, merkt alle bewerteten; zweiter Lauf nichts", async () => {
  const { o, pfad, gesendet } = bauen();
  const r1 = await laufe(o);
  assert.ok(r1.gemeldet > 0);
  assert.equal(gesendet.length, r1.gemeldet);
  const bek = ladeBekannt(pfad);
  assert.equal(Object.keys(bek).length, r1.gemeldet + r1.verworfen);
  assert.equal(Object.values(bek).filter((x) => x.ergebnis === "gemeldet").every((x) => x.messageId > 100), true);
  const vorher = gesendet.length;
  const r2 = await laufe(o);
  assert.equal(gesendet.length, vorher);
  assert.equal(r2.gemeldet, 0);
});

test("Quelle mit leerem HTML: Fehler, andere Quelle läuft", async () => {
  const { o, gesendet, ereignisse } = bauen({ holeSeite: async (u) => (u.includes("fb.com") ? "" : seiten[u]) });
  const r = await laufe(o);
  assert.equal(r.fehler.length, 1);
  assert.ok(r.fehler[0].includes("freebeen"));
  assert.ok(ereignisse.some((e) => e.fehler === true));
  assert.ok(gesendet.length > 0);
});

test("bewerte wirft: nichts gesendet, bekannt.json unverändert", async () => {
  const { o, pfad, gesendet, ereignisse } = bauen({ bewerte: async () => { throw new Error("kaputt"); } });
  await laufe(o);
  assert.equal(gesendet.length, 0);
  assert.equal(existsSync(pfad), false);
  assert.ok(ereignisse.some((e) => e.fehler === true));
});

test("sende wirft beim zweiten Treffer: nur der erste gemerkt", async () => {
  let n = 0;
  const { o, pfad } = bauen({
    bewerte: async (ks) => ks.map((k) => ({ id: k.id, passt: true, grund: "", zusammenfassung: "z", warum: "w", preis: "p", entwurf: "e" })),
    sende: async () => { if (++n === 2) throw new Error("tg"); return 500 + n; },
  });
  const r = await laufe(o);
  const bek = ladeBekannt(pfad);
  assert.equal(Object.values(bek).filter((x) => x.ergebnis === "gemeldet").length, r.gemeldet);
  assert.ok(n >= 2);
  assert.equal(r.gemeldet, n - 1);
  assert.ok(r.fehler.length >= 1);
});

test("0 Treffer: keine Nachricht, nur Ereignis", async () => {
  const { o, gesendet, ereignisse } = bauen({ bewerte: async (ks) => ks.map((k) => ({ id: k.id, passt: false, grund: "x", zusammenfassung: "", warum: "", preis: "", entwurf: "" })) });
  await laufe(o);
  assert.equal(gesendet.length, 0);
  assert.ok(ereignisse.some((e) => e.t === "keine neuen Leads" && e.fehler === false));
});

test("höchstens 15 Kandidaten je Lauf an bewerte", async () => {
  let n = 0;
  const { o } = bauen({ maxKandidaten: undefined, bewerte: async (ks) => { n = ks.length; return []; } });
  await laufe(o);
  assert.equal(n, 15);
});

test("sendeOptionen: Knöpfe in extra.reply_markup", async () => {
  const { sendeOptionen } = await import("../bin/radar.mjs");
  const k = { inline_keyboard: [[{ text: "x", callback_data: "ld:nein:abc" }]] };
  assert.deepEqual(sendeOptionen(k), { laut: true, extra: { reply_markup: k } });
});

test("Alters-Filter: alte Einträge nie an bewerte, als verworfen gemerkt", async () => {
  const { parse } = await import("../src/quellen/freelancer-at.mjs");
  const alle = [...parse(seiten["https://f.at/1"], "https://freelancer.at/x", new Date("2026-12-10")), ...parse(seiten["https://f.at/2"], "https://freelancer.at/x", new Date("2026-12-10"))];
  const alte = alle.filter((a) => a.offen && a.datum && a.datum < "2026-11-19");
  assert.ok(alte.length > 0);
  let gesehen = [];
  const { o, pfad } = bauen({
    quellen: { freelancer_at: quellen.freelancer_at },
    bewerte: async (ks) => { gesehen = ks; return []; },
  });
  await laufe(o);
  assert.ok(gesehen.every((k) => !k.datum || k.datum >= "2026-11-19"));
  const bek = ladeBekannt(pfad);
  assert.ok(alte.every((a) => bek[a.id]?.ergebnis === "verworfen"));
});

test("Alters-Filter: Grenze 21 Tage, ohne Datum bleibt", async () => {
  const { o, pfad } = bauen({ maxAlterTage: 3650, bewerte: async (ks) => { assert.ok(ks.length > 0); return []; } });
  await laufe(o);
  assert.equal(Object.keys(ladeBekannt(pfad)).length, 0);
});

test("alle Quellen kaputt: kein Ereignis keine neuen Leads", async () => {
  const { o, ereignisse } = bauen({ holeSeite: async () => "" });
  await laufe(o);
  assert.ok(!ereignisse.some((e) => e.t === "keine neuen Leads"));
  assert.ok(ereignisse.some((e) => e.fehler === true));
});

test("pruefeLeadsTopic: ohne thread_id Fehler", async () => {
  const { pruefeLeadsTopic } = await import("../bin/radar.mjs");
  assert.throws(() => pruefeLeadsTopic({}), /noch nicht angelegt/);
  assert.throws(() => pruefeLeadsTopic(undefined), /noch nicht angelegt/);
  assert.deepEqual(pruefeLeadsTopic({ thread_id: 5 }), { thread_id: 5 });
});
