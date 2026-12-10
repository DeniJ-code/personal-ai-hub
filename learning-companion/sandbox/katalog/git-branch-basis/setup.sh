#!/bin/bash
# Szenario: kleines Repo mit zwei Commits auf main
set -e
cd "$HOME"
git config --global user.name lernen
git config --global user.email lernen@sandbox.local
git config --global init.defaultBranch main
git config --global core.editor nano
rm -rf blog
mkdir blog
cd blog
git init -q -b main
printf '# blog\n' > README.md
git add README.md
git commit -q -m "Start"
printf 'Erster Beitrag\n' > beitrag1.md
git add beitrag1.md
git commit -q -m "Beitrag 1"
