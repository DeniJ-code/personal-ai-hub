#!/bin/bash
# Szenario: drei Dateien mit falschen Rechten
set -e
cd "$HOME"
rm -rf skripte
mkdir skripte
cd skripte
printf '#!/bin/bash\necho deploy\n' > deploy.sh
printf 'passwort=123\n' > geheim.txt
printf 'Hallo\n' > oeffentlich.txt
chmod 644 deploy.sh
chmod 644 geheim.txt
chmod 600 oeffentlich.txt
