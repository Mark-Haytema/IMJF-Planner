#!/usr/bin/env sh
# Werkt de planner op de server bij naar de nieuwste versie uit GitHub. Wordt aangeroepen door de GitHub-actie
# "Uitrollen", en kan ook met de hand:  cd /opt/imjf-planner && sh deploy/werkbij.sh
# Volgorde: back-up, nieuwe code ophalen, bouwen en starten, controleren. Lukt de controle niet, dan gaat de
# vorige versie terug en eindigt het script met een fout (de uitrol in GitHub wordt dan rood).
set -eu
# Het script haalt zo zijn eigen nieuwe versie op; daarom draait het vanaf een kopie.
if [ -z "${WERKBIJ_KOPIE:-}" ]; then cp "$0" "/tmp/werkbij.$$.sh"; WERKBIJ_KOPIE=1 exec sh "/tmp/werkbij.$$.sh"; fi
VORIGE="$(git rev-parse HEAD)"
sh deploy/backup.sh || echo "Let op: back-up vooraf mislukt; ik ga door."
git fetch --quiet origin main
git reset --hard --quiet origin/main
NIEUW="$(git rev-parse HEAD)"
[ "$VORIGE" = "$NIEUW" ] && echo "Al de nieuwste versie ($NIEUW)." || echo "Bijwerken van $VORIGE naar $NIEUW"

gezond() {
  for _ in $(seq 1 40); do
    docker compose exec -T planner node -e "fetch('http://localhost:3000/gezond').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null && return 0
    sleep 3
  done
  return 1
}

docker compose up -d --build
if gezond; then
  docker image prune -f >/dev/null 2>&1 || true
  echo "Klaar: versie $(docker compose exec -T planner node -p "require('./package.json').version" 2>/dev/null || echo '?') draait."
  exit 0
fi

echo "De nieuwe versie start niet; ik zet de vorige terug ($VORIGE)." >&2
docker compose logs planner --tail 40 >&2 || true
git reset --hard --quiet "$VORIGE"
docker compose up -d --build
gezond && echo "De vorige versie draait weer." >&2 || echo "LET OP: ook de vorige versie start niet. Kijk op de server." >&2
exit 1
