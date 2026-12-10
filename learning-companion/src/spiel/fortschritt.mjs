// Kapitel-Fortschritt. Lektionen mit gleicher gruppe zählen als eine Einheit.
function einheiten(kapitel) {
  const map = new Map(); // schlüssel -> Lektions-IDs
  for (const l of kapitel.lektionen) {
    const schluessel = l.gruppe ? `g:${l.gruppe}` : `l:${l.id}`;
    if (!map.has(schluessel)) map.set(schluessel, []);
    map.get(schluessel).push(l.id);
  }
  return [...map.values()];
}

function zaehle(kapitel, erledigtIds) {
  const e = einheiten(kapitel);
  return { erledigt: e.filter((ids) => ids.some((id) => erledigtIds.has(id))).length, gesamt: e.length };
}

export function kapitelFertig(kapitel, erledigtIds) {
  const { erledigt, gesamt } = zaehle(kapitel, erledigtIds);
  return gesamt > 0 && erledigt === gesamt;
}

export function fortschritt(lp, erledigtIds) {
  return lp.kapitel.map((k) => ({ kapitelId: k.id, ...zaehle(k, erledigtIds) }));
}
