#!/bin/bash
# Szenario: Ordner mit Logdateien und Notizen
set -e
cd "$HOME"
rm -rf arbeit
mkdir arbeit
cd arbeit
printf 'Start ok\n' > a.log
printf 'Fehler 1\n' > b.log
printf 'Ende\n' > server.log
printf 'Temporaer\n' > c.txt
printf '# Notizen\nWichtig\n' > notes.md
