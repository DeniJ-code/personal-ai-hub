// Kleines Markdown-Teilset als DOM-Knoten: Absätze, **fett**, `code`, ``` Blöcke, Listen.
// Kein innerHTML: Modelltext landet nur in textContent.
const marke = '```lern-auswertung';

// Beim Streamen alles ab dem Auswertungsblock ausblenden (auch angefangene Marke am Textende).
export function versteckeAuswertung(text) {
  const i = text.indexOf(marke);
  if (i >= 0) return text.slice(0, i).trimEnd();
  for (let n = Math.min(marke.length - 1, text.length); n > 0; n--) {
    if (text.endsWith(marke.slice(0, n))) return text.slice(0, text.length - n).trimEnd();
  }
  return text;
}

function inline(eltern, text) {
  for (const teil of text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)) {
    if (!teil) continue;
    if (teil.startsWith('`') && teil.endsWith('`') && teil.length > 2) {
      const c = document.createElement('code'); c.textContent = teil.slice(1, -1); eltern.append(c);
    } else if (teil.startsWith('**') && teil.endsWith('**') && teil.length > 4) {
      const b = document.createElement('strong'); b.textContent = teil.slice(2, -2); eltern.append(b);
    } else eltern.append(teil);
  }
}

function zeilenMitUmbruch(eltern, zeilen) {
  zeilen.forEach((z, i) => { if (i) eltern.append(document.createElement('br')); inline(eltern, z); });
}

// Liefert ein DocumentFragment; ```mermaid-Blöcke als <pre data-mermaid> (später ersetzt)
export function rendereMarkdown(text) {
  const frag = document.createDocumentFragment();
  const zeilen = String(text).replace(/\r/g, '').split('\n');
  let i = 0;
  let absatz = [];
  const absatzEnde = () => {
    if (!absatz.length) return;
    const p = document.createElement('p'); zeilenMitUmbruch(p, absatz); frag.append(p); absatz = [];
  };
  while (i < zeilen.length) {
    const z = zeilen[i];
    const zaun = /^```\s*([\w-]*)\s*$/.exec(z);
    if (zaun) {
      absatzEnde();
      const code = [];
      i++;
      while (i < zeilen.length && !/^```\s*$/.test(zeilen[i])) code.push(zeilen[i++]);
      i++;
      const pre = document.createElement('pre');
      if (zaun[1] === 'mermaid') pre.dataset.mermaid = '1';
      const c = document.createElement('code'); c.textContent = code.join('\n'); pre.append(c);
      frag.append(pre);
      continue;
    }
    const li = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(z);
    if (li) {
      absatzEnde();
      const liste = document.createElement(li[2] ? 'ol' : 'ul');
      while (i < zeilen.length) {
        const m = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(zeilen[i]);
        if (!m || !!m[2] !== !!li[2]) break;
        const e = document.createElement('li'); inline(e, m[3]); liste.append(e); i++;
      }
      frag.append(liste);
      continue;
    }
    if (!z.trim()) { absatzEnde(); i++; continue; }
    const h = /^#{1,6}\s+(.*)$/.exec(z);
    if (h) { absatzEnde(); const p = document.createElement('p'); const b = document.createElement('strong'); inline(b, h[1]); p.append(b); frag.append(p); i++; continue; }
    absatz.push(z);
    i++;
  }
  absatzEnde();
  return frag;
}
