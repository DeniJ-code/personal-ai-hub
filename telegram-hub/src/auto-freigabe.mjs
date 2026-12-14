// Automatische Freigabe: harmlose Schritte laufen ohne ✅-Knopf durch (seit 23.11.2026).
// In config/topics.json pro Topic:  "freigabe": "ordner"  → Lesen + Dateien im eigenen Ordner ändern + git add/commit
//                                   "freigabe": "lesen"   → nur lesende Befehle
//                                   (fehlt)               → wie früher: alles per Knopf
// Alles andere (rm, mv, curl, npm, Skripte, git push/reset, Schreiben in Fremddienste, Pipes in Programme,
// Dateien außerhalb des Ordners, Regeln/Einstellungen) fragt weiterhin per Knopf.
// Seit 03.12.2026 (Wunsch: „nicht 15-mal Freigabe drücken“):
//   • Topics mit "ordner" UND erzwungener Sandbox im Ordner (.claude/settings.json: sandbox an, failIfUnavailable,
//     allowUnsandboxedCommands=false) → Bash läuft ohne Knopf. Die Sandbox hält Schreiben im Ordner und
//     Netz auf der Erlaubnisliste. Knopf bleibt nur für KNOPF_IMMER (Geld, Löschen, Push, Installieren, sudo,
//     Geheimnisse/Regeln, der Bot selbst).
//   • Lesen (Read/Grep/Glob) überall ohne Knopf, außer an Orten mit Geheimnissen. Sperren (deny) der Ordner gelten weiter.
//   • Ohne Sandbox (reine Lese-Topics): mehr reine Lese-Befehle ohne Knopf, Schreiben weiter per Knopf.
import { existsSync, readFileSync, realpathSync } from "node:fs";
//   • Dirigent: Gedächtnis im eigenen Ordner (CLAUDE.md, AGENTS.md, ~/.claude/projects/<ordner>/memory/) ohne Knopf;
//     reine Lese-Befehle auch im Bot-Ordner ohne Knopf (außer Geheimnisse, auftraege/).
import { resolve, dirname, basename, join, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

// Bot-Ordner (wie in telegram.mjs, aber ohne Telegram-Import – testbar)
const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOME = process.env.HOME_FUER_TEST || homedir();

// Pfad auflösen (auch Symlinks), auch wenn die Datei noch nicht existiert
function echterPfad(pfad, basis) {
  let p = resolve(basis, pfad);
  const rest = [];
  while (!existsSync(p) && dirname(p) !== p) { rest.unshift(basename(p)); p = dirname(p); }
  try { p = realpathSync(p); } catch { return null; }
  return resolve(p, ...rest);
}

const innerhalb = (pfad, ordner) => pfad === ordner || pfad.startsWith(ordner + sep);

// Dateien, die nie ohne Knopf geändert werden: Regeln, Einstellungen, Geheimnisse, Git-Innereien, der Bot selbst
// gedaechtnis = true: CLAUDE.md und AGENTS.md sind erlaubt (Gedächtnis-Pflege mit Edit/Write)
function geschuetzt(pfad, { gedaechtnis = false } = {}) {
  const teile = pfad.split(sep);
  const name = basename(pfad);
  const regeln = gedaechtnis ? [".mcp.json", ".gitignore"] : ["CLAUDE.md", "AGENTS.md", ".mcp.json", ".gitignore"];
  return teile.includes(".git") || teile.includes(".claude") || name.startsWith(".env") ||
    regeln.includes(name) || innerhalb(pfad, APP);
}

// Claude-Gedächtnis des Topic-Ordners: ~/.claude/projects/-srv-jobs/memory/
function memoryOrdner(ordner) {
  return join(HOME, ".claude/projects", ordner.replace(/[^A-Za-z0-9]/g, "-"), "memory");
}

// ---------- Bash-Befehl in einzelne Befehle zerlegen (mit Anführungszeichen) ----------
// Gibt [[wort, wort, …], …] zurück oder null, wenn etwas Unklares drin ist ($, `, >, <, (, &, \ …).
function zerlege(befehl) {
  let s = befehl.trim();
  // Commit-Nachricht als Heredoc (so schreibt Claude sie gern): git commit -m "$(cat <<'EOF' … EOF )"
  s = s.replace(/-m "\$\(cat <<'(\w+)'\n([\s\S]*?)\n\1\n\s*\)"/g, (ganz, ende, inhalt) =>
    inhalt.split("\n").some((z) => z.trim() === ende) ? ganz : "-m NACHRICHT");
  s = s.replace(/ 2>&1/g, "").replace(/ 2>\/dev\/null/g, "");

  const befehle = [];
  let woerter = [], wort = null, i = 0;
  const wortEnde = () => { if (wort !== null) woerter.push(wort); wort = null; };
  const befehlEnde = () => { wortEnde(); if (!woerter.length) return false; befehle.push(woerter); woerter = []; return true; };
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      if (j < 0) return null;
      wort = (wort ?? "") + s.slice(i + 1, j); i = j + 1; continue;
    }
    if (c === '"') {
      let j = i + 1, inhalt = "";
      while (j < s.length && s[j] !== '"') {
        if ("$`\\".includes(s[j])) return null; // keine Ersetzungen in "…"
        inhalt += s[j++];
      }
      if (j >= s.length) return null;
      wort = (wort ?? "") + inhalt; i = j + 1; continue;
    }
    if (c === " " || c === "\t") { wortEnde(); i++; continue; }
    if (s.startsWith("&&", i) || s.startsWith("||", i)) { if (!befehlEnde()) return null; i += 2; continue; }
    if (c === ";" || c === "|") { if (!befehlEnde()) return null; i++; continue; }
    if ("$`<>()&\\\n{}![]".includes(c)) return null;
    wort = (wort ?? "") + c; i++;
  }
  if (!befehlEnde()) return null;
  return befehle;
}

