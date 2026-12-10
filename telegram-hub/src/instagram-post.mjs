// Instagram veröffentlichen – NUR nach ✅ des Besitzers in Telegram (seit 03.12.2026).
//
// Ablauf:
//  1. Instagram-Topic oder -Sitzung legt <Ordner des Topics>/ausgang/<id>/auftrag.json ab (veröffentlicht selbst nie).
//     { "typ": "bild" | "karussell" | "reel", "medien": ["bilder/<post>/…png", …], "caption": "…",
//       "archiv": "archiv/JJJJ-MM-TT-name.md", "test": false }
//  2. Bot (Takt, 30 s) prüft den Auftrag, schickt Vorschau (Bilder + Text) mit ✅/❌ ins Topic 📸 Instagram
//     und merkt sich einen Fingerabdruck (sha256 von Auftrag + Medien).
//  3. ✅: Fingerabdruck erneut prüfen → Bilder als JPEG in einen Temp-Ordner → kleiner HTTP-Server nur auf 127.0.0.1
//     → cloudflared Quick-Tunnel (öffentliche HTTPS-URL, zufällige Dateinamen) → Graph API (Container, Status,
//     media_publish) → Tunnel + Server aus, Temp löschen → Link ins Topic, Archiv-Update als Auftrag ans Topic.
//     "test": true → nur Container anlegen und prüfen, NICHT veröffentlichen (Container verfallen nach 24 h).
// Geheimnisse: Token aus <Ordner des Topics>/.env, nur im POST-Body, nie im Log.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import {
  existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, copyFileSync,
} from "node:fs";
import { basename, extname, join, sep } from "node:path";
import { CHAT_ID, ENV, STATE, lade, speichere, sende, topic, ueberblick, ruhezeit } from "./zentrale.mjs";
import { weitergeben } from "./claude-lauf.mjs";

const IG = topic("instagram").ordner;
const AUSGANG = join(IG, "ausgang");
const BILDER = join(IG, "bilder");
const GRAPH = "https://graph.facebook.com/v27.0";
const CLOUDFLARED = "/usr/local/bin/cloudflared";
const ZUSTAND = "instagram-ausgang.json";
const log = (...a) => console.log(new Date().toISOString(), "[instagram]", ...a);
let laeuft = false;

// ---------- Hilfen ----------
function geheimnisse() {
  const werte = {};
  for (const z of readFileSync(join(IG, ".env"), "utf8").split("\n")) {
    const i = z.indexOf("=");
    if (i > 0) werte[z.slice(0, i).trim()] = z.slice(i + 1).trim();
  }
  if (!werte.INSTAGRAM_ACCESS_TOKEN || !werte.INSTAGRAM_USER_ID) throw new Error("Token oder User-ID fehlt in .env");
  return { token: werte.INSTAGRAM_ACCESS_TOKEN, nutzer: werte.INSTAGRAM_USER_ID };
}

function innerhalb(p, ordner) { return p === ordner || p.startsWith(ordner + sep); }

