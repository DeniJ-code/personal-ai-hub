// Anmelde-Wächter: Die claude.ai-Anmeldung am Server gilt nur 30 Tage.
// Läuft sie ab, fallen der Bot und alle anderen Claude-Läufe am Server aus.
// Darum prüft der Bot einmal täglich um 10:00 `claude auth status` und warnt 3 Tage vorher in 🧭 Zentrale.
import { execFile } from "node:child_process";
import { topic, sende, ueberblick, ortszeit, lade, speichere } from "./zentrale.mjs";

const CLAUDE = process.env.CLAUDE_BIN || "claude";
const ZEIT = "10:00";
const VORLAUF_TAGE = 3;

function status() {
  const env = { ...process.env };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN"]) delete env[k];
  return new Promise((fertig) => {
    execFile(CLAUDE, ["auth", "status"], { env, timeout: 30000 }, (fehler, out) => {
      try { fertig(JSON.parse(out)); } catch { fertig(null); }
    });
  });
}

const datum = (iso) => ortszeit(new Date(iso)).tag.split("-").reverse().join(".");

// Text für die Warnung, oder null wenn alles in Ordnung ist (auch für Tests nutzbar)
export function warnText(s, jetzt = new Date()) {
  if (!s) return "🔑 Claude-Anmeldestatus konnte nicht gelesen werden. Bitte im Terminal am Server `claude auth status` prüfen.";
  if (!s.loggedIn) return "🔑 Claude ist am Server NICHT angemeldet – die Agenten laufen nicht. Bitte im Terminal `claude` starten und `/login`.";
  if (!s.loginExpiresAt) return null;
  const ablauf = new Date(s.loginExpiresAt);
  // Kalendertage (Ortszeit) zwischen heute und dem Ablauftag: 0 = heute, 1 = morgen …
  const tage = Math.round((Date.parse(ortszeit(ablauf).tag) - Date.parse(ortszeit(jetzt).tag)) / 86400000);
  if (ablauf <= jetzt) return "🔑 Die Claude-Anmeldung ist abgelaufen – die Agenten laufen nicht. Bitte im Terminal `claude` starten und `/login`.";
  if (tage <= VORLAUF_TAGE) {
    const wann = tage === 0 ? "heute" : tage === 1 ? "morgen" : `in ${tage} Tagen`;
    return `🔑 Die Claude-Anmeldung läuft ${wann} ab (${datum(s.loginExpiresAt)}). Bitte im Terminal am Server \`claude\` starten und \`/login\` eingeben – dauert 1 Minute. Sonst fallen die Agenten aus.`;
  }
  return null;
}

// vom Bot-Takt aufgerufen
export async function pruefeAnmeldung(jetzt = new Date()) {
  const w = ortszeit(jetzt);
  if (w.hhmm < ZEIT) return;
  const s0 = lade("bot-status.json", {});
  if (s0.anmeldungTag === w.tag) return;
  s0.anmeldungTag = w.tag;
  speichere("bot-status.json", s0);

  const s = await status();
  const text = warnText(s, jetzt);
  if (!text) {
    await ueberblick("zentrale", `Anmeldung ok bis ${datum(s.loginExpiresAt || jetzt.toISOString())}`);
    return;
  }
  const id = await sende(topic("zentrale"), text, { laut: true });
  await ueberblick("zentrale", "Claude-Anmeldung läuft ab", { messageId: id, wichtig: true });
}
