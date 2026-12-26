#!/bin/bash
# Szenario: kleine Zugriffsdatei "IP METHODE PFAD STATUS"
set -e
cd "$HOME"
rm -rf daten ergebnis.txt top-ip.txt fehler-pfade.txt
mkdir daten
cat > daten/zugriffe.log <<'DATEN'
10.0.0.5 GET /index.html 200
10.0.0.7 GET /alt.html 404
10.0.0.5 GET /preise.html 200
10.0.0.9 POST /login 302
10.0.0.5 GET /fehlt.css 404
10.0.0.7 GET /alt.html 404
10.0.0.5 GET /kontakt.html 200
10.0.0.9 GET /admin 403
10.0.0.5 GET /app.js 200
10.0.0.7 GET /bild.png 404
10.0.0.9 GET /index.html 200
10.0.0.5 GET /fehlt.css 404
DATEN
