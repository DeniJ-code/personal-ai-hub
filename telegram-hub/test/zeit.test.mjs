// Tests: Ortszeit mit einstellbarer Zeitzone (src/zeit.mjs) und Tagebuch-Tag (src/dirigent.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ortszeit, ortszeitNachDate, pruefeZeitzone, STANDARD_ZEITZONE } from "../src/zeit.mjs";
import { notiere } from "../src/dirigent.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");

test("ortszeit: ohne Angabe UTC, sonst die angegebene Zeitzone", () => {
  const d = new Date("2026-11-20T23:33:05Z"); // Freitag in UTC
  assert.equal(STANDARD_ZEITZONE, "UTC");
  assert.deepEqual(ortszeit(d), { tag: "2026-11-20", zeit: "23:33:05", hhmm: "23:33", wochentag: "fr" });
  assert.deepEqual(ortszeit(d, "UTC"), ortszeit(d));
  assert.deepEqual(ortszeit(d, "Asia/Tokyo"), { tag: "2026-11-21", zeit: "08:33:05", hhmm: "08:33", wochentag: "sa" });
  assert.deepEqual(ortszeit(d, "America/New_York"), { tag: "2026-11-20", zeit: "18:33:05", hhmm: "18:33", wochentag: "fr" });
});

test("ortszeit: Sommer- und Winterzeit der Zone", () => {
  assert.equal(ortszeit(new Date("2026-01-15T12:00:00Z"), "America/New_York").hhmm, "07:00"); // UTC−5
  assert.equal(ortszeit(new Date("2026-07-15T12:00:00Z"), "America/New_York").hhmm, "08:00"); // UTC−4
  assert.equal(ortszeit(new Date("2026-01-15T12:00:00Z"), "CET").hhmm, "13:00"); // UTC+1
  assert.equal(ortszeit(new Date("2026-07-15T12:00:00Z"), "CET").hhmm, "14:00"); // UTC+2
});

test("ortszeitNachDate: Ortszeit → Zeitpunkt, hin und zurück in jeder Zone", () => {
  assert.equal(ortszeitNachDate("2026-11-27", "17:00").toISOString(), "2026-11-27T17:00:00.000Z");
  assert.equal(ortszeitNachDate("2026-11-27", "17:00", "CET").toISOString(), "2026-11-27T16:00:00.000Z");
  assert.equal(ortszeitNachDate("2026-07-27", "17:00", "CET").toISOString(), "2026-07-27T15:00:00.000Z");
  assert.equal(ortszeitNachDate("2026-07-27", "17:00", "Asia/Tokyo").toISOString(), "2026-07-27T08:00:00.000Z");
  for (const zone of ["UTC", "CET", "America/New_York", "Asia/Tokyo", "Pacific/Auckland"]) {
    for (const [tag, hhmm] of [["2026-01-10", "07:30"], ["2026-07-10", "23:00"], ["2026-12-31", "00:05"]]) {
      const o = ortszeit(ortszeitNachDate(tag, hhmm, zone), zone);
      assert.deepEqual([o.tag, o.hhmm], [tag, hhmm], zone);
    }
  }
});

test("pruefeZeitzone: leer → UTC, ungültig → klarer Fehler", () => {
  assert.equal(pruefeZeitzone(undefined), "UTC");
  assert.equal(pruefeZeitzone("  "), "UTC");
  assert.equal(pruefeZeitzone(" Asia/Tokyo "), "Asia/Tokyo");
  assert.throws(() => pruefeZeitzone("Mond/Krater"), /keine gültige IANA-Zeitzone/);
});

test("notiere: der Tag der Tagesdatei folgt der Zeitzone", () => {
  const jetzt = new Date("2026-12-14T23:30:00Z");
  const utc = mkdtempSync(join(tmpdir(), "tb-"));
  notiere(utc, { topic: "deals", frage: "f", antwort: "a" }, jetzt);
  assert.deepEqual(readdirSync(join(utc, "tagebuch")), ["2026-12-14.jsonl"]);
  const tokio = mkdtempSync(join(tmpdir(), "tb-"));
  notiere(tokio, { topic: "deals", frage: "f", antwort: "a" }, jetzt, "Asia/Tokyo");
  assert.deepEqual(readdirSync(join(tokio, "tagebuch")), ["2026-12-15.jsonl"]);
});

// Wächter: Im Code steht keine feste Zeitzone außer UTC. Die Zone kommt aus der Einstellung ZEITZONE.
test("Quelltext: keine fest eingetragene Zeitzone", () => {
  const dateien = ["src", "bin"].flatMap((o) => readdirSync(join(APP, o)).map((n) => join(APP, o, n)));
  assert.ok(dateien.length > 10);
  for (const d of dateien) {
    const fest = [...readFileSync(d, "utf8").matchAll(/\b(?:timeZone|TZ)\s*[:=]\s*["']([^"']+)["']/g)].map((m) => m[1]).filter((z) => z !== "UTC");
    assert.deepEqual(fest, [], d);
  }
  const dienst = readFileSync(join(APP, "deploy/telegram-zentrale.service"), "utf8");
  assert.match(dienst, /^Environment=TZ=UTC$/m);
  assert.match(readFileSync(join(APP, ".env.example"), "utf8"), /^ZEITZONE=UTC$/m);
});
