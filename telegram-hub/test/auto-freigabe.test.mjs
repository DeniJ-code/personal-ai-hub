// Tests für die automatische Freigabe (Gedächtnis-Pflege, Lesen im Bot-Ordner). Start: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HOME = realpathSync(mkdtempSync(join(tmpdir(), "home-")));
process.env.HOME_FUER_TEST = HOME;
const { automatischErlaubt } = await import("../src/auto-freigabe.mjs");
const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Topic-Ordner mit erzwungener Sandbox (wie Jobs)
const ORDNER = realpathSync(mkdtempSync(join(tmpdir(), "topic-")));
mkdirSync(join(ORDNER, ".claude"));
writeFileSync(join(ORDNER, ".claude/settings.json"), JSON.stringify({ sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false } }));
writeFileSync(join(ORDNER, "CLAUDE.md"), "# x");
const t = { schluessel: "jobs", freigabe: "ordner", ordner: ORDNER };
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
  ok("Bash", { command: `grep -n "vorschau" ${APP}/src/instagram-post.mjs | head` });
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
