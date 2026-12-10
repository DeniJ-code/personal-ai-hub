#!/usr/bin/env bash
# Lädt Beispielseiten aller Quellen (auch inaktive) als Testdaten nach test/fixtures/.
# Einmal im Terminal ausführen: lädt echte Beispielseiten für die Parser-Tests (nicht im Repo).
# Höflich: wenige Seiten, eigener User-Agent, 2 s Pause zwischen Abrufen.
cd "$(dirname "$0")/.." || exit 1

UA="Mozilla/5.0 (compatible; lead-radar/1.0; private Nutzung)"
ZIEL="test/fixtures"
mkdir -p "$ZIEL"

holen() { # holen <url> <datei>
  if curl -sS -L --fail --max-time 30 -A "$UA" -o "$ZIEL/$2" "$1"; then
    echo "OK    $2"
  else
    echo "WARNUNG: Abruf fehlgeschlagen: $1" >&2
    rm -f "$ZIEL/$2"
  fi
  sleep 2
}

# Quellen aus config/quellen.json: Zeilen "<quelle> <n> <url>"
while read -r quelle n url; do
  holen "$url" "$quelle-$n.html"
done < <(node -e '
  const q = JSON.parse(require("node:fs").readFileSync("config/quellen.json", "utf8"));
  for (const [name, c] of Object.entries(q))
    c.urls.forEach((u, i) => console.log(name, i + 1, u));
')

# willhaben: robots.txt und Nutzungsbedingungen
holen "https://www.willhaben.at/robots.txt" "willhaben-robots.txt"
holen "https://www.willhaben.at/iad/agb" "willhaben-agb.html"

ls -la "$ZIEL"