// ---------- Sandbox im Topic-Ordner erzwungen? ----------
function leseJson(p) { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } }
export function sandboxErzwungen(ordner) {
  const geteilt = leseJson(join(ordner, ".claude/settings.json"));
  const lokal = leseJson(join(ordner, ".claude/settings.local.json")) || {};
  const sb = geteilt?.sandbox, sl = lokal.sandbox || {};
  if (!sb || sb.enabled !== true || sb.failIfUnavailable !== true || sb.allowUnsandboxedCommands !== false) return false;
  // settings.local.json darf die Sandbox nicht abschwächen
  if (sl.enabled === false || sl.failIfUnavailable === false || sl.allowUnsandboxedCommands === true) return false;
  return true;
}

// Bleibt IMMER beim Knopf, auch in der Sandbox
const KNOPF_IMMER = [
  /\b(sudo|su|systemctl|service|crontab|shutdown|reboot|pkill|killall|kill|dd|mkfs|shred)\b/, // System
  /\b(curl|wget|ssh|scp|sftp|rsync|nc|ncat|telnet|ftp)\b/,                                    // Netz nach draußen
  /\b(npm|pnpm|yarn|pip3?|uv|apt|apt-get|brew|cargo|gem)\s+(install|i|add|update|upgrade|remove|uninstall)\b/, // Installieren
  /\b(rm|rmdir|unlink|truncate)\b/, /-delete\b/, /os\.remove|shutil\.rmtree|rmSync|unlinkSync|\.unlink\(/, // JEDES Löschen per Knopf
  /bild\.py|api\.openai\.com|OPENAI_API_KEY/,                                                  // kostet Geld
  /\.env\b|\.claude\/|CLAUDE\.md|AGENTS\.md|\.git\/|\.mcp\.json|\.ssh|\.config\/|credentials|telegram-zentrale(?!\/sprache\/)/, // Geheimnisse, Regeln, Bot
];
const GIT_OK = new Set(["status", "diff", "log", "show", "ls-files", "rev-parse", "blame", "add", "commit", "mv",
  "grep", "check-ignore", "shortlog", "describe", "cat-file", "ls-tree", "branch", "tag", "stash"]);
function gitOk(befehl) {
  for (const m of befehl.matchAll(/\bgit\s+((?:(?:-C\s+\S+|--no-pager|-c\s+\S+)\s+)*)([a-z-]+)([^;&|]*)/g)) {
    const [, , sub, rest] = m;
    if (!GIT_OK.has(sub)) return false;
    if (/--amend|--force|-f\b|--exec|--output/.test(rest)) return false;
    if (sub === "branch" && /\s-[dDmM]\b/.test(rest)) return false;
    if (sub === "stash" && /\b(drop|clear|pop)\b/.test(rest)) return false;
  }
  return true;
}
function sandboxBefehlOk(befehl) {
  // Der Bot-Ordner selbst bleibt beim Knopf, egal wie er heißt (Lesen geht vorher über istLesebefehl)
  if (befehl.includes(APP)) return false;
  return !KNOPF_IMMER.some((r) => r.test(befehl)) && gitOk(befehl);
}

// Lesen ohne Knopf – außer an Orten mit Geheimnissen
function geheim(pfad) {
  const name = basename(pfad);
  return name.startsWith(".env") || /\/\.ssh(\/|$)|\/\.config(\/|$)|\/\.gnupg(\/|$)|^\/etc\/(shadow|gshadow|sudoers)/.test(pfad) ||
    pfad.startsWith("/home/claude/.claude/") && !pfad.includes("/projects/") || /credentials|\.key$|\.session$/.test(name) ||
    innerhalb(pfad, join(APP, "auftraege"));
}

// ---------- Welche Befehle sind harmlos? ----------
const NUR_LESEN = new Set(["ls", "cat", "head", "tail", "wc", "pwd", "date", "grep", "echo", "stat", "file", "du", "tree", "true",
  "sort", "uniq", "cut", "tr", "nl", "diff", "cmp", "basename", "dirname", "realpath", "which", "rg", "jq", "column",
  "sha256sum", "md5sum", "ffprobe", "xxd", "strings", "less", "printf"]);
const FIND_VERBOTEN = /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/;
const GIT_LESEN = new Set(["status", "diff", "log", "show", "ls-files", "rev-parse", "blame"]);
const GIT_SCHREIBEN = new Set(["add", "commit"]);

// Seit 09.12.2026 (less approval clicks): im "ordner"-Modus auch Ordner anlegen, kopieren, verschieben – nur im Ordner
const ORDNER_SCHREIBEN = new Set(["mkdir", "cp", "mv", "touch"]);

function befehlOk(w, ordner, darfSchreiben) {
  const [cmd, ...args] = w;
  const nurLesen = NUR_LESEN.has(cmd) || cmd === "find" || cmd === "sed" || cmd === "cd" ||
    (cmd === "git" && GIT_LESEN.has(args.find((a) => !a.startsWith("-") && a !== "--no-pager") || ""));
  for (const x of args) {
    const wert = x.includes("=") && x.startsWith("-") ? x.split("=").slice(1).join("=") : x;
    if (wert === "/dev/null") continue;
    // auch relative Pfade: nichts Geheimes lesen (z. B. „cat .env“)
    if (nurLesen && !wert.startsWith("-") && geheim(echterPfad(wert, ordner) || "/")) return false;
    if (wert.startsWith("/") || wert.startsWith("~") || wert.split("/").includes("..")) {
      const p = echterPfad(wert.replace(/^~/, "/nicht-erlaubt"), ordner);
      if (!p) return false;
      // Lesen überall (außer Geheimnisse), Schreiben nur im eigenen Ordner
      if (nurLesen ? geheim(p) : !innerhalb(p, ordner)) return false;
      if (!nurLesen && geschuetzt(p)) return false;
    }
  }
  if (ORDNER_SCHREIBEN.has(cmd)) {
    if (!darfSchreiben) return false;
    // relative Pfade liegen im Ordner (cd nur innerhalb erlaubt); geschützte Namen nie
    return args.every((a) => a.startsWith("-") ? /^-(p|r|R|v|n|i)+$/.test(a) : !geschuetzt(echterPfad(a, ordner) || "/x/.git"));
  }
  if (cmd === "cd") return args.length === 1 && args[0] !== "-";
  if (NUR_LESEN.has(cmd)) return true;
  if (cmd === "find") return !args.some((a) => FIND_VERBOTEN.test(a));
  // sed nur zum Anzeigen von Zeilen: sed -n '10,20p' datei
  if (cmd === "sed") return args[0] === "-n" && /^[0-9,$p; ]+$/.test(args[1] || "") && !args.some((a) => /^-i|--in-place/.test(a));
  if (cmd === "rg") return !args.some((a) => a.startsWith("--pre"));
  if (cmd === "git") {
    let k = 0;
    while (args[k] === "--no-pager" || args[k] === "-C") k += args[k] === "-C" ? 2 : 1;
    const sub = args[k];
    if (args.some((a) => a.startsWith("--output") || a === "--amend" || a.startsWith("--exec"))) return false;
    if (GIT_LESEN.has(sub)) return true;
    if (GIT_SCHREIBEN.has(sub)) return darfSchreiben;
    return false;
  }
  return false;
}

const GEHEIM_TEXT = /\.env\b|\.ssh|\.config\/|\.gnupg|credentials|\.session\b|\.key\b|auftraege|konto\/|\/\.claude\/(?!projects\/)/;
function istLesebefehl([cmd, ...args]) {
  if (NUR_LESEN.has(cmd) || cmd === "find" || cmd === "sed" || cmd === "cd" || cmd === "rg") return true;
  if (cmd !== "git") return false;
  const sub = args.find((a) => !a.startsWith("-") && a !== "--no-pager");
  return GIT_LESEN.has(sub || "");
}

// Ergebnis: Text für das Protokoll, wenn automatisch erlaubt – sonst null (dann Knopf).
export function automatischErlaubt(t, toolName, input = {}) {
  const art = t.freigabe;
  if (!art || !t.ordner) return null;
  const ordner = echterPfad(t.ordner, "/");
  if (!ordner) return null;

  if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(toolName)) {
    if (art !== "ordner") return null;
    const p = input.file_path || input.notebook_path;
    if (!p) return null;
    const echt = echterPfad(p, ordner);
    if (!echt) return null;
    const mem = memoryOrdner(ordner);
    if (innerhalb(echt, mem) && echt.endsWith(".md")) return `${toolName} Gedächtnis ${basename(echt)}`;
    if (!innerhalb(echt, ordner) || geschuetzt(echt, { gedaechtnis: true })) return null;
    return `${toolName} ${echt.slice(ordner.length + 1)}`;
  }

  if (["Read", "Grep", "Glob", "LS"].includes(toolName)) {
    const p = input.file_path || input.path || ordner;
    const echt = echterPfad(p, ordner);
    if (!echt || geheim(echt)) return null;
    return `${toolName} ${echt}`;
  }

  if (toolName === "Bash") {
    if (input.dangerouslyDisableSandbox) return null;
    const roh = String(input.command || "");
    // Reine Lese-Befehle (auch im Bot-Ordner) ohne Knopf – außer Geheimnisse
    const nurLesen = zerlege(roh);
    if (nurLesen && !GEHEIM_TEXT.test(roh) && nurLesen.every((w) => istLesebefehl(w) && befehlOk(w, ordner, false))) {
      return `Bash (lesen) ${roh.replace(/\s+/g, " ").slice(0, 80)}`;
    }
    if (art === "ordner" && sandboxErzwungen(ordner)) {
      if (!sandboxBefehlOk(roh)) return null;
      return `Bash (Sandbox) ${roh.replace(/\s+/g, " ").slice(0, 80)}`;
    }
    const befehle = zerlege(roh);
    if (!befehle) return null;
    if (!befehle.every((w) => befehlOk(w, ordner, art === "ordner"))) return null;
    return `Bash ${befehle.map((w) => w.slice(0, 2).join(" ")).join(" + ")}`;
  }
  return null;
}

export const _test = { zerlege, sandboxBefehlOk, memoryOrdner };
