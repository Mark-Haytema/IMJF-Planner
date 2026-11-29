#!/bin/bash
# Start de planner lokaal, met de inrichting van IkMaakJeFiets en een testdag.
# Dubbelklik in Finder, of draai in een terminal:  bash start-lokaal.command
cd "$(dirname "$0")" || exit 1
C="docker compose -f docker-compose.lokaal.yml"

if ! docker info >/dev/null 2>&1; then
  echo "Docker Desktop starten..."
  open -a Docker 2>/dev/null
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || { echo "Docker reageert niet. Start Docker Desktop en draai dit script opnieuw."; exit 1; }
fi

# Een andere versie in een map ernaast gebruikt dezelfde poorten: eerst stoppen (de gegevens daarvan blijven bewaard).
for OUD in ../imjf-planner*/; do
  OUD="${OUD%/}"
  if [ -f "$OUD/docker-compose.lokaal.yml" ] && [ "$(cd "$OUD" && pwd)" != "$(pwd)" ]; then
    (cd "$OUD" && docker compose -f docker-compose.lokaal.yml down >/dev/null 2>&1) && echo "Andere versie gestopt: $OUD"
  fi
done

echo "Bouwen en starten (de eerste keer duurt dit een paar minuten)..."
$C up -d --build || { echo "Starten is mislukt. Zie de melding hierboven."; exit 1; }

echo -n "Wachten tot de planner antwoordt"
for _ in $(seq 1 60); do
  curl -fs http://localhost:3000/gezond >/dev/null 2>&1 && { OK=1; break; }
  echo -n "."; sleep 2
done
echo
[ "$OK" = "1" ] || { echo "De planner start niet. Laatste regels van de log:"; $C logs planner --tail 30; exit 1; }

$C exec -T planner npm run -s inrichting
$C exec -T planner npm run -s testdag
# Proef "Nieuw binnen": acht verzonnen tickets op het startscherm. Elke start zet de proef terug naar de beginstand.
$C exec -T planner npm run -s proeftickets

echo
echo "Klaar."
echo "  Kantoor:      http://localhost:3000/beheer    (wachtwoord: test, e-mailveld leeg)"
echo "                bovenaan Vandaag staat de proef Nieuw binnen; opnieuw beginnen: $C exec planner npm run -s proeftickets"
echo "  Monteur:      http://localhost:3000/monteur   (Testmonteur, pincode 1111)"
echo "  Testmailbox:  http://localhost:8025"
command -v open >/dev/null 2>&1 && open http://localhost:3000/beheer
