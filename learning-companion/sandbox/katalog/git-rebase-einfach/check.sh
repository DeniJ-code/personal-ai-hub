#!/bin/bash
# git ohne Hooks/fsmonitor aus dem (vom Benutzer änderbaren) Repo ausführen
git() { command git -c core.fsmonitor= -c core.hooksPath=/dev/null "$@"; }
cd "$HOME/notes" 2>/dev/null || { echo "FAIL feature/footer содержит все коммиты main"; echo "FAIL история линейная (нет merge-коммитов)"; echo "FAIL коммит «Add footer» сохранён"; exit 0; }
punkt() { local t=$1; shift; if "$@" </dev/null >/dev/null 2>&1; then echo "OK $t"; else echo "FAIL $t"; fi; }
basis() { git merge-base --is-ancestor main feature/footer && [ ! -d .git/rebase-merge ] && [ ! -d .git/rebase-apply ]; }
linear() { basis && [ -z "$(git rev-list --merges --all)" ]; }
commit_da() { [ "$(git log --format=%s main..feature/footer)" = "Add footer" ]; }
punkt "feature/footer содержит все коммиты main" basis
punkt "история линейная (нет merge-коммитов)" linear
punkt "коммит «Add footer» сохранён" commit_da
exit 0
