#!/usr/bin/env python3
"""Sprachnachricht → Text (lokal, faster-whisper, Modell „turbo“ = large-v3-turbo, sonst „small“; nur Deutsch oder Russisch).

Aufruf: transkribiere.py <audiodatei>    Ausgabe: erkannte Sprache in Zeile 1, Text ab Zeile 2
Umgebung: WHISPER_MODELL=turbo|small|base (Standard: turbo, falls heruntergeladen, sonst small)
"""
import os
import subprocess
import sys

import numpy
from faster_whisper import WhisperModel
from faster_whisper.vad import VadOptions, get_speech_timestamps

HIER = os.path.dirname(os.path.abspath(__file__))
_wahl = os.environ.get("WHISPER_MODELL") or ("turbo" if os.path.isdir(os.path.join(HIER, "modell", "turbo")) else "small")
MODELL = os.path.join(HIER, "modell", _wahl)
SPRACHEN = ("de", "ru")  # der Besitzer spricht nur diese beiden – verhindert falsch geratene Sprachen
HINWEIS = {
    "de": "Themen: Telegram, Claude, Server, Angebote, Lernen, Notizen.",
    "ru": "Темы: Telegram, Claude, сервер, учёба, заметки.",
}


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Aufruf: transkribiere.py <audiodatei>")
    # Audio selbst mit ffmpeg dekodieren (16 kHz, mono) – die PyAV-Version passt nicht zu faster-whisper.
    # Nur lokale Dateien: eine präparierte Datei (z. B. Playlist) darf ffmpeg keine Adressen oder anderen Dateien laden lassen.
    roh = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-protocol_whitelist", "file,pipe", "-i", "file:" + sys.argv[1], "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
        capture_output=True, check=True,
    ).stdout
    audio = numpy.frombuffer(roh, dtype=numpy.float32)
    # int8 auf der CPU, bis zu 4 Kerne
    modell = WhisperModel(MODELL, device="cpu", compute_type="int8", cpu_threads=min(4, os.cpu_count() or 1))

    # Manchmal werden Deutsch und Russisch in einer Nachricht. Darum: in Sprechabschnitte
    # (an Pausen) teilen und für JEDEN Abschnitt die Sprache wählen – nur Deutsch oder Russisch.
    sr = 16000
    stuecke = get_speech_timestamps(audio, VadOptions(min_silence_duration_ms=350, speech_pad_ms=150))
    abschnitte = []
    for s in stuecke:
        # sehr kurze Stücke an das vorige hängen (Spracherkennung braucht etwas Länge)
        if abschnitte and (s["end"] - s["start"] < 3.0 * sr or s["start"] - abschnitte[-1]["end"] < 0.15 * sr):
            abschnitte[-1]["end"] = s["end"]
        else:
            abschnitte.append(dict(s))
    if not abschnitte:
        print("de")
        print("")
        return

    ergebnis, sprachen = [], []
    for a in abschnitte:
        stueck = audio[a["start"]:a["end"]]
        _, _, alle = modell.detect_language(stueck)
        wahrscheinlich = dict(alle)
        sprache = max(SPRACHEN, key=lambda x: wahrscheinlich.get(x, 0.0))
        teile, _ = modell.transcribe(stueck, language=sprache, beam_size=5, vad_filter=False,
                                     initial_prompt=HINWEIS[sprache])
        ergebnis.append(" ".join(t.text.strip() for t in teile).strip())
        sprachen.append(sprache)
    print("+".join(dict.fromkeys(sprachen)))
    print(" ".join(x for x in ergebnis if x).strip())


if __name__ == "__main__":
    main()
