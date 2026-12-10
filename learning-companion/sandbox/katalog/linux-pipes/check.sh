#!/bin/bash
punkt() { local t=$1; shift; if "$@" </dev/null >/dev/null 2>&1; then echo "OK $t"; else echo "FAIL $t"; fi; }
cd "$HOME" || exit 0
anzahl() { [ -f ergebnis.txt ] && [ "$(tr -d ' \n' < ergebnis.txt)" = "5" ]; }
topip() { [ -f top-ip.txt ] && [ "$(awk 'NF{l=$NF} END{print l}' top-ip.txt)" = "10.0.0.5" ]; }
pfade() { [ -f fehler-pfade.txt ] && [ "$(cat fehler-pfade.txt)" = "$(printf '/alt.html\n/bild.png\n/fehlt.css')" ]; }
punkt "ergebnis.txt: число строк со статусом 404" anzahl
punkt "top-ip.txt: самый частый IP" topip
punkt "fehler-pfade.txt: уникальные пути с 404, отсортированные" pfade
exit 0
