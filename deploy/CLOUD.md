# In de cloud, gekoppeld aan GitHub

De opzet: de code staat in een besloten GitHub-repository, de planner draait op één cloudserver. Elke wijziging die op de hoofdtak (`main`) komt wordt eerst getest en daarna vanzelf op de server gezet. Start de nieuwe versie niet, dan zet de server de vorige terug.

```
jij of Claude  ->  GitHub (main)  ->  tests (met en zonder VROOM)  ->  server: back-up, bijwerken, controleren
```

## Waarom één server en geen "app-platform"

De planner bestaat uit vier onderdelen die samen draaien: de planner zelf, de database, de rekenmotor VROOM en de webserver voor https. Op een gewone cloudserver met Docker is dat één bestand (`docker-compose.yml`) en één rekening. Op een app-platform wordt elk onderdeel een losse dienst met eigen kosten en eigen instellingen. Kies een server in de EU (de klantgegevens blijven dan in Europa) met Ubuntu 24.04, 2 vCPU en 4 GB geheugen.

**Met Cloudflare ervoor:** het adres, https en de afscherming kunnen via een Cloudflare Tunnel lopen; de server heeft dan geen open poorten voor het web. Zie `CLOUDFLARE.md`. De stappen hieronder blijven gelden, alleen het installeren (stap 2) krijgt het token van de tunnel mee.

## Eenmalig instellen (ongeveer een half uur)

### 1. Repository op GitHub (gedaan)

De code staat in de besloten repository `Mark-Haytema/IMJF-Planner`, op de tak `main`. De tests draaien daar bij elke wijziging; zolang er geen servergegevens zijn ingesteld (stap 3) wordt het uitrollen overgeslagen.

Wil je de code ook op je Mac hebben, haal hem dan op met:

```
git clone git@github.com:Mark-Haytema/IMJF-Planner.git
```

Het bestand `.env` met de geheimen staat niet in de repository; dat staat in `.gitignore` en hoort alleen op de server.

### 2. Server

Huur de server, laat het subdomein ernaar wijzen (A-record) en log in als root.

```
# een gebruiker voor het uitrollen; die mag Docker gebruiken
adduser --disabled-password --gecos "" deploy
apt-get update && apt-get install -y git docker.io docker-compose-v2
usermod -aG docker deploy
mkdir -p /opt/imjf-planner && chown deploy:deploy /opt/imjf-planner

# een sleutel waarmee de server de code mag ophalen (alleen lezen)
su - deploy -c 'ssh-keygen -t ed25519 -N "" -f ~/.ssh/github && cat ~/.ssh/github.pub'
```

Plak de getoonde regel in GitHub onder de repository: Settings > Deploy keys > Add deploy key (schrijfrechten uit). Daarna:

```
su - deploy -c 'printf "Host github.com\n  IdentityFile ~/.ssh/github\n" >> ~/.ssh/config && git clone git@github.com:Mark-Haytema/IMJF-Planner.git /opt/imjf-planner'
cd /opt/imjf-planner && bash deploy/installeer.sh plan.ikmaakjefiets.nl && chown -R deploy:deploy /opt/imjf-planner
```

Het installatiescript maakt de geheimen, start alles en plant de back-up. Bewaar het wachtwoord dat het toont.

### 3. GitHub mag uitrollen

Maak op je Mac een tweede sleutel, alleen voor het uitrollen, en zet het publieke deel op de server:

```
ssh-keygen -t ed25519 -N "" -f ~/.ssh/imjf-uitrol
ssh-copy-id -i ~/.ssh/imjf-uitrol.pub deploy@plan.ikmaakjefiets.nl
ssh-keyscan -t ed25519 plan.ikmaakjefiets.nl
```

Zet in GitHub onder Settings > Secrets and variables > Actions deze vier geheimen:

| Naam | Waarde |
|---|---|
| `SERVER_HOST` | `plan.ikmaakjefiets.nl` |
| `SERVER_USER` | `deploy` |
| `SERVER_SSH_KEY` | de inhoud van `~/.ssh/imjf-uitrol` (het bestand zonder .pub) |
| `SERVER_HOST_KEY` | de regel die `ssh-keyscan` toonde |

Vanaf nu rolt elke push naar `main` vanzelf uit. Onder het tabblad Actions in GitHub zie je of het is gelukt; "Uitrollen" kun je daar ook met de hand starten.

## Dagelijks gebruik

- **Wijziging live zetten:** push naar `main`. Tests rood betekent: er gaat niets naar de server.
- **Eerst proberen:** werk op een zijtak en open een pull request; de tests draaien, er wordt niets uitgerold.
- **Terug naar een vorige versie:** zet in GitHub de laatste wijziging terug (Revert) en de uitrol doet de rest.
- **Met de hand bijwerken:** `cd /opt/imjf-planner && sh deploy/werkbij.sh` op de server.
- **Geheimen wijzigen** (maildienst, WATI): op de server in `/opt/imjf-planner/.env`, daarna `docker compose up -d`.

## Goed om te weten

- De gebruiker `deploy` mag Docker gebruiken en heeft daarmee in de praktijk volledige rechten op de server. Gebruik de server alleen voor de planner en bewaar de uitrolsleutel nergens anders dan in GitHub.
- Zet op de server de firewall aan met alleen de poorten 22, 80 en 443 open (`ufw allow OpenSSH && ufw allow 80,443/tcp && ufw enable`).
- De back-ups staan op dezelfde server (`backups/`). Kopieer ze dagelijks naar een andere plek, of zet bij de cloudaanbieder de automatische momentopnamen van de server aan.
- De acties in `.github/workflows/` zijn niet op GitHub proefgedraaid; het bijwerkscript met terugzetten is wel nagespeeld. Kijk bij de eerste push mee in het tabblad Actions.
