#!/usr/bin/env python3
"""Dauerhafter Sprach-Worker: lädt das Whisper-Modell EINMAL und erkennt Aufträge zeilenweise.

Aufruf:  worker.py --modell <Ordner>        (Python mit faster-whisper, Pfade kommen aus der Config)
         worker.py --selbsttest             (nur das JSON-Protokoll, ohne Modell)
stdin:   eine JSON-Zeile je Auftrag   {"id": 1, "datei": "/pfad/aufnahme.webm", "sprache": "de"|"ru"|null}
stdout:  eine JSON-Zeile je Antwort   {"id": 1, "text": "...", "sprache": "de"}  oder  {"id": 1, "fehler": "..."}
Nur Deutsch oder Russisch (Sprache wird pro Aufnahme erkannt; ist "sprache" gesetzt, gilt sie fest).
"""
import json
import subprocess
import sys

SPRACHEN = ("de", "ru")
# Neutrale Fachwörter als Hinweis (ändert nur die Schreibweise, nicht die Sprache)
HINWEIS = "Claude, Git, GitHub, Docker, Kubernetes, Linux, YAML, API, Java, Go, Python, SQL."


def antwort(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def verarbeite_zeile(zeile, erkenne):
    """Eine Eingabezeile -> Antwort-Dict (nie eine Ausnahme)."""
    auftrag_id = None
    try:
        auftrag = json.loads(zeile)
        if not isinstance(auftrag, dict):
            raise ValueError("Auftrag ist kein Objekt")
        auftrag_id = auftrag.get("id")
        datei = auftrag.get("datei")
        if not isinstance(datei, str) or not datei:
            raise ValueError("datei fehlt")
        sprache = auftrag.get("sprache")
        if sprache not in SPRACHEN:
            sprache = None
        text, erkannt = erkenne(datei, sprache)
        return {"id": auftrag_id, "text": text, "sprache": erkannt}
    except Exception as e:  # noqa: BLE001 - jeder Fehler wird als Antwort gemeldet
        return {"id": auftrag_id, "fehler": str(e)[:300] or e.__class__.__name__}


def schleife(erkenne, eingabe=None):
    for zeile in (eingabe if eingabe is not None else sys.stdin):
        zeile = zeile.strip()
        if zeile:
            antwort(verarbeite_zeile(zeile, erkenne))


def mit_sprachwahl(sprache, lauf):
    """lauf(sprache|None) -> (text, info). Gesetzte Sprache gilt fest; sonst erkennt der erste Durchlauf
    nebenbei (kein eigener detect_language-Durchlauf). Außerhalb de/ru: einmal mit der wahrscheinlicheren wiederholen."""
    if sprache in SPRACHEN:
        return lauf(sprache)[0], sprache
    text, info = lauf(None)
    if info.language in SPRACHEN:
        return text, info.language
    w = dict(getattr(info, "all_language_probs", None) or [])
    wahl = max(SPRACHEN, key=lambda x: w.get(x, 0.0)) if w else "de"
    return lauf(wahl)[0], wahl


def ffmpeg_befehl(datei):
    """ffmpeg-Aufruf zum Dekodieren (16 kHz, mono, Rohdaten auf stdout).
    Der Inhalt der Datei kommt vom Browser. Nur das Protokoll "file" ist erlaubt: eine präparierte Datei
    (Playlist, SDP, DASH-Manifest) darf ffmpeg keine Netzadressen und keine data:/crypto:-Quellen öffnen lassen.
    Die Option steht vor -i und gilt damit nur für die Eingabe; die Ausgabe auf stdout braucht sie nicht."""
    return ["ffmpeg", "-nostdin", "-loglevel", "error", "-protocol_whitelist", "file",
            "-i", "file:" + datei, "-f", "f32le", "-ac", "1", "-ar", "16000", "-"]


def baue_modell_erkenner(modell_pfad):
    import numpy
    from faster_whisper import WhisperModel

    # int8 auf der CPU, 4 Kerne – wie transkribiere.py der Telegram-Zentrale
    modell = WhisperModel(modell_pfad, device="cpu", compute_type="int8", cpu_threads=4)

    def erkenne(datei, sprache):
        # Audio selbst mit ffmpeg dekodieren (16 kHz, mono)
        roh = subprocess.run(ffmpeg_befehl(datei), capture_output=True, check=True).stdout
        audio = numpy.frombuffer(roh, dtype=numpy.float32)
        if audio.size < 1600:  # unter 0,1 s
            return "", sprache or "de"
        def lauf(sprache_):
            teile, info = modell.transcribe(
                audio, language=sprache_, beam_size=5, vad_filter=True, condition_on_previous_text=False,
                without_timestamps=True, initial_prompt=HINWEIS,
            )
            return " ".join(t.text.strip() for t in teile).strip(), info

        return mit_sprachwahl(sprache, lauf)

    return erkenne


def selbsttest():
    """Protokolltest ohne Modell: gültiger Auftrag, ungültiges JSON, fehlende Datei, Fehler im Erkenner."""
    def falsch(datei, sprache):
        if datei == "boom":
            raise RuntimeError("kaputt")
        return "text:" + datei, sprache or "de"

    r = verarbeite_zeile('{"id": 1, "datei": "a.webm"}', falsch)
    assert r == {"id": 1, "text": "text:a.webm", "sprache": "de"}, r
    r = verarbeite_zeile('{"id": 2, "datei": "b.webm", "sprache": "ru"}', falsch)
    assert r["sprache"] == "ru", r
    r = verarbeite_zeile('{"id": 3, "datei": "b.webm", "sprache": "fr"}', falsch)
    assert r["sprache"] == "de", r  # unbekannte Sprache wird ignoriert
    r = verarbeite_zeile("kein json", falsch)
    assert r["id"] is None and "fehler" in r, r
    r = verarbeite_zeile('{"id": 4}', falsch)
    assert r["id"] == 4 and "fehler" in r, r
    r = verarbeite_zeile('{"id": 5, "datei": "boom"}', falsch)
    assert r == {"id": 5, "fehler": "kaputt"}, r
    # Sprachwahl: gesetzt -> ein Durchlauf; erkannt de/ru -> ein Durchlauf; sonst Wiederholung mit der besseren
    class Info:
        def __init__(self, sprache, probs=None):
            self.language, self.all_language_probs = sprache, probs

    aufrufe = []

    def fake(info):
        def lauf(sp):
            aufrufe.append(sp)
            return "t-" + str(sp), info
        return lauf

    assert mit_sprachwahl("ru", fake(Info("de"))) == ("t-ru", "ru") and aufrufe == ["ru"]
    aufrufe.clear()
    assert mit_sprachwahl(None, fake(Info("ru"))) == ("t-None", "ru") and aufrufe == [None]
    aufrufe.clear()
    assert mit_sprachwahl(None, fake(Info("en", [("de", 0.1), ("ru", 0.3)]))) == ("t-ru", "ru") and aufrufe == [None, "ru"]
    aufrufe.clear()
    assert mit_sprachwahl(None, fake(Info("en"))) == ("t-de", "de") and aufrufe == [None, "de"]
    # ffmpeg: nur lokale Dateien, die Whitelist steht vor der Eingabe, der Pfad kann nie als Option gelesen werden
    b = ffmpeg_befehl("-x.webm")
    assert b[b.index("-protocol_whitelist") + 1] == "file", b
    assert b.index("-protocol_whitelist") < b.index("-i"), b
    assert b[b.index("-i") + 1] == "file:-x.webm", b
    print("selbsttest ok")


def main():
    args = sys.argv[1:]
    if args == ["--selbsttest"]:
        return selbsttest()
    if len(args) != 2 or args[0] != "--modell":
        raise SystemExit("Aufruf: worker.py --modell <Ordner> | --selbsttest")
    # Modell zuerst laden; Fehler beim Laden beenden den Prozess (Node startet beim nächsten Auftrag neu)
    schleife(baue_modell_erkenner(args[1]))


if __name__ == "__main__":
    main()
