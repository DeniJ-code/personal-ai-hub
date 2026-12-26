#!/bin/bash
# Szenario: feature/footer zweigt vor zwei neueren main-Commits ab (Änderungen an verschiedenen Dateien)
set -e
cd "$HOME"
git config --global user.name lernen
git config --global user.email lernen@sandbox.local
git config --global init.defaultBranch main
git config --global core.editor nano
rm -rf notes
mkdir notes
cd notes
git init -q -b main
printf '# notes\n' > README.md
git add README.md
git commit -q -m "Start"
git checkout -q -b feature/footer
printf 'Footer\n' > footer.md
git add footer.md
git commit -q -m "Add footer"
git checkout -q main
printf 'Eins\n' > eins.md
git add eins.md
git commit -q -m "Add eins"
printf 'Zwei\n' > zwei.md
git add zwei.md
git commit -q -m "Add zwei"
