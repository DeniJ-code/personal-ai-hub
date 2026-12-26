#!/usr/bin/env node
// Prüfsumme eines freigegebenen Skripts nach einer GEPRÜFTEN Änderung erneuern (config/topics.json "skripte").
//   bin/skript-freigeben.mjs deals tools/check.py     danach: bin/auftrag neustart
// Neue Einträge (befehle, umgebung) von Hand in topics.json anlegen, damit die Unterbefehle bewusst gewählt sind.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { skriptPruefsumme } from "../src/auto-freigabe.mjs";

const datei = join(dirname(fileURLToPath(import.meta.url)), "../config/topics.json");
const topics = JSON.parse(readFileSync(datei, "utf8"));
const [topic, pfad] = process.argv.slice(2);
const eintrag = topics[topic]?.skripte?.find((s) => s.pfad === pfad);
if (!eintrag) { console.error("Aufruf: skript-freigeben <topic> <pfad>  (Eintrag muss in config/topics.json stehen)"); process.exit(1); }
eintrag.sha256 = skriptPruefsumme(join(topics[topic].ordner, pfad));
writeFileSync(datei, JSON.stringify(topics, null, 2) + "\n");
console.log(`Freigegeben: ${topic} ${pfad} ${eintrag.sha256.slice(0, 12)}…`);
