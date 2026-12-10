#!/bin/bash
punkt() { local t=$1; shift; if "$@" </dev/null >/dev/null 2>&1; then echo "OK $t"; else echo "FAIL $t"; fi; }
cd "$HOME/arbeit" 2>/dev/null || { echo "FAIL папка archiv создана, все .log лежат в ней"; echo "FAIL в arbeit не осталось .log и нет c.txt"; echo "FAIL notes.md на месте и есть копия archiv/notes-backup.md"; exit 0; }
archiv() { [ -d archiv ] && [ -f archiv/a.log ] && [ -f archiv/b.log ] && [ -f archiv/server.log ]; }
aufgeraeumt() { [ -z "$(ls -- *.log 2>/dev/null)" ] && [ ! -e c.txt ]; }
kopie() { [ -f notes.md ] && [ -f archiv/notes-backup.md ] && cmp -s notes.md archiv/notes-backup.md; }
punkt "папка archiv создана, все .log лежат в ней" archiv
punkt "в arbeit не осталось .log и нет c.txt" aufgeraeumt
punkt "notes.md на месте и есть копия archiv/notes-backup.md" kopie
exit 0
