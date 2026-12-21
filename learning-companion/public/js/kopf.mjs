// Kopfzeile: Serie und Rang für alle Seiten gleich (nur textContent, kein innerHTML).
// Teile mit class="lang" blendet das CSS auf dem Handy aus, damit der Kopf in zwei Zeilen passt.
const zahl = new Intl.NumberFormat('ru-RU');

function tage(n) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? 'день' : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? 'дня' : 'дней';
}

function teile(knoten, kurz, lang) {
  if (!knoten) return;
  const zusatz = document.createElement('span');
  zusatz.className = 'lang';
  zusatz.textContent = lang;
  knoten.replaceChildren(document.createTextNode(kurz), zusatz);
  knoten.title = kurz + lang;
}

export function zeigeStatus(s) {
  const n = s.serie.tage;
  teile(document.getElementById('serie'), `${n} ${tage(n)}`, ' подряд');
  teile(document.getElementById('rang'), s.rang.name, ` · ${zahl.format(s.xp)} XP`);
}