function lauf(befehl, args, { zeit = 300000 } = {}) {
  return new Promise((ok, fehler) => {
    const p = spawn(befehl, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => { err += d; });
    const t = setTimeout(() => p.kill("SIGKILL"), zeit);
    p.on("close", (code) => { clearTimeout(t); code === 0 ? ok() : fehler(new Error(`${befehl} ${code}: ${err.slice(-300)}`)); });
  });
}

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Auftrag prüfen ----------
function pruefeAuftrag(id, basis = AUSGANG, name = "auftrag.json") {
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(id)) throw new Error("Ordnername ungültig (nur a-z, 0-9, -, max. 48)");
  const datei = join(basis, id, name);
  const roh = readFileSync(datei);
  const a = JSON.parse(roh.toString("utf8"));
  const typ = a.typ;
  if (!["bild", "karussell", "reel"].includes(typ)) throw new Error("typ muss bild, karussell oder reel sein");
  const caption = String(a.caption ?? "");
  if (caption.length > 2200) throw new Error("Caption länger als 2200 Zeichen");
  if ((caption.match(/#/g) || []).length > 30) throw new Error("Mehr als 30 Hashtags");
  if (!Array.isArray(a.medien) || !a.medien.length) throw new Error("medien fehlt");
  const bilderEcht = realpathSync(BILDER);
  const medien = a.medien.map((m) => {
    const p = realpathSync(join(IG, String(m)));
    if (!innerhalb(p, bilderEcht)) throw new Error(`Datei liegt nicht unter bilder/: ${m}`);
    if (!statSync(p).isFile()) throw new Error(`Keine Datei: ${m}`);
    return p;
  });
  const endung = (p) => extname(p).toLowerCase();
  if (typ === "bild" && (medien.length !== 1 || ![".png", ".jpg", ".jpeg"].includes(endung(medien[0]))))
    throw new Error("bild: genau eine PNG/JPG-Datei");
  if (typ === "karussell" && (medien.length < 2 || medien.length > 10 || medien.some((p) => ![".png", ".jpg", ".jpeg"].includes(endung(p)))))
    throw new Error("karussell: 2 bis 10 PNG/JPG-Dateien");
  if (typ === "reel") {
    if (medien.length !== 1 || ![".mp4", ".mov"].includes(endung(medien[0]))) throw new Error("reel: genau eine MP4/MOV-Datei");
    if (statSync(medien[0]).size > 300 * 1024 * 1024) throw new Error("reel: größer als 300 MB");
  }
  const h = createHash("sha256").update(roh);
  for (const p of medien) h.update(readFileSync(p));
  return { typ, caption, medien, archiv: a.archiv ? String(a.archiv) : "", test: a.test === true,
    ohneBilder: a.ohne_bilder === true, knopf: a.knopf !== false, abdruck: h.digest("hex") };
}

// ---------- Vorschau ----------
async function sendeAlbum(t, dateien) {
  const form = new FormData();
  form.append("chat_id", String(CHAT_ID));
  form.append("message_thread_id", String(t.thread_id));
  form.append("disable_notification", String(ruhezeit()));
  const media = dateien.map((p, i) => ({ type: "photo", media: `attach://f${i}` }));
  form.append("media", JSON.stringify(media));
  dateien.forEach((p, i) => form.append(`f${i}`, new Blob([readFileSync(p)]), basename(p)));
  const r = await (await fetch(`https://api.telegram.org/bot${ENV.TELEGRAM_TOKEN}/sendMediaGroup`, { method: "POST", body: form })).json();
  if (!r.ok) throw new Error(`sendMediaGroup: ${r.description}`);
}

async function vorschauBilder(a) {
  // Telegram-Fotos: max. 10 MB → größere werden ausgelassen
  return a.medien.filter((p) => statSync(p).size < 9 * 1024 * 1024);
}

// Reel als ganzes Video (seit 10.12.2026, vorher nur ein Standbild). Bots dürfen max. 50 MB hochladen:
// größere Videos werden für die Vorschau auf 720p verkleinert (das Original bleibt unverändert).
const VIDEO_MAX = 49 * 1024 * 1024;
async function vorschauVideo(a, tmp) {
  if (statSync(a.medien[0]).size <= VIDEO_MAX) return a.medien[0];
  const klein = join(tmp, "reel-vorschau.mp4");
  await lauf("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-i", a.medien[0], "-vf", "scale=-2:'min(1280,ih)'",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", klein]);
  if (statSync(klein).size > VIDEO_MAX) throw new Error("Reel auch verkleinert größer als 50 MB");
  return klein;
}

async function sendeVideo(t, pfad) {
  const form = new FormData();
  form.append("chat_id", String(CHAT_ID));
  form.append("message_thread_id", String(t.thread_id));
  form.append("disable_notification", String(ruhezeit()));
  form.append("supports_streaming", "true");
  form.append("video", new Blob([readFileSync(pfad)], { type: "video/mp4" }), basename(pfad).replace(/\.mov$/i, ".mp4"));
  const r = await (await fetch(`https://api.telegram.org/bot${ENV.TELEGRAM_TOKEN}/sendVideo`, { method: "POST", body: form })).json();
  if (!r.ok) throw new Error(`sendVideo: ${r.description}`);
}

async function zeigeMedien(t, a, id) {
    const tmp = join(STATE, "ig-tmp", "vorschau-" + id);
    mkdirSync(tmp, { recursive: true });
    try {
      if (a.typ === "reel") {
        await sendeVideo(t, await vorschauVideo(a, tmp));
        return;
      }
      const bilder = await vorschauBilder(a);
      if (bilder.length > 1) await sendeAlbum(t, bilder);
      else if (bilder.length === 1) {
        const form = new FormData();
        form.append("chat_id", String(CHAT_ID));
        form.append("message_thread_id", String(t.thread_id));
        form.append("disable_notification", String(ruhezeit()));
        form.append("photo", new Blob([readFileSync(bilder[0])]), basename(bilder[0]));
        const r = await (await fetch(`https://api.telegram.org/bot${ENV.TELEGRAM_TOKEN}/sendPhoto`, { method: "POST", body: form })).json();
        if (!r.ok) throw new Error(`sendPhoto: ${r.description}`);
      }
    } catch (e) {
      log("Vorschau-Medien", e.message);
      await sende(t, `❗ Vorschau-Medien konnten nicht gesendet werden: ${e.message}`).catch(() => {});
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
}

export async function pruefeInstagramAusgang() {
  if (!existsSync(AUSGANG)) return;
  const zustand = lade(ZUSTAND, {});
  const t = topic("instagram");
  for (const id of readdirSync(AUSGANG).sort()) {
    if (!existsSync(join(AUSGANG, id, "auftrag.json"))) continue;
    const z = zustand[id];
    if (z && z.status !== "wartet") continue;
    let a;
    try {
      a = pruefeAuftrag(id);
    } catch (e) {
      if (z?.fehlerText === e.message) continue;
      zustand[id] = { status: "wartet", fehlerText: e.message };
      speichere(ZUSTAND, zustand);
      await sende(t, `❗ Auftrag ausgang/${id} ist ungültig: ${e.message}`, { laut: true });
      continue;
    }
    if (z?.abdruck === a.abdruck) continue; // Vorschau für genau diese Fassung ist schon da
    if (!a.ohneBilder) await zeigeMedien(t, a, id);
    const art = { bild: "Bild", karussell: `Karussell (${a.medien.length} Slides)`, reel: "Reel" }[a.typ];
    const kopf = a.test
      ? `🧪 TEST für ${art} – wird NICHT veröffentlicht (prüft nur, ob Instagram die Dateien abholen kann).`
      : `📤 Bereit zum Veröffentlichen auf Instagram: ${art}`;
    const text = `${kopf}\n\nCaption:\n${a.caption || "(leer)"}\n\nausgang/${id}`;
    await sende(t, text, {
      laut: true,
      extra: { reply_markup: { inline_keyboard: [[
        { text: a.test ? "✅ Test starten" : "✅ Veröffentlichen", callback_data: `ig:ja:${id}` },
        { text: "❌ Nein", callback_data: `ig:nein:${id}` },
      ]] } },
    });
    zustand[id] = { status: "wartet", abdruck: a.abdruck, zeit: new Date().toISOString() };
    speichere(ZUSTAND, zustand);
    log("Vorschau gesendet", id);
  }
}

// ---------- Vorschau zum Ansehen (seit 08.12.2026) ----------
// Das Instagram-Topic legt am Ende einer Besprechung <Ordner>/vorschau/<id>/vorschau.json ab (gleiches Format
// wie auftrag.json). Der Bot zeigt Medien + Caption. Mit "knopf": true (Standard) kommt „📤 К публикации“: Der Knopf
// legt ausgang/<id>/auftrag.json an (ohne Bilder noch einmal zu schicken) → dort folgt das normale ✅ Veröffentlichen.
// "knopf": false = nur ansehen (z. B. Zwischenstand).
const VORSCHAU = join(IG, "vorschau");
const VORSCHAU_ZUSTAND = "instagram-vorschau.json";

export async function pruefeInstagramVorschau() {
  if (!existsSync(VORSCHAU)) return;
  const zustand = lade(VORSCHAU_ZUSTAND, {});
  const t = topic("instagram");
  for (const id of readdirSync(VORSCHAU).sort()) {
    if (!existsSync(join(VORSCHAU, id, "vorschau.json"))) continue;
    let a;
    try {
      a = pruefeAuftrag(id, VORSCHAU, "vorschau.json");
    } catch (e) {
      if (zustand[id]?.fehlerText === e.message) continue;
      zustand[id] = { fehlerText: e.message };
      speichere(VORSCHAU_ZUSTAND, zustand);
      await sende(t, `❗ vorschau/${id} ist ungültig: ${e.message}`, { laut: true });
      continue;
    }
    if (zustand[id]?.abdruck === a.abdruck) continue;
    await zeigeMedien(t, a, id);
    const art = { bild: "Bild", karussell: `Karussell (${a.medien.length} Slides)`, reel: "Reel" }[a.typ];
    await sende(t, `👀 Vorschau: ${art}\n\nCaption:\n${a.caption || "(leer)"}`, {
      laut: true,
      extra: a.knopf ? { reply_markup: { inline_keyboard: [[{ text: "📤 К публикации", callback_data: `igv:pub:${id}` }]] } } : {},
    });
    zustand[id] = { abdruck: a.abdruck, zeit: new Date().toISOString() };
    speichere(VORSCHAU_ZUSTAND, zustand);
    log("Ansicht gesendet", id);
  }
}

export async function instagramVorschauKnopf(cb) {
  const id = String(cb.data).split(":")[2] || "";
  let a;
  try { a = pruefeAuftrag(id, VORSCHAU, "vorschau.json"); } catch (e) { return "Vorschau nicht mehr gültig"; }
  const z = lade(VORSCHAU_ZUSTAND, {})[id];
  if (z?.abdruck !== a.abdruck) return "Es gibt schon eine neuere Vorschau";
  const roh = JSON.parse(readFileSync(join(VORSCHAU, id, "vorschau.json"), "utf8"));
  delete roh.knopf;
  mkdirSync(join(AUSGANG, id), { recursive: true });
  writeFileSync(join(AUSGANG, id, "auftrag.json"), JSON.stringify({ ...roh, test: false, ohne_bilder: true }, null, 2) + "\n");
  const ausgang = lade(ZUSTAND, {});
  if (ausgang[id] && ausgang[id].status !== "wartet") { delete ausgang[id]; speichere(ZUSTAND, ausgang); }
  await api_entferneKnoepfe(cb);
  pruefeInstagramAusgang().catch((e) => log("Ausgang", e.message));
  return "Gleich kommt ✅ Veröffentlichen";
}

// ---------- Veröffentlichen ----------
async function graph(pfad, felder, token, methode = "POST") {
  const url = methode === "GET" ? `${GRAPH}/${pfad}?${new URLSearchParams({ ...felder, access_token: token })}` : `${GRAPH}/${pfad}`;
  const antwort = await fetch(url, methode === "GET" ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...felder, access_token: token }),
  });
  const json = await antwort.json().catch(() => ({}));
  if (!antwort.ok || json.error) throw new Error(`Graph ${pfad.split("/").pop()}: ${json.error?.message || antwort.status}${json.error?.error_user_msg ? " – " + json.error.error_user_msg : ""}`);
  return json;
}

async function warteFertig(id, token, maxMin) {
  const ende = Date.now() + maxMin * 60000;
  for (;;) {
    const s = await graph(id, { fields: "status_code,status" }, token, "GET");
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Container ${s.status_code}: ${s.status || ""}`);
    if (Date.now() > ende) throw new Error("Container wurde nicht rechtzeitig fertig");
    await warte(10000);
  }
}

function starteServer(ordner, dateien) {
  return new Promise((ok) => {
    const server = createServer((req, res) => {
      const name = decodeURIComponent((req.url || "/").split("?")[0].slice(1));
      if (!dateien.has(name) || (req.method !== "GET" && req.method !== "HEAD")) { res.writeHead(404); res.end(); return; }
      const p = join(ordner, name);
      const typ = name.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
      res.writeHead(200, { "Content-Type": typ, "Content-Length": statSync(p).size });
      if (req.method === "HEAD") { res.end(); return; }
      res.end(readFileSync(p));
    });
    server.listen(0, "127.0.0.1", () => ok(server));
  });
}

function starteTunnel(port) {
  return new Promise((ok, fehler) => {
    const p = spawn(CLOUDFLARED, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], { stdio: ["ignore", "pipe", "pipe"] });
    let puffer = "";
    const t = setTimeout(() => { p.kill(); fehler(new Error("Tunnel startet nicht (60 s)")); }, 60000);
    const lies = (d) => {
      puffer += d;
      const m = puffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) { clearTimeout(t); ok({ prozess: p, url: m[0] }); }
    };
    p.stdout.on("data", lies);
    p.stderr.on("data", lies);
    p.on("close", (code) => { clearTimeout(t); fehler(new Error(`cloudflared beendet (${code})`)); });
  });
}

async function warteErreichbar(url) {
  for (let i = 0; i < 30; i++) {
    try { if ((await fetch(url, { method: "HEAD" })).ok) return; } catch { /* DNS noch nicht da */ }
    await warte(3000);
  }
  throw new Error("Tunnel-URL nicht erreichbar");
}

async function veroeffentlichen(id) {
  const t = topic("instagram");
  const zustand = lade(ZUSTAND, {});
  const z = zustand[id];
  const a = pruefeAuftrag(id);
  if (!z || a.abdruck !== z.abdruck) {
    zustand[id] = { status: "wartet" };
    speichere(ZUSTAND, zustand);
    throw new Error("Auftrag wurde nach der Vorschau geändert – neue Vorschau kommt gleich, bitte dort bestätigen");
  }
  const { token, nutzer } = geheimnisse();
  const tmp = join(STATE, "ig-tmp", randomBytes(8).toString("hex"));
  mkdirSync(tmp, { recursive: true });
  let server = null, tunnel = null;
  try {
    // Dateien vorbereiten: JPEG (max. 1080 breit, sRGB) bzw. MP4 mit moov vorne; zufällige Namen
    const namen = [];
    for (const p of a.medien) {
      const zufall = randomBytes(12).toString("hex");
      if (a.typ === "reel") {
        const n = zufall + ".mp4";
        await lauf("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-i", p, "-c", "copy", "-movflags", "+faststart", join(tmp, n)]);
        namen.push(n);
      } else {
        const n = zufall + ".jpg";
        await lauf("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-i", p, "-vf", "scale='min(1080,iw)':-2,format=yuvj420p", "-q:v", "2", join(tmp, n)]);
        if (statSync(join(tmp, n)).size > 8 * 1024 * 1024) throw new Error("JPEG größer als 8 MB");
        namen.push(n);
      }
    }
    server = await starteServer(tmp, new Set(namen));
    tunnel = await starteTunnel(server.address().port);
    await warteErreichbar(`${tunnel.url}/${namen[0]}`);
    log("Tunnel bereit", id);

    let container;
    if (a.typ === "bild") {
      container = (await graph(`${nutzer}/media`, { image_url: `${tunnel.url}/${namen[0]}`, caption: a.caption }, token)).id;
      await warteFertig(container, token, 3);
    } else if (a.typ === "karussell") {
      const kinder = [];
      for (const n of namen) {
        const k = (await graph(`${nutzer}/media`, { image_url: `${tunnel.url}/${n}`, is_carousel_item: "true" }, token)).id;
        kinder.push(k);
      }
      for (const k of kinder) await warteFertig(k, token, 3);
      container = (await graph(`${nutzer}/media`, { media_type: "CAROUSEL", children: kinder.join(","), caption: a.caption }, token)).id;
      await warteFertig(container, token, 3);
    } else {
      container = (await graph(`${nutzer}/media`, { media_type: "REELS", video_url: `${tunnel.url}/${namen[0]}`, caption: a.caption, share_to_feed: "true" }, token)).id;
      await warteFertig(container, token, 10);
    }

    if (a.test) {
      zustand[id] = { ...z, status: "test-ok", zeit: new Date().toISOString() };
      speichere(ZUSTAND, zustand);
      writeFileSync(join(AUSGANG, id, "ergebnis.json"), JSON.stringify({ status: "test-ok", zeit: new Date().toISOString() }, null, 2) + "\n");
      await sende(t, "🧪 Test erfolgreich: Instagram konnte die Dateien über den Tunnel abholen. Es wurde NICHTS veröffentlicht.", { laut: true });
      log("Test ok", id);
      return;
    }

    const veroeffentlicht = await graph(`${nutzer}/media_publish`, { creation_id: container }, token);
    let permalink = "";
    try { permalink = (await graph(veroeffentlicht.id, { fields: "permalink" }, token, "GET")).permalink || ""; } catch { /* egal */ }
    const ergebnis = { status: "veroeffentlicht", media_id: veroeffentlicht.id, permalink, zeit: new Date().toISOString() };
    writeFileSync(join(AUSGANG, id, "ergebnis.json"), JSON.stringify(ergebnis, null, 2) + "\n");
    zustand[id] = { ...z, ...ergebnis };
    speichere(ZUSTAND, zustand);
    await sende(t, `✅ Veröffentlicht: ${permalink || "(Link folgt in der App)"}`, { laut: true });
    await ueberblick("instagram", `Instagram-Post veröffentlicht ${permalink}`, { wichtig: true }).catch(() => {});
    log("Veröffentlicht", id, veroeffentlicht.id);
    if (a.archiv) {
      await weitergeben({
        ziel: "instagram",
        auftrag: `Der Post aus ausgang/${id} ist auf Instagram veröffentlicht: ${permalink}. Setze in ${a.archiv} status: gepostet, ` +
          `datum_gepostet: ${new Date().toISOString().slice(0, 10)}, link: ${permalink} und committe (Claude: … gepostet). Antworte in einem Satz.`,
      }, "📤 Veröffentlichung");
    }
  } finally {
    try { tunnel?.prozess.kill(); } catch { /* egal */ }
    try { server?.close(); } catch { /* egal */ }
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------- Knöpfe ig:ja:<id> / ig:nein:<id> ----------
export async function instagramKnopf(cb) {
  const [, was, id] = String(cb.data).split(":");
  const t = topic("instagram");
  const zustand = lade(ZUSTAND, {});
  const z = zustand[id];
  if (!z || z.status !== "wartet") return "Schon erledigt";
  const ohneKnoepfe = () => api_entferneKnoepfe(cb);
  if (was === "nein") {
    zustand[id] = { ...z, status: "abgelehnt" };
    speichere(ZUSTAND, zustand);
    await ohneKnoepfe();
    await sende(t, `❌ Nicht veröffentlicht (ausgang/${id}).`);
    return "Abgelehnt";
  }
  if (laeuft) return "Es läuft schon eine Veröffentlichung";
  laeuft = true;
  zustand[id] = { ...z, status: "laeuft" };
  speichere(ZUSTAND, zustand);
  await ohneKnoepfe();
  veroeffentlichen(id)
    .catch(async (e) => {
      log("Fehler", id, e.message);
      const neu = lade(ZUSTAND, {});
      if (neu[id]?.status === "laeuft") { neu[id] = { ...neu[id], status: "fehler", fehlerText: e.message }; speichere(ZUSTAND, neu); }
      await sende(t, `❗ Veröffentlichung fehlgeschlagen (ausgang/${id}): ${e.message}`, {
        laut: true,
        extra: neu[id]?.status === "fehler" ? { reply_markup: { inline_keyboard: [[{ text: "🔁 Nochmal versuchen", callback_data: `ig:nochmal:${id}` }]] } } : {},
      }).catch(() => {});
    })
    .finally(() => { laeuft = false; });
  return "Läuft …";
}

export async function instagramNochmal(cb) {
  const [, , id] = String(cb.data).split(":");
  const zustand = lade(ZUSTAND, {});
  if (zustand[id]?.status !== "fehler") return "Nicht möglich";
  zustand[id] = { status: "wartet" }; // neue Vorschau mit frischem Fingerabdruck
  speichere(ZUSTAND, zustand);
  await api_entferneKnoepfe(cb);
  return "Neue Vorschau kommt";
}

async function api_entferneKnoepfe(cb) {
  const { api } = await import("./telegram.mjs");
  await api("editMessageReplyMarkup", { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
}

export const _test = { pruefeAuftrag };
