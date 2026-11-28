#!/usr/bin/env sh
# Eenmalig (en daarna af en toe, voor een verse kaart): Nederland downloaden en voorbereiden voor OSRM.
# Draaien vanuit de hoofdmap:  sh deploy/osrm-voorbereiden.sh
# Vraagt ruwweg een kwartier, enkele GB werkgeheugen en enkele GB schijfruimte.
set -eu
MAP="$(cd "$(dirname "$0")" && pwd)/osrm-data"
IMG=ghcr.io/project-osrm/osrm-backend
mkdir -p "$MAP"
if [ ! -f "$MAP/netherlands-latest.osm.pbf" ]; then
  echo "Kaart van Nederland downloaden (Geofabrik)..."
  curl -fL -o "$MAP/netherlands-latest.osm.pbf" https://download.geofabrik.de/europe/netherlands-latest.osm.pbf
fi
docker run --rm -t -v "$MAP:/data" "$IMG" osrm-extract -p /opt/car.lua /data/netherlands-latest.osm.pbf
docker run --rm -t -v "$MAP:/data" "$IMG" osrm-partition /data/netherlands-latest.osrm
docker run --rm -t -v "$MAP:/data" "$IMG" osrm-customize /data/netherlands-latest.osrm
echo "Klaar. Zet OSRM_URL=http://osrm:5000 in .env en start met: docker compose --profile osrm up -d"
