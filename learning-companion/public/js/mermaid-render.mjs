// Mermaid-Diagramme: lädt /vendor/mermaid/mermaid.min.js nur wenn vorhanden.
// Ohne die Bibliothek bleiben ```mermaid-Blöcke normale Code-Blöcke.
let laden = null;

export function ladeMermaid() {
  if (window.mermaid) return Promise.resolve(window.mermaid);
  laden ??= new Promise((ok) => {
    const s = document.createElement('script');
    s.src = '/vendor/mermaid/mermaid.min.js';
    s.onload = () => ok(window.mermaid ?? null);
    s.onerror = () => ok(null);
    document.head.append(s);
  });
  return laden;
}

let zaehler = 0;

// Ersetzt alle <pre data-mermaid> unterhalb von wurzel durch gerenderte SVGs (kein innerHTML).
export async function rendereMermaidBloecke(wurzel) {
  const bloecke = [...wurzel.querySelectorAll('pre[data-mermaid]')];
  if (!bloecke.length) return;
  const mermaid = await ladeMermaid();
  if (!mermaid) return;
  const nacht = document.documentElement.dataset.thema === 'nacht';
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: nacht ? 'dark' : 'default' });
  for (const pre of bloecke) {
    try {
      const { svg } = await mermaid.render(`mm-${++zaehler}`, pre.textContent);
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      if (doc.querySelector('parsererror')) throw new Error('svg');
      const kasten = document.createElement('div');
      kasten.className = 'diagramm';
      kasten.append(document.importNode(doc.documentElement, true));
      pre.replaceWith(kasten);
    } catch { /* Fehler im Diagramm: Code-Block bleibt stehen */ }
  }
}
