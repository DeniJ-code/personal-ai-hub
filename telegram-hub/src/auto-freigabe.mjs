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
import { existsSync, readFileSync, realpathSync, readdirSync, statSync } from "node:fs";
//   • Dirigent: Gedächtnis im eigenen Ordner (CLAUDE.md, AGENTS.md, ~/.claude/projects/<ordner>/memory/) ohne Knopf;
//     reine Lese-Befehle auch im Bot-Ordner ohne Knopf (außer Geheimnisse, auftraege/).
import { resolve, dirname, basename, join, sep } from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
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

// Claude-Gedächtnis des Topic-Ordners: ~/.claude/projects/-srv-deals/memory/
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
    const [, vorne, sub, rest] = m;
    if (/-c\s/.test(vorne)) return false; // git -c core.hooksPath=… würde Programme aus dem Ordner starten
    if (!GIT_OK.has(sub)) return false;
    if (/--amend|--force|-f\b|--exec|--output/.test(rest)) return false;
    if (sub === "branch" && /\s-[dDmM]\b/.test(rest)) return false;
    if (sub === "stash" && /\b(drop|clear|pop)\b/.test(rest)) return false;
  }
  return true;
}
// Programme, die ANDEREN Code ausführen, bleiben beim Knopf. Sonst umgeht
// ein Skript die Wortliste oben (z. B. Datei schreiben, dann „bash x.sh“ mit rm/git push darin, oder python3 -c …).
const INDIREKT = [
  /(^|[\s;&|(`$])(bash|sh|zsh|dash|ksh|fish|source|eval|exec|xargs|env|nohup|setsid|timeout|nice|stdbuf|script|watch|parallel)(?=$|[\s;&|)])/,
  /(^|[\s;&|(`$/])(python[0-9.]*|node|nodejs|deno|bun|perl|ruby|php|lua|awk|gawk|mawk|nawk|make|npx|npm|pnpm|yarn|tsx|ts-node|java|go|osascript|ffmpeg)(?=$|[\s;&|)])/,
  /(^|[\s;&|(])\.{1,2}\/[^\s]/,          // ./skript, ../skript
  /(^|[;&|]\s*|^\s*)\.\s+\S/,           // . datei (= source)
  /-(exec|execdir|ok|okdir)\b/,           // find -exec
  /\bsed\b[^|;&]*['"\s;}0-9$\/]e(\s|['";}]|$)/, // sed-Befehl „e“ führt Programme aus
];
function sandboxBefehlOk(befehl) {
  // Der Bot-Ordner selbst bleibt beim Knopf, egal wie er heißt (Lesen geht vorher über istLesebefehl)
  if (befehl.includes(APP)) return false;
  if (INDIREKT.some((r) => r.test(befehl))) return false;
  return !KNOPF_IMMER.some((r) => r.test(befehl)) && gitOk(befehl);
}

// Lesen ohne Knopf – außer an Orten mit Geheimnissen
function geheim(pfad) {
  const name = basename(pfad);
  return (name.startsWith(".env") && !name.endsWith(".example")) || name === ".credentials.json" || /\/\.ssh(\/|$)|\/\.config(\/|$)|\/\.gnupg(\/|$)|^\/etc\/(shadow|gshadow|sudoers)/.test(pfad) ||
    pfad.startsWith("/home/claude/.claude/") && !pfad.includes("/projects/") || /credentials|\.key$|\.session$/.test(name) ||
    innerhalb(pfad, join(APP, "auftraege"));
}

// Liegt in diesem Ordner (rekursiv) etwas Geheimes? Für Grep und grep -r/rg: die lesen Inhalte ganzer Bäume,
// auch versteckte Dateien (.env). Zu groß zum Prüfen → wie geheim behandeln.
const GEHEIME_ORTE = () => [join(HOME, ".ssh"), join(HOME, ".config"), join(HOME, ".gnupg"), join(HOME, ".claude"),
  "/home/claude/.ssh", "/home/claude/.config", "/home/claude/.gnupg", "/home/claude/.claude", APP, "/etc", "/root"];
const HOME_GEHEIM = () => [join(HOME, ".ssh"), join(HOME, ".config"), join(HOME, ".gnupg"),
  "/home/claude/.ssh", "/home/claude/.config", "/home/claude/.gnupg", "/home/claude/.claude/.credentials.json", "/etc/shadow", "/root"];
export function enthaeltGeheimes(pfad, grenze = 50000) {
  if (!pfad) return true;
  if (GEHEIME_ORTE().some((g) => innerhalb(g, pfad))) return true; // Pfad ist (Ober-)Ordner eines geheimen Ortes
  if (geheim(pfad)) return true;
  let st;
  try { st = statSync(pfad); } catch { return false; }
  if (!st.isDirectory()) return false;
  const stapel = [pfad];
  let n = 0;
  while (stapel.length) {
    const d = stapel.pop();
    let eintraege;
    try { eintraege = readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of eintraege) {
      if (++n > grenze) return true;
      if (e.name === "node_modules" || e.name === ".git") continue;
      const voll = join(d, e.name);
      if (geheim(voll) || [".ssh", ".gnupg"].includes(e.name)) return true;
      if (e.isDirectory()) stapel.push(voll);
    }
  }
  return false;
}

// Platzhalter (* ?) selbst auflösen, wie die Shell es täte – sonst prüfen wir „.en?“ statt „.env“.
// Nur im letzten Teil des Pfads (sonst null → Knopf). Wie die Shell: versteckte Namen nur, wenn das Muster mit „.“ beginnt.
function expandiere(wort, basis) {
  if (!/[*?]/.test(wort)) return [wort];
  const teile = wort.split("/");
  const letzter = teile.pop();
  if (teile.some((x) => /[*?]/.test(x))) return null;
  const ordner = teile.length ? (teile.join("/") || "/") : ".";
  const muster = new RegExp("^" + letzter.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  let namen;
  try { namen = readdirSync(resolve(basis, ordner)); } catch { return [wort]; }
  const treffer = namen.filter((n) => (letzter.startsWith(".") || !n.startsWith(".")) && muster.test(n)).map((n) => (teile.length ? ordner + "/" + n : n));
  return treffer.length ? treffer : [wort];
}

// ---------- Welche Befehle sind harmlos? ----------
const NUR_LESEN = new Set(["ls", "cat", "head", "tail", "wc", "pwd", "date", "grep", "echo", "stat", "file", "du", "tree", "true",
  "sort", "uniq", "cut", "tr", "nl", "diff", "cmp", "basename", "dirname", "realpath", "which", "rg", "jq", "column",
  "sha256sum", "md5sum", "xxd", "strings", "printf"]);
// less (Ausgabe in Datei mit -o, Vorverarbeiter) und ffprobe (lädt URLs) nicht ohne Knopf.

// „Lese“-Befehle, die mit bestimmten Optionen doch schreiben oder Programme starten
const positionell = (args) => args.filter((a) => !a.startsWith("-") && !/^[+-]?(0x)?[0-9a-f]+$/i.test(a));
function schreibtDoch(cmd, args) {
  if (cmd === "sort") return args.some((a) => /^--(output|compress-program)/.test(a) || /^-[^-]*o/.test(a));
  if (cmd === "uniq") return positionell(args).length > 1;   // uniq ein aus → schreibt „aus“
  if (cmd === "xxd") return args.some((a) => /^-+r/.test(a)) || positionell(args).length > 1;
  if (cmd === "tree") return args.some((a) => /^-[^-]*o/.test(a) || /^--output/.test(a));
  if (cmd === "file") return args.some((a) => /^-[^-]*C/.test(a) || a === "--compile");
  if (cmd === "rg") return args.some((a) => a.startsWith("--pre"));
  return false;
}
// Liest ganze Ordnerbäume (Inhalte)
function rekursiv(cmd, args) {
  if (cmd === "rg") return true;
  if (cmd === "grep") return args.some((a) => /^-[^-]*[rR]/.test(a) || /^--(recursive|dereference-recursive)/.test(a) || /^(-d|--directories)=?recurse/.test(a));
  if (cmd === "diff") return args.some((a) => /^-[^-]*r/.test(a) || a === "--recursive");
  return false;
}
const FIND_VERBOTEN = /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/;
const GIT_LESEN = new Set(["status", "diff", "log", "show", "ls-files", "rev-parse", "blame"]);
const GIT_SCHREIBEN = new Set(["add", "commit"]);

// Seit 09.12.2026 (less approval clicks): im "ordner"-Modus auch Ordner anlegen, kopieren, verschieben – nur im Ordner
const ORDNER_SCHREIBEN = new Set(["mkdir", "cp", "mv", "touch"]);

// w = [befehl, …argumente]; basis = aktuelles Verzeichnis (nach cd); ordner = Topic-Ordner
function befehlOk(w, ordner, darfSchreiben, basis = ordner) {
  const [cmd, ...roh] = w;
  // Platzhalter auflösen (nicht bei sed/find/grep-Mustern: dort sind * ? Teil des Musters, nicht der Shell – die
  // Shell würde sie trotzdem auflösen, darum nur, wenn ein passender Dateiname existiert, wie bei expandiere)
  const args = [];
  for (const a of roh) { const e = expandiere(a, basis); if (!e) return false; args.push(...e); }
  const nurLesen = NUR_LESEN.has(cmd) || cmd === "find" || cmd === "sed" || cmd === "cd" ||
    (cmd === "git" && GIT_LESEN.has(args.find((a) => !a.startsWith("-") && a !== "--no-pager") || ""));
  if (schreibtDoch(cmd, args)) return false;
  const pfade = [];
  for (const x of args) {
    const wert = x.includes("=") && x.startsWith("-") ? x.split("=").slice(1).join("=") : x;
    if (wert === "/dev/null") continue;
    if (wert.includes("://")) return false; // keine Adressen
    const p = echterPfad(wert.replace(/^~/, "/nicht-erlaubt"), basis);
    // auch relative Pfade: nichts Geheimes lesen (z. B. „cat .env“)
    if (nurLesen && !wert.startsWith("-") && geheim(p || "/")) return false;
    if (!wert.startsWith("-")) pfade.push(p);
    if (wert.startsWith("/") || wert.startsWith("~") || wert.split("/").includes("..")) {
      if (!p) return false;
      // Lesen überall (außer Geheimnisse), Schreiben nur im eigenen Ordner
      if (nurLesen ? geheim(p) : !innerhalb(p, ordner)) return false;
      if (!nurLesen && geschuetzt(p)) return false;
    }
  }
  // grep -r, rg, diff -r: ganze Bäume – nur, wenn darin nichts Geheimes liegt (ohne Pfad: aktuelles Verzeichnis)
  if (rekursiv(cmd, args)) {
    const da = pfade.filter((p) => p && existsSync(p));
    const ziele = da.filter((p) => statSync(p).isDirectory());
    if (!da.length) ziele.push(basis); // ohne Pfad sucht grep -r/rg im aktuellen Verzeichnis
    if (ziele.some((z) => enthaeltGeheimes(z))) return false;
  }
  if (ORDNER_SCHREIBEN.has(cmd)) {
    if (!darfSchreiben) return false;
    // relative Pfade gegen das aktuelle Verzeichnis (nach cd) – müssen im Ordner liegen; geschützte Namen nie
    return args.every((a) => {
      if (a.startsWith("-")) return /^-(p|r|R|v|n|i)+$/.test(a);
      const p = echterPfad(a, basis);
      return !!p && innerhalb(p, ordner) && !geschuetzt(p);
    });
  }
  if (cmd === "cd") return args.length === 1 && args[0] !== "-";
  if (NUR_LESEN.has(cmd)) return true;
  if (cmd === "find") return !args.some((a) => FIND_VERBOTEN.test(a));
  // sed nur zum Anzeigen von Zeilen: sed -n '10,20p' datei … – keine weiteren Optionen (-e, -f, -i, --expression …)
  if (cmd === "sed") return args[0] === "-n" && /^[0-9,$p; ]+$/.test(args[1] || "") && args.slice(2).every((a) => !a.startsWith("-"));
  if (cmd === "rg") return true;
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

// Befehlskette prüfen und dabei cd mitverfolgen: relative Pfade gelten ab dem Verzeichnis nach cd.
// cd nur in vorhandene Verzeichnisse und nie in geschützte (.git, .claude, Bot-Ordner).
function ketteOk(befehle, ordner, darfSchreiben) {
  let basis = ordner;
  for (const w of befehle) {
    if (!befehlOk(w, ordner, darfSchreiben, basis)) return false;
    if (w[0] === "cd") {
      const ziel = echterPfad(w[1].replace(/^~/, "/nicht-erlaubt"), basis);
      if (!ziel || !existsSync(ziel) || !statSync(ziel).isDirectory() || geschuetzt(ziel)) return false;
      basis = ziel;
    }
  }
  return true;
}

// Freigegebene eigene Skripte eines Topics ohne Knopf (config/topics.json "skripte").
// Sicher, weil der Agent sie nicht umgehen kann: Der Inhalt muss genau zur eingetragenen Prüfsumme passen (die steht im
// Bot-Ordner, den kein Topic ohne Knopf ändert), nur die genannten Unterbefehle, und neben dem Skript darf nichts liegen,
// was Python statt der Standardmodule laden würde. Nach einer gewollten Änderung: bin/skript-freigeben.mjs
export function skriptPruefsumme(pfad) { return createHash("sha256").update(readFileSync(pfad)).digest("hex"); }
function freigegebenesSkript(w, basis, ordner, skripte) {
  let k = 0;
  const umgebung = [];
  while (/^[A-Z_][A-Z0-9_]*=/.test(w[k] || "")) umgebung.push(w[k++]);
  if (w[k] !== "python3" || !w[k + 1] || w[k + 1].startsWith("-")) return false;
  const datei = echterPfad(w[k + 1], basis);
  const s = skripte.find((x) => join(ordner, x.pfad) === datei);
  if (!s || !(s.befehle || []).includes(w[k + 2])) return false;
  if (!umgebung.every((u) => { const [name, wert] = u.split("="); return (s.umgebung || []).includes(name) && /^\d{4}-\d{2}-\d{2}$/.test(wert); })) return false;
  try {
    if (skriptPruefsumme(datei) !== s.sha256) return false;
    return readdirSync(dirname(datei), { withFileTypes: true }).every((e) =>
      e.name === basename(datei) || (e.isFile() && !/\.(py[a-z]*|so|zip|pth)$/i.test(e.name)));
  } catch { return false; }
}
// Kette aus freigegebenen Skripten, Lese-Befehlen und git add/commit – mindestens ein Skript, sonst gelten die anderen Regeln.
function skriptKetteOk(befehle, ordner, skripte) {
  if (!skripte?.length) return false;
  let gefunden = false;
  for (const w of befehle) {
    if (w[0] === "cd") { if (w.length === 2 && echterPfad(w[1], ordner) === ordner) continue; return false; } // nur in den Topic-Ordner
    if (freigegebenesSkript(w, ordner, ordner, skripte)) { gefunden = true; continue; }
    if (ORDNER_SCHREIBEN.has(w[0]) || !befehlOk(w, ordner, true)) return false;
  }
  return gefunden;
}

const GEHEIM_TEXT = /\.env\b|\.ssh|\.config\/|\.gnupg|credentials|\.session\b|\.key\b|auftraege|konto\/|\/\.claude\/(?!projects\/)/;
function istLesebefehl([cmd, ...args]) {
  if (NUR_LESEN.has(cmd) || cmd === "find" || cmd === "sed" || cmd === "cd" || cmd === "rg") return true;
  if (cmd !== "git") return false;
  const sub = args.find((a) => !a.startsWith("-") && a !== "--no-pager");
  return GIT_LESEN.has(sub || "");
}

// Sandbox-Modus prüft sonst nur Wörter: „cat .en?“ oder „grep -r x .“ lesen trotzdem die .env.
// Darum jedes Wort wie die Shell auflösen und gegen geheim() prüfen; rekursive Suche nur ohne Geheimnisse im Baum.
function beruehrtGeheimes(roh, ordner) {
  const woerter = roh.split(/[\s;&|<>()`"']+/).filter(Boolean);
  for (const w of woerter) {
    const wert = w.includes("=") && w.startsWith("-") ? w.split("=").slice(1).join("=") : w;
    if (wert.startsWith("-")) continue;
    const liste = expandiere(wert.replace(/^~/, HOME), ordner);
    if (!liste) return true;
    if (liste.some((x) => geheim(echterPfad(x, ordner) || "/"))) return true;
  }
  if (/(^|[\s;&|])(rg|grep\b[^;&|]*(\s-[a-zA-Z]*[rR][a-zA-Z]*\b|--recursive|--directories=recurse|-d\s*recurse)|diff\b[^;&|]*\s-[a-zA-Z]*r[a-zA-Z]*\b)/.test(roh)) {
    const da = woerter.filter((w) => !w.startsWith("-")).map((w) => echterPfad(w.replace(/^~/, HOME), ordner))
      .filter((p) => p && p !== ordner + "/rg" && existsSync(p));
    const ziele = da.filter((p) => statSync(p).isDirectory());
    if (!da.length) ziele.push(ordner);
    if (ziele.some((z) => enthaeltGeheimes(z))) return true;
  }
  return false;
}

// Topics, die ohne Knopf beliebige Adressen abrufen dürfen ("werkzeuge": ["WebFetch"] in config/topics.json).
// Jedes solche Topic hier eintragen – sonst fehlt der Leseschutz unten.
export const NETZ_FREI = new Set();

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
    // Topics mit freiem Internet (WebFetch ohne Knopf) lesen ohne Knopf nur im eigenen Ordner –
    // sonst könnte ein eingeschleuster Text private Dateien lesen und per Adresse hinausschicken
    if (NETZ_FREI.has(t.schluessel) && !innerhalb(echt, ordner)) return null;
    // Grep durchsucht ganze Bäume, auch versteckte Dateien (.env). Inhalte zeigen (output_mode "content") nur ohne
    // Geheimnisse im Baum; Dateinamen/Anzahl auch sonst – aber nie über Home, /etc oder ganz /
    const ueberHome = HOME_GEHEIM().some((g) => innerhalb(g, echt));
    if (toolName === "Grep" && (ueberHome || (input.output_mode === "content" && enthaeltGeheimes(echt)))) return null;
    // Glob zeigt nur Namen: nicht über Home/etc und keine Muster für versteckte Dateien
    if (toolName === "Glob" && (ueberHome || /(^|\/)\./.test(String(input.pattern || "")))) return null;
    return `${toolName} ${echt}`;
  }

  if (toolName === "Bash") {
    if (input.dangerouslyDisableSandbox) return null;
    const roh = String(input.command || "");
    // Reine Lese-Befehle (auch im Bot-Ordner) ohne Knopf – außer Geheimnisse
    const nurLesen = zerlege(roh);
    if (nurLesen && !GEHEIM_TEXT.test(roh) && nurLesen.every((w) => istLesebefehl(w)) && ketteOk(nurLesen, ordner, false)) {
      return `Bash (lesen) ${roh.replace(/\s+/g, " ").slice(0, 80)}`;
    }
    if (art === "ordner" && sandboxErzwungen(ordner)) {
      if (nurLesen && !GEHEIM_TEXT.test(roh) && skriptKetteOk(nurLesen, ordner, t.skripte)) {
        return `Bash (Skript) ${roh.replace(/\s+/g, " ").slice(0, 80)}`;
      }
      if (!sandboxBefehlOk(roh) || beruehrtGeheimes(roh, ordner)) return null;
      return `Bash (Sandbox) ${roh.replace(/\s+/g, " ").slice(0, 80)}`;
    }
    const befehle = zerlege(roh);
    if (!befehle) return null;
    if (!ketteOk(befehle, ordner, art === "ordner")) return null;
    return `Bash ${befehle.map((w) => w.slice(0, 2).join(" ")).join(" + ")}`;
  }
  return null;
}

export const _test = { zerlege, sandboxBefehlOk, memoryOrdner, expandiere, enthaeltGeheimes };
