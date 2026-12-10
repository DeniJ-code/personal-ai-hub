// Telegram-Nachricht (Russisch) und Knöpfe für einen Lead.
import { bezirkAusPlz } from "./anfrage.mjs";

// STATUS und knoepfe liegen im geschützten Bot-Ordner; hier nur weitergereicht.
export { STATUS, knoepfe } from "../../telegram-hub/src/lead-knopf.mjs";

const MAX = 3500;

function budgetText(b) {
  if (!b || (b.min == null && b.max == null)) return "Budget nicht angegeben";
  const art = b.art === "stunde" ? " €/ч" : " €";
  return b.min === b.max || b.min == null || b.max == null
    ? `Бюджет: ${b.max ?? b.min}${art}`
    : `Бюджет: ${b.min}–${b.max}${art}`;
}

function ortText(a) {
  const bezirk = bezirkAusPlz(a.plz);
  if (bezirk != null) return `Wien, ${bezirk}. Bezirk (${a.plz})`;
  return [a.plz, a.ort].filter(Boolean).join(" ") || "Ort nicht angegeben";
}

const kuerze = (s, n) => (s.length <= n ? s : s.slice(0, Math.max(0, n - 1)).trimEnd() + "…");

/** Nachrichtentext, höchstens 3500 Zeichen (erst Zusammenfassung, dann Entwurf kürzen). */
export function text(a, b, { klein = false } = {}) {
  const bau = (zus, entwurf) =>
    [
      `🎯 ${a.titel}`,
      "",
      zus,
      "",
      `${budgetText(a.budget)} · ${ortText(a)}`,
      `Quelle: ${a.quelle} · ${a.link}`,
      a.datum ? `Datum: ${a.datum}` : null,
      "",
      `Почему подходит: ${b.warum}`,
      `Цена: ${b.preis}`,
      klein ? "klein, aber gut für erste Bewertungen" : null,
      "",
      "Черновик отклика:",
      "```",
      entwurf,
      "```",
    ]
      .filter((z) => z !== null)
      .join("\n");

  let zus = b.zusammenfassung;
  let entwurf = b.entwurf;
  let t = bau(zus, entwurf);
  if (t.length <= MAX) return t;
  zus = kuerze(zus, 600);
  t = bau(zus, entwurf);
  if (t.length <= MAX) return t;
  entwurf = kuerze(entwurf, Math.max(0, entwurf.length - (t.length - MAX) - 1));
  return bau(zus, entwurf);
}
