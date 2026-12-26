#!/bin/bash
punkt() { local t=$1; shift; if "$@" </dev/null >/dev/null 2>&1; then echo "OK $t"; else echo "FAIL $t"; fi; }
cd "$HOME/skripte" 2>/dev/null || { echo "FAIL deploy.sh исполняемый"; echo "FAIL geheim.txt: права 600"; echo "FAIL oeffentlich.txt читают все"; exit 0; }
ausfuehrbar() { [ -f deploy.sh ] && [ -x deploy.sh ]; }
privat() { [ -f geheim.txt ] && [ "$(stat -c %a geheim.txt)" = "600" ]; }
lesbar() { [ -f oeffentlich.txt ] && [ "$(stat -c %A oeffentlich.txt | cut -c8)" = "r" ]; }
punkt "deploy.sh исполняемый" ausfuehrbar
punkt "geheim.txt: права 600" privat
punkt "oeffentlich.txt читают все" lesbar
exit 0
