// Kleine Hilfen für die Telegram Bot API (ohne Zusatzpakete, nur fetch).
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const APP = join(dirname(fileURLToPath(import.meta.url)), "..");

// Liest KEY=WERT-Zeilen aus einer Datei (wie .env), ohne sie auszugeben.
function leseEnv(pfad) {
  const werte = {};
  if (!existsSync(pfad)) return werte;
  for (const zeile of readFileSync(pfad, "utf8").split("\n")) {
    const treffer = zeile.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (treffer) werte[treffer[1]] = treffer[2].replace(/^["']|["']$/g, "");
  }
  return werte;
}

// Token: ~/.config/telegram-zentrale/env (geheim). Gruppen- und Benutzer-ID: .env im App-Ordner (nicht im Git).
export const ENV = {
  ...leseEnv(join(APP, ".env")),
  ...leseEnv(join(homedir(), ".config/telegram-zentrale/env")),
};

if (!ENV.TELEGRAM_TOKEN) {
  console.error("FEHLER: TELEGRAM_TOKEN fehlt (in .env oder ~/.config/telegram-zentrale/env)");
  process.exit(1);
}

// Bei „Too Many Requests“ (Telegram erlaubt Bots in Gruppen ca. 20 Nachrichten/Minute) wartet sie
// die verlangte Zeit und versucht es noch einmal (bis zu 3-mal, höchstens 60 s Wartezeit).
export async function api(methode, daten = {}) {
  for (let versuch = 0; ; versuch++) {
    const antwort = await fetch(`https://api.telegram.org/bot${ENV.TELEGRAM_TOKEN}/${methode}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(daten),
      // Hängt die Verbindung (Netz weg), nicht ewig warten: getUpdates wartet selbst bis 50 s, darum 90 s
      signal: AbortSignal.timeout(90_000),
    });
    const json = await antwort.json();
    if (json.ok) return json.result;
    const warte = json.parameters?.retry_after;
    if (json.error_code === 429 && warte && warte <= 60 && versuch < 3 && methode !== "getUpdates") {
      await new Promise((ok) => setTimeout(ok, (warte + 1) * 1000));
      continue;
    }
    throw new Error(`${methode}: ${json.description}`);
  }
}
