#!/usr/bin/env sh
# Zet een back-up terug. LET OP: alles wat na die back-up is gebeurd gaat verloren.
#   sh deploy/herstel.sh backups/planner-20261116-0315.sql.gz
# De planner staat tijdens het terugzetten even stil. Oefen dit een keer voor de proef begint.
set -eu
BESTAND="${1:?Geef het back-upbestand op, bv. backups/planner-20261116-0315.sql.gz}"
[ -f "$BESTAND" ] || { echo "Bestand niet gevonden: $BESTAND" >&2; exit 1; }
printf 'Back-up %s terugzetten en de huidige gegevens overschrijven? Typ ja: ' "$BESTAND"
read -r ANTWOORD
[ "$ANTWOORD" = "ja" ] || { echo "Afgebroken."; exit 1; }
# De huidige stand eerst apart bewaren (eigen naam, valt buiten het opruimen van de dagelijkse back-ups).
VOORVOEGSEL=voor-herstel sh deploy/backup.sh || echo "Let op: er kon vooraf geen back-up van de huidige stand worden gemaakt."
docker compose stop planner
gunzip -c "$BESTAND" | docker compose exec -T db psql -U planner -v ON_ERROR_STOP=1 -q planner
docker compose start planner
# Bijlagen van dezelfde back-up terugzetten, als ze er zijn. Bestaande bestanden met dezelfde naam worden overschreven;
# bijlagen van na de back-up blijven staan (de database kent ze niet meer, ze kosten alleen ruimte).
BIJLAGEN="${BESTAND%.sql.gz}.bijlagen.tar.gz"
if [ -f "$BIJLAGEN" ]; then
  docker compose exec -T planner tar -xzf - -C /app < "$BIJLAGEN" && echo "Bijlagen teruggezet uit $BIJLAGEN."
else
  echo "Let op: geen bijlagen bij deze back-up gevonden ($BIJLAGEN); foto's bij aanvragen kunnen ontbreken."
fi
echo "Teruggezet. Controleer het planbord en de Systeem-pagina."
