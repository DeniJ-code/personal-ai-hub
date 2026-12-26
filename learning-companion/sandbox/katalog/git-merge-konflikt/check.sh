#!/bin/bash
# git ohne Hooks/fsmonitor aus dem (vom Benutzer änderbaren) Repo ausführen
git() { command git -c core.fsmonitor= -c core.hooksPath=/dev/null "$@"; }
# Prüft das Ergebnis; eine Zeile je Punkt: "OK <Text>" oder "FAIL <Text>"
cd "$HOME/shop" 2>/dev/null || { echo "FAIL ветка feature/preise слита"; echo "FAIL в README нет маркеров конфликта"; echo "FAIL обе цены на месте"; exit 0; }
punkt() { local t=$1; shift; if "$@" </dev/null >/dev/null 2>&1; then echo "OK $t"; else echo "FAIL $t"; fi; }
gemerged() { git merge-base --is-ancestor feature/preise main && [ -z "$(git ls-files -u)" ] && [ ! -f .git/MERGE_HEAD ]; }
ohne_marker() { gemerged && ! grep -qE '^(<<<<<<<|=======|>>>>>>>)' README.md; }
beide_preise() { gemerged && grep -q 'Basic: 9' README.md && grep -q 'Pro: 19' README.md; }
punkt "ветка feature/preise слита" gemerged
punkt "в README нет маркеров конфликта" ohne_marker
punkt "обе цены на месте" beide_preise
exit 0
