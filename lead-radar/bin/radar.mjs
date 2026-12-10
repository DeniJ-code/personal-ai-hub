#!/usr/bin/env node
// Lead-Radar: täglicher Hauptablauf. Liest öffentliche Listen, bewertet mit Claude,
// meldet Treffer im Telegram-Topic „🎯 Leads“. Sendet nie etwas an Kunden oder Plattformen.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as warte } from "node:timers/promises";
import { ladeBekannt, nurNeue, merke } from "../src/bekannt.mjs";
import { sortiere, klein } from "../src/rang.mjs";
import { bewerte as bewerteEcht } from "../src/bewertung.mjs";
import { kurzId } from "../src/anfrage.mjs";
import { knoepfe, text } from "../src/nachricht.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (compatible; lead-radar/1.0; private Nutzung)";
const MAX_KANDIDATEN = 15;

const PARSER = {
  freelancer_at: () => import("../src/quellen/freelancer-at.mjs"),
  freebeen: () => import("../src/quellen/freebeen.mjs"),
};

// Standard-Implementierungen (zentrale.mjs nur bei Bedarf laden, damit Tests ohne Telegram laufen)
async function holeSeiteEcht(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
async function melde(t, { fehler = false } = {}) {
  const z = await import("../../telegram-hub/src/zentrale.mjs");
  await z.ueberblick("leads", t, { fehler });
}
/** Optionen für zentrale.sende: Knöpfe gehören in extra.reply_markup. */
export function sendeOptionen(tastatur) {
  return { laut: true, extra: { reply_markup: tastatur } };
}
/** Ohne thread_id würde die Nachricht im General landen → Fehler. */
export function pruefeLeadsTopic(t) {
  if (!t?.thread_id) throw new Error("Topic leads noch nicht angelegt – Bot neu starten");
  return t;
}
async function sendeEcht(t, tastatur) {
  const z = await import("../../telegram-hub/src/zentrale.mjs");
  return z.sende(pruefeLeadsTopic(z.topic("leads")), t, sendeOptionen(tastatur));
}

const TAG = 86400000;
/** Älter als maxAlterTage (Datum JJJJ-MM-TT, relativ zu heute)? Ohne Datum: nein. */
function zuAlt(a, heute, maxAlterTage) {
  if (!a.datum) return false;
  const grenze = new Date(heute.getTime() - maxAlterTage * TAG).toISOString().slice(0, 10);
  return a.datum < grenze;
}

const meldeSicher = async (f, t, opt) => {
  try { await f(t, opt); } catch (e) { console.error("Melden fehlgeschlagen:", e.message); }
};

export async function laufe({
  quellen = JSON.parse(readFileSync(join(app, "config/quellen.json"), "utf8")),
  heute = new Date(),
  holeSeite = holeSeiteEcht,
  bewerte = (ks) => bewerteEcht(ks, { claudeBin: process.env.CLAUDE_BIN || "claude" }),
  sende = sendeEcht,
  melde: meldeFn = melde,
  bekanntPfad = join(app, "daten/bekannt.json"),
  pauseMs = 2000,
  maxKandidaten = MAX_KANDIDATEN,
  maxAlterTage = 21,
} = {}) {
  const fehler = [];
  const alle = [];
  let erster = true;

  for (const [name, q] of Object.entries(quellen)) {
    if (!q.aktiv) continue;
    try {
      const { parse } = await (PARSER[name] ?? (() => { throw new Error("kein Parser für " + name); }))();
      let anzahl = 0;
      for (const url of q.urls) {
        if (!erster && pauseMs) await warte(pauseMs);
        erster = false;
        const html = await holeSeite(url);
        const liste = parse(html, url, heute);
        anzahl += liste.length;
        alle.push(...liste);
      }
      if (anzahl === 0) throw new Error("0 Einträge – Seitenaufbau geändert?");
    } catch (e) {
      const msg = `Quelle ${name}: ${e.message}`;
      fehler.push(msg);
      await meldeSicher(meldeFn, msg, { fehler: true });
    }
  }

  const bekannt = ladeBekannt(bekanntPfad);
  const neue = nurNeue(alle, bekannt);
  const res = { neu: neue.length, gemeldet: 0, verworfen: 0, fehler };
  // Alte Anfragen nicht bewerten, aber merken, damit sie nicht täglich neu geprüft werden
  const alte = neue.filter((a) => zuAlt(a, heute, maxAlterTage));
  const frisch = neue.filter((a) => !alte.includes(a));
  const kandidaten = sortiere(frisch).slice(0, maxKandidaten);

  let bewertungen = [];
  if (kandidaten.length > 0) {
    try {
      bewertungen = await bewerte(kandidaten);
    } catch (e) {
      const msg = `Bewertung fehlgeschlagen: ${e.message}`;
      fehler.push(msg);
      await meldeSicher(meldeFn, msg, { fehler: true });
      return res;
    }
  }
  // Erst nach erfolgreicher Bewertung merken (bei Fehler bleibt bekannt.json unverändert)
  for (const a of alte) {
    merke(bekanntPfad, bekannt, a, { ergebnis: "verworfen" });
    res.verworfen++;
  }
  const nachId = new Map(bewertungen.map((b) => [b.id, b]));

  for (const a of kandidaten) {
    const b = nachId.get(a.id);
    if (b && b.passt === false) {
      merke(bekanntPfad, bekannt, a, { ergebnis: "verworfen" });
      res.verworfen++;
    }
  }
  for (const a of kandidaten) {
    const b = nachId.get(a.id);
    if (!b || b.passt !== true) continue;
    try {
      const messageId = await sende(text(a, b, { klein: klein(a) }), knoepfe(kurzId(a.id), null));
      merke(bekanntPfad, bekannt, a, { ergebnis: "gemeldet", messageId });
      res.gemeldet++;
    } catch (e) {
      const msg = `Senden fehlgeschlagen (${a.id}): ${e.message}`;
      fehler.push(msg);
      await meldeSicher(meldeFn, msg, { fehler: true });
    }
  }

  const aktiv = Object.values(quellen).filter((q) => q.aktiv).length;
  const alleKaputt = aktiv > 0 && fehler.length >= aktiv;
  if (res.gemeldet === 0) {
    if (!alleKaputt) await meldeSicher(meldeFn, "keine neuen Leads", { fehler: false });
  } else await meldeSicher(meldeFn, `${res.gemeldet} neue Leads gemeldet`, { fehler: false });
  return res;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  laufe().then(
    (r) => console.log(new Date().toISOString(), JSON.stringify(r)),
    async (e) => {
      console.error(e);
      await meldeSicher(melde, `Lead-Radar abgestürzt: ${e.message}`, { fehler: true });
      process.exit(1);
    },
  );
}
