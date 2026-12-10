#!/bin/bash
# git ohne Hooks/fsmonitor aus dem (vom Benutzer änderbaren) Repo ausführen
git() { command git -c core.fsmonitor= -c core.hooksPath=/dev/null "$@"; }
cd "$HOME/blog" 2>/dev/null || { echo "FAIL ветка feature/kontakt существует"; echo "FAIL в ней закоммичен файл kontakt.md"; echo "FAIL main не изменилась"; exit 0; }
punkt() { local t=$1; shift; if "$@" </dev/null >/dev/null 2>&1; then echo "OK $t"; else echo "FAIL $t"; fi; }
ast() { git rev-parse --verify -q refs/heads/feature/kontakt; }
datei() { ast && git cat-file -e feature/kontakt:kontakt.md && ! git cat-file -e main:kontakt.md; }
main_gleich() { [ -n "$LERN_START" ] && [ "$(git rev-parse main)" = "$LERN_START" ]; }
punkt "ветка feature/kontakt существует" ast
punkt "в ней закоммичен файл kontakt.md" datei
punkt "main не изменилась" main_gleich
exit 0
