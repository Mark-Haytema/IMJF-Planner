#!/usr/bin/env sh
# Maakt een back-up van de database van de planner (alles: planning, klanten, foto's, instellingen).
# Draaien vanuit de hoofdmap op de server:
#   sh deploy/backup.sh
# Bewaart de laatste 14 back-ups in de map backups/. Zet hem in cron voor een dagelijkse back-up, bv.:
#   15 3 * * *  cd /pad/naar/imjf-planner && sh deploy/backup.sh
# Terugzetten: sh deploy/herstel.sh backups/<bestand>.sql.gz
# Bewaar de back-ups ook buiten deze server (bv. dagelijks kopieren naar een andere plek): een back-up
# op dezelfde schijf helpt niet als de server zelf verloren gaat.
set -eu
mkdir -p backups
# Met seconden in de naam, zodat twee back-ups kort na elkaar elkaar nooit overschrijven.
BESTAND="backups/${VOORVOEGSEL:-planner}-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U planner --clean --if-exists planner | gzip > "$BESTAND.deel"
# Een lege of afgebroken back-up mag een goede niet verdringen.
if [ "$(gunzip -c "$BESTAND.deel" | grep -c 'CREATE TABLE')" -lt 5 ]; then rm -f "$BESTAND.deel"; echo "Back-up MISLUKT: geen tabellen gevonden." >&2; exit 1; fi
mv "$BESTAND.deel" "$BESTAND"
ls -1t backups/planner-*.sql.gz | tail -n +15 | xargs -r rm --
echo "Back-up gemaakt: $BESTAND ($(du -h "$BESTAND" | cut -f1))"
