// Sprachaufnahme über MediaRecorder in Abschnitten (~8 s). Jeder Abschnitt ist eine vollständige,
// einzeln dekodierbare Datei: der nächste Recorder startet, BEVOR der alte stoppt (keine Lücke).
// Geschnitten wird möglichst an einer Sprechpause (ab 6 s), spätestens nach 10 s.
// Wirft Error mit russischer Meldung bei Problemen.
const ZIEL_MS = 6000, MAX_MS = 10000, STILLE_MS = 300, STILLE_PEGEL = 0.015;

export function aufnahmeMoeglich() {
  return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
}

// beiTeil(blob, typ, nr) wird je fertigem Abschnitt aufgerufen (Fehler darin brechen die Aufnahme nicht ab).
// stop() beendet die Aufnahme; das Ergebnis erscheint, nachdem auch der letzte Abschnitt übergeben wurde.
export async function startAufnahme(beiTeil) {
  if (!aufnahmeMoeglich()) throw new Error('Запись голоса не поддерживается в этом браузере');
  let strom;
  try { strom = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { throw new Error('Нет доступа к микрофону'); }
  const typ = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));

  // Pegel für die Pausensuche (optional: ohne AudioContext wird nach MAX_MS geschnitten)
  let analyse = null, ctx = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    analyse = ctx.createAnalyser();
    analyse.fftSize = 1024;
    ctx.createMediaStreamSource(strom).connect(analyse);
  } catch { analyse = null; }
  const puffer = analyse ? new Uint8Array(analyse.fftSize) : null;
  const pegel = () => {
    analyse.getByteTimeDomainData(puffer);
    let m = 0;
    for (const v of puffer) m = Math.max(m, Math.abs(v - 128) / 128);
    return m;
  };

  let nr = 0, laeuft = true, aktuell = null, fertig = Promise.resolve();
  const neuerRecorder = () => {
    const rec = new MediaRecorder(strom, typ ? { mimeType: typ } : undefined);
    const teile = [];
    const r = { rec, start: Date.now(), still: 0 };
    r.fertig = new Promise((ok) => {
      rec.ondataavailable = (e) => { if (e.data.size) teile.push(e.data); };
      rec.onstop = () => {
        const mime = (rec.mimeType || typ || 'audio/webm').split(';')[0];
        const n = nr++;
        if (teile.length) { try { beiTeil(new Blob(teile, { type: mime }), mime, n); } catch { /* weiter */ } }
        ok();
      };
    });
    rec.start();
    return r;
  };
  const schneide = () => {
    const alt = aktuell;
    aktuell = laeuft ? neuerRecorder() : null; // neuer läuft schon, bevor der alte stoppt
    try { alt.rec.stop(); } catch { /* schon beendet */ }
    fertig = alt.fertig;
  };

  aktuell = neuerRecorder();
  const takt = setInterval(() => {
    if (!aktuell) return;
    const dauer = Date.now() - aktuell.start;
    if (dauer >= MAX_MS || (dauer >= ZIEL_MS && !analyse)) return schneide();
    if (analyse && dauer >= ZIEL_MS) {
      aktuell.still = pegel() < STILLE_PEGEL ? aktuell.still + 100 : 0;
      if (aktuell.still >= STILLE_MS) schneide();
    }
  }, 100);

  return {
    stop: async () => {
      laeuft = false;
      clearInterval(takt);
      const letzter = aktuell;
      aktuell = null;
      try { letzter.rec.stop(); } catch { /* schon beendet */ }
      await Promise.all([fertig, letzter.fertig]);
      strom.getTracks().forEach((t) => t.stop());
      ctx?.close().catch(() => {});
    },
  };
}
