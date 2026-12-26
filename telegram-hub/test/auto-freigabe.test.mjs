// Tests für die automatische Freigabe (Gedächtnis-Pflege, Lesen im Bot-Ordner). Start: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = realpathSync(mkdtempSync(join(tmpdir(), "home-")));
process.env.HOME_FUER_TEST = HOME;
const { automatischErlaubt } = await import("../src/auto-freigabe.mjs");
const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Topic-Ordner mit erzwungener Sandbox (wie Deals)
const ORDNER = realpathSync(mkdtempSync(join(tmpdir(), "topic-")));
mkdirSync(join(ORDNER, ".claude"));
writeFileSync(join(ORDNER, ".claude/settings.json"), JSON.stringify({ sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false } }));
writeFileSync(join(ORDNER, "CLAUDE.md"), "# x");
const t = { schluessel: "deals", freigabe: "ordner", ordner: ORDNER };
const slug = ORDNER.replace(/[^A-Za-z0-9]/g, "-");

const ok = (tool, input) => assert.ok(automatischErlaubt(t, tool, input), `${tool} ${JSON.stringify(input)} sollte erlaubt sein`);
const knopf = (tool, input) => assert.equal(automatischErlaubt(t, tool, input), null, `${tool} ${JSON.stringify(input)} sollte Knopf brauchen`);

test("Gedächtnis im eigenen Ordner ohne Knopf", () => {
  ok("Edit", { file_path: join(ORDNER, "CLAUDE.md") });
  ok("Write", { file_path: join(ORDNER, "AGENTS.md") });
  ok("Edit", { file_path: join(HOME, ".claude/projects", slug, "memory/stand.md") });
});

test("Regeln, Geheimnisse und fremdes Gedächtnis bleiben beim Knopf", () => {
  knopf("Edit", { file_path: join(ORDNER, ".claude/settings.json") });
  knopf("Edit", { file_path: join(ORDNER, ".env") });
  knopf("Edit", { file_path: join(ORDNER, ".git/config") });
  knopf("Edit", { file_path: join(HOME, ".claude/projects/-srv-andere/memory/x.md") });
  knopf("Edit", { file_path: "/srv/andere/CLAUDE.md" });
  knopf("Edit", { file_path: join(APP, "src/bot.mjs") });
});

test("Lese-Befehle im Bot-Ordner ohne Knopf", () => {
  ok("Bash", { command: `grep -n "freigabe" ${APP}/src/auto-freigabe.mjs | head` });
  ok("Bash", { command: `sed -n 40,64p ${APP}/src/claude-lauf.mjs` });
  ok("Bash", { command: `ls -la ${APP}/src` });
});

test("Geheimnisse im Bot-Ordner und Schreiben bleiben beim Knopf", () => {
  knopf("Bash", { command: `cat ${APP}/.env` });
  knopf("Bash", { command: `ls ${APP}/auftraege` });
  knopf("Bash", { command: `cat ${APP}/konto/x.session` });
  knopf("Bash", { command: `rm ${APP}/src/bot.mjs` });
  knopf("Bash", { command: `cp ${APP}/src/bot.mjs /tmp/x` });
  knopf("Bash", { command: "cat .env" });
  knopf("Bash", { command: `curl https://example.com` });
});

test("normale Arbeit im Sandbox-Ordner bleibt ohne Knopf", () => {
  ok("Bash", { command: "mkdir -p neu && git add neu && git commit -m test" });
});

// Freigegebenes Skript (config/topics.json "skripte"): nur mit unverändertem Inhalt ohne Knopf
const W = join(ORDNER, "tools");
const SKRIPT = "import json\nprint(1)\n";
mkdirSync(W);
writeFileSync(join(W, "check.py"), SKRIPT);
const ts = { ...t, skripte: [{ pfad: "tools/check.py", sha256: createHash("sha256").update(SKRIPT).digest("hex"),
  befehle: ["liste", "entfernen", "vergessen", "--help"], umgebung: ["DEALS_DATE"] }] };
const okS = (command) => assert.ok(automatischErlaubt(ts, "Bash", { command }), `${command} sollte erlaubt sein`);
const knopfS = (command, topic = ts) => assert.equal(automatischErlaubt(topic, "Bash", { command }), null, `${command} sollte Knopf brauchen`);

test("freigegebenes Skript läuft ohne Knopf", () => {
  okS("python3 tools/check.py liste");
  okS(`python3 ${ORDNER}/tools/check.py liste`);
  okS("ls && python3 tools/check.py --help && grep -n -i 'mini' CLAUDE.md && git status --short");
  okS('python3 tools/check.py vergessen "a|ohne|229.00"; echo ---; git diff');
  okS("DEALS_DATE=2026-12-25 python3 tools/check.py liste");
  okS(`cd ${ORDNER} && python3 tools/check.py liste`);
  okS("python3 tools/check.py entfernen x && git add -A && git commit -m weg");
});

test("alles andere mit Python bleibt beim Knopf", () => {
  knopfS("python3 tools/check.py liste", t); // Topic ohne Freigabe
  knopfS("python3 tools/anderes.py liste");
  knopfS("python3 -c 'print(1)'");
  knopfS("python3 -i tools/check.py liste");
  knopfS("python3 tools/check.py import /etc/hostname"); // Befehl nicht freigegeben
  knopfS("python3 tools/check.py");
  knopfS("PYTHONPATH=x python3 tools/check.py liste");
  knopfS("DEALS_DATE=../x python3 tools/check.py liste");
  knopfS("python3 tools/check.py liste && rm stand.json");
  knopfS("python3 tools/check.py liste && git push");
  knopfS("python3 tools/check.py liste > CLAUDE.md");
  knopfS("python3 tools/check.py entfernen $(cat .env)");
  knopfS("cat .env; python3 tools/check.py liste");
  knopfS("cp a.py tools/json.py && python3 tools/check.py liste"); // Import unterschieben
  knopfS("cd tools && python3 check.py liste && mv x json.py");
});

test("verändertes Skript oder untergeschobenes Modul: Knopf", () => {
  for (const name of ["json.py", "json.so", "os.pyc"]) {
    writeFileSync(join(W, name), "x"); knopfS("python3 tools/check.py liste"); rmSync(join(W, name));
  }
  mkdirSync(join(W, "json")); knopfS("python3 tools/check.py liste"); rmSync(join(W, "json"), { recursive: true });
  okS("python3 tools/check.py liste");
  writeFileSync(join(W, "check.py"), SKRIPT + "#"); knopfS("python3 tools/check.py liste");
  writeFileSync(join(W, "check.py"), SKRIPT); okS("python3 tools/check.py liste");
});
