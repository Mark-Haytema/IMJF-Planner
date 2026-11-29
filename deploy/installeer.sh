#!/usr/bin/env bash
# Zet de planner in één keer op een verse Ubuntu-server (22.04 of 24.04).
#
#   1. Pak de zip uit op de server en ga naar de map:   cd imjf-planner
#   2. Draai als root:                                  sudo bash deploy/installeer.sh plan.ikmaakjefiets.nl
#
# Het script installeert Docker, maakt .env met willekeurige geheimen, start alles, zet de inrichting van
# IkMaakJeFiets klaar en plant een nachtelijke back-up. Het domein moet al naar deze server wijzen (A-record),
# anders kan het certificaat niet worden aangevraagd. Opnieuw draaien is veilig: een bestaande .env blijft staan.
#
# Met Cloudflare ervoor (deploy/CLOUDFLARE.md): geef het token van de tunnel mee, dan hoeft het domein niet naar
# deze server te wijzen en start Caddy niet:   sudo TUNNEL_TOKEN='...' bash deploy/installeer.sh plan.ikmaakjefiets.nl
set -euo pipefail

DOMEIN="${1:-}"
[ -n "$DOMEIN" ] || { echo "Gebruik: sudo bash deploy/installeer.sh <domein>, bijvoorbeeld plan.ikmaakjefiets.nl" >&2; exit 1; }
[ -f docker-compose.yml ] || { echo "Draai dit vanuit de map imjf-planner (waar docker-compose.yml staat)." >&2; exit 1; }
geheim() { openssl rand -hex "${1:-24}"; }

# ---- .env: alleen aanmaken als hij er nog niet is ----
if [ -f .env ]; then
  echo "Er staat al een .env; die laat ik ongemoeid."
else
  BEHEER="$(geheim 9)"
  umask 077
  cat > .env <<ENV
DOMEIN=$DOMEIN
DB_WACHTWOORD=$(geheim 18)
ADMIN_PASSWORD=$BEHEER
SESSION_SECRET=$(geheim 32)
PORTAL_API_KEY=$(geheim 24)

# Vul deze zelf in (zie README en deploy/whatsapp-sjablonen.md) en draai daarna: docker compose up -d
SMTP_URL=
MAIL_FROM=IkMaakJeFiets <service@ikmaakjefiets.nl>
PORTAL_WEBHOOK_URL=
PORTAL_WEBHOOK_SECRET=$(geheim 24)
WATI_API_URL=
WATI_TOKEN=
WATI_CHANNEL_NUMBER=
OSRM_URL=
ENV
  if [ -n "${TUNNEL_TOKEN:-}" ]; then
    printf '\n# Cloudflare Tunnel in plaats van Caddy (zie deploy/CLOUDFLARE.md)\nCOMPOSE_FILE=docker-compose.yml:docker-compose.cloudflare.yml\nTUNNEL_TOKEN=%s\n' "$TUNNEL_TOKEN" >> .env
    echo "Cloudflare Tunnel ingesteld; Caddy wordt niet gestart."
  fi
  echo ".env aangemaakt met willekeurige geheimen."
fi
[ "${ALLEEN_ENV:-}" = "1" ] && { echo "Alleen .env gemaakt (ALLEEN_ENV=1)."; exit 0; }

[ "$(id -u)" = "0" ] || { echo "Draai dit als root: sudo bash deploy/installeer.sh $DOMEIN" >&2; exit 1; }

# ---- Docker ----
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "Docker installeren..."
  apt-get update -qq
  apt-get install -y -qq docker.io docker-compose-v2 >/dev/null || {
    echo "Docker installeren via apt lukte niet. Installeer Docker Engine met de compose-plugin volgens docs.docker.com en draai dit script opnieuw." >&2; exit 1; }
  systemctl enable --now docker
fi

# ---- Wijst het domein naar deze server? Alleen een waarschuwing: achter een proxy kan het afwijken. ----
EIGEN="$(curl -fsS -m 5 https://api.ipify.org 2>/dev/null || true)"
DNS="$(getent ahostsv4 "$DOMEIN" 2>/dev/null | awk 'NR==1{print $1}')"
if grep -q '^COMPOSE_FILE=.*cloudflare' .env; then
  echo "Cloudflare Tunnel: het domein hoeft niet naar deze server te wijzen."
elif [ -n "$EIGEN" ] && [ "$EIGEN" != "$DNS" ]; then
  echo "LET OP: $DOMEIN wijst naar '${DNS:-niets}', deze server is $EIGEN. Zonder kloppend A-record komt er geen certificaat."
fi

# ---- Starten ----
echo "Bouwen en starten (de eerste keer duurt dit een paar minuten)..."
docker compose up -d --build
echo -n "Wachten tot de planner antwoordt"
for _ in $(seq 1 60); do
  if docker compose exec -T planner node -e "fetch('http://localhost:3000/gezond').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then OK=1; break; fi
  echo -n "."; sleep 3
done
echo
[ "${OK:-}" = "1" ] || { echo "De planner start niet. Kijk met: docker compose logs planner --tail 50" >&2; exit 1; }

# ---- Inrichting van IkMaakJeFiets (zones, soorten werk, tijdvakken); herhalen is veilig ----
docker compose exec -T planner npm run -s inrichting

# ---- Nachtelijke back-up ----
MAP="$(pwd)"
( crontab -l 2>/dev/null | grep -v "deploy/backup.sh" ; echo "15 3 * * * cd $MAP && sh deploy/backup.sh >> $MAP/backups/backup.log 2>&1" ) | crontab -
mkdir -p backups
echo "Back-up staat elke nacht om 03:15 gepland (map backups/). Kopieer die map ook naar een andere plek."

echo
echo "Klaar. Open https://$DOMEIN/beheer"
if [ -n "${BEHEER:-}" ]; then
  echo "  Algemeen wachtwoord (e-mailveld leeg laten): $BEHEER"
  echo "  Sleutel voor het portaal (PORTAL_API_KEY) staat in .env. Bewaar beide in je wachtwoordkluis."
fi
echo "Volgende stappen staan in LIVEGANG.md."
