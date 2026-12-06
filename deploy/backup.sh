#!/usr/bin/env sh
# Maakt een back-up van de database (planning, klanten, aanvragen, instellingen) en van de bijlagen van aanvragen
# (foto's, video's en pdf's uit het volume uploads; die staan niet in de database).
# Draaien vanuit de hoofdmap op de server:
#   sh deploy/backup.sh
# Bewaart de laatste 14 back-ups in de map backups/. Zet hem in cron voor een dagelijkse back-up, bv.:
#   15 3 * * *  cd /pad/naar/imjf-planner && sh deploy/backup.sh
# Terugzetten: sh deploy/herstel.sh backups/<bestand>.sql.gz  (zet ook de bijlagen met dezelfde naam terug, als die er zijn)
# Bewaar de back-ups ook buiten deze server (bv. dagelijks kopieren naar een andere plek): een back-up
# op dezelfde schijf helpt niet als de server zelf verloren gaat.
# .env zit NIET in deze back-up. Bewaar .env (met GEHEIMEN_SLEUTEL) apart: zonder die sleutel zijn de API-sleutels van de
# koppelingen na een herstel niet te lezen en moeten ze opnieuw worden ingevuld (deploy/KOPPELINGEN.md).
set -eu
mkdir -p backups
# Met seconden in de naam, zodat twee back-ups kort na elkaar elkaar nooit overschrijven.
BESTAND="backups/${VOORVOEGSEL:-planner}-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U planner --clean --if-exists planner | gzip > "$BESTAND.deel"
# Een lege of afgebroken back-up mag een goede niet verdringen.
if [ "$(gunzip -c "$BESTAND.deel" | grep -c 'CREATE TABLE')" -lt 5 ]; then rm -f "$BESTAND.deel"; echo "Back-up MISLUKT: geen tabellen gevonden." >&2; exit 1; fi
mv "$BESTAND.deel" "$BESTAND"
# De bijlagen horen bij deze stand van de database: zelfde naam, andere uitgang. Mislukt dit, dan blijft de back-up van
# de database staan en melden we het (bijvoorbeeld als de planner niet draait).
BIJLAGEN="${BESTAND%.sql.gz}.bijlagen.tar.gz"
if docker compose exec -T planner tar -czf - -C /app uploads > "$BIJLAGEN.deel" 2>/dev/null && [ -s "$BIJLAGEN.deel" ]; then
  mv "$BIJLAGEN.deel" "$BIJLAGEN"
else
  rm -f "$BIJLAGEN.deel"; BIJLAGEN=""
  echo "Let op: de bijlagen (uploads) zijn NIET meegenomen; draait de planner?" >&2
fi
ls -1t backups/planner-*.sql.gz | tail -n +15 | xargs -r rm --
ls -1t backups/planner-*.bijlagen.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm --
echo "Back-up gemaakt: $BESTAND ($(du -h "$BESTAND" | cut -f1))${BIJLAGEN:+ en $BIJLAGEN ($(du -h "$BIJLAGEN" | cut -f1))}"
