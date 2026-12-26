#!/bin/bash
# Szenario: zwei Branches ändern dieselbe Zeile (Merge-Konflikt beim Zusammenführen)
set -e
cd "$HOME"
git config --global user.name lernen
git config --global user.email lernen@sandbox.local
git config --global init.defaultBranch main
git config --global core.editor nano
rm -rf shop
mkdir shop
cd shop
git init -q -b main
printf '# shop\nPreis: 5 EUR\n' > README.md
git add README.md
git commit -q -m "Erste Version"
git checkout -q -b feature/preise
printf '# shop\nPreis Pro: 19 EUR\n' > README.md
git commit -q -am "Preis Pro"
git checkout -q main
printf '# shop\nPreis Basic: 9 EUR\n' > README.md
git commit -q -am "Preis Basic"
