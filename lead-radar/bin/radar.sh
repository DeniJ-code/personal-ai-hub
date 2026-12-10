#!/usr/bin/env bash
# Lead-Radar, täglich per Crontab. Läuft nur bei aktivem Topic 🎯 Leads.
set -euo pipefail
export TZ=Europe/Vienna
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
"$(dirname "$0")/../../telegram-hub/bin/topic-aktiv" leads || exit 0
cd "$(dirname "$0")/.."
mkdir -p daten/log
node bin/radar.mjs >>"daten/log/$(date +%Y-%m).log" 2>&1
