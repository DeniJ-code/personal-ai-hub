// Ortszeit des Bots. Die Zeitzone ist eine Einstellung: ZEITZONE in .env (IANA-Name, z. B. "UTC" oder
// "America/New_York"); ohne Angabe gilt UTC. Reine Funktionen ohne Telegram, damit Tests sie direkt nutzen.

export const STANDARD_ZEITZONE = "UTC";

/** Prüft den IANA-Namen. Ungültig → Fehler mit klarer Meldung (lieber beim Start als mitten im Betrieb). */
export function pruefeZeitzone(zone) {
  const z = String(zone ?? "").trim() || STANDARD_ZEITZONE;
  try {
    new Intl.DateTimeFormat("en", { timeZone: z });
  } catch {
    throw new Error(`ZEITZONE "${z}" ist keine gültige IANA-Zeitzone (Beispiele: UTC, America/New_York)`);
  }
  return z;
}

/** Zeitpunkt → Teile in der Zeitzone: { tag: "2026-11-20", zeit: "16:33:05", hhmm: "16:33", wochentag: "fr" } */
export function ortszeit(datum = new Date(), zeitzone = STANDARD_ZEITZONE) {
  // "2026-11-20 16:33:05" → Teile
  const s = datum.toLocaleString("sv-SE", { timeZone: zeitzone });
  const [tag, zeit] = s.split(" ");
  const wochentag = ["so", "mo", "di", "mi", "do", "fr", "sa"][
    new Date(`${tag}T12:00:00Z`).getUTCDay()
  ];
  return { tag, zeit, hhmm: zeit.slice(0, 5), wochentag };
}

/** Ortszeit (Tag "JJJJ-MM-TT" + Uhrzeit "HH:MM") → Date (berücksichtigt Sommer-/Winterzeit) */
export function ortszeitNachDate(tag, hhmm, zeitzone = STANDARD_ZEITZONE) {
  const probe = new Date(`${tag}T${hhmm}:00Z`);
  const versatz = new Date(probe.toLocaleString("en-US", { timeZone: zeitzone })).getTime()
    - new Date(probe.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(probe.getTime() - versatz);
}
