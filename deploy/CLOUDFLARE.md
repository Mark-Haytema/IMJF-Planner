# Cloudflare voor de planner

## Wat Cloudflare hier doet, en wat niet

De planner draait niet óp Cloudflare. Hij bestaat uit vier onderdelen in Docker, waaronder een PostgreSQL-database die zijn gegevens op schijf bewaart. Bij Cloudflare Containers is de schijf tijdelijk: na slapen of herstarten begint een container met een lege schijf, en een container stopt als er een tijd geen verzoeken komen. Een database kan daar dus niet draaien, en Cloudflare heeft zelf geen PostgreSQL.

Cloudflare komt daarom vóór de planner te staan. De planner zelf draait op één gewone server (zie `CLOUD.md`).

| Onderdeel | Waar |
|---|---|
| Adres `plan.<domein>`, https en certificaat | Cloudflare |
| Afscherming: de server heeft geen open poorten voor het web | Cloudflare Tunnel |
| Planner, database, rekenmotor | de server |

## Wat er nodig is

1. **Een domein in Cloudflare.** Een tunnel kan alleen een adres krijgen onder een domein dat in je Cloudflare-account staat. Twee mogelijkheden:
   - `ikmaakjefiets.nl` naar Cloudflare verhuizen. Dat is gratis en gebeurt door bij de partij waar het domein is geregistreerd de nameservers te wijzigen. Cloudflare neemt de bestaande DNS-regels over, maar controleer ze vóór het omzetten één voor één: de website, het portaal (`portal`) en vooral de mail (MX, SPF, DKIM). Een vergeten regel betekent dat dat onderdeel niet meer bereikbaar is.
   - Een apart domein voor de planner, in Cloudflare geregistreerd of toegevoegd. Dan blijft `ikmaakjefiets.nl` onaangeroerd.
2. **Een server** met Ubuntu 24.04, 2 vCPU en 4 GB geheugen (zie `CLOUD.md`, stap 2).

## De tunnel aanmaken (in het Cloudflare-dashboard)

De namen van de menu's wijzigen bij Cloudflare af en toe; de stappen blijven dezelfde.

1. Ga naar Zero Trust en kies daar Networks, Tunnels. De eerste keer vraagt Cloudflare een teamnaam en een abonnement te kiezen; het gratis abonnement volstaat.
2. Maak een tunnel aan van het type Cloudflared en noem hem `imjf-planner`.
3. Cloudflare toont een installatie-opdracht met daarin een lang token (begint met `eyJ`). Kopieer alleen het token. Behandel het als een wachtwoord: wie het heeft kan zich als jullie server voordoen.
4. Voeg bij de tunnel een openbaar adres toe (Public hostname): subdomein `plan`, het domein uit stap 1, type `HTTP`, adres `planner:3000`.

## De server inrichten met de tunnel

Geef het token mee bij het installeren:

```
cd /opt/imjf-planner
TUNNEL_TOKEN='<het token>' bash deploy/installeer.sh plan.<domein>
```

Het script zet in `.env` twee regels erbij:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.cloudflare.yml
TUNNEL_TOKEN=<het token>
```

Daardoor start de tunnel mee en blijft Caddy uit. Alle andere opdrachten en scripts (`docker compose ...`, `deploy/werkbij.sh`, `deploy/backup.sh`, uitrollen vanuit GitHub) werken ongewijzigd. Staat de planner al op een server met Caddy, zet dan deze twee regels zelf in `.env` en draai `docker compose up -d --remove-orphans`.

In de firewall van de server hoeft daarna alleen SSH (poort 22) open te staan.

Controleren: `docker compose logs cloudflared --tail 20` moet "Registered tunnel connection" tonen, en in het dashboard staat de tunnel op "Healthy".

## Later, als het draait

- **Extra slot op het kantoorscherm.** Met Cloudflare Access kan `/beheer` achter een extra aanmelding (bijvoorbeeld een code per e-mail). Zet dat alleen op `/beheer` en `/api/beheer`: de pagina's voor de klant (`/plan`, `/volg`), de monteur (`/monteur`) en het portaal (`/api/v1`) moeten zonder die aanmelding bereikbaar blijven.
- **Back-ups buiten de server.** De nachtelijke back-up staat nu alleen op de server zelf. Cloudflare R2 is een geschikte plek voor een kopie; dat is nog niet gebouwd.

## Niet getest

Het samenvoegen van de instellingen is gecontroleerd (met de tunnel start Caddy niet en staan er geen poorten open; zonder token weigert Docker te starten). Een echte tunnel naar Cloudflare is nog niet opgezet.
