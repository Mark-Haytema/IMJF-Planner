CREATE TABLE IF NOT EXISTS organisaties (
  id serial PRIMARY KEY,
  naam text NOT NULL,
  depot_adres text,
  depot_lat double precision,
  depot_lon double precision,
  instellingen jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS monteurs (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL REFERENCES organisaties(id),
  naam text NOT NULL,
  pincode text NOT NULL,
  vaardigheden text[] NOT NULL DEFAULT '{}',
  actief boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS regios (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL REFERENCES organisaties(id),
  naam text NOT NULL,
  postcodes text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS werksoorten (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL REFERENCES organisaties(id),
  code text NOT NULL,
  naam text NOT NULL,
  duur_min int NOT NULL DEFAULT 45,
  vaardigheden text[] NOT NULL DEFAULT '{}',
  UNIQUE (organisatie_id, code)
);

CREATE TABLE IF NOT EXISTS ritten (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL REFERENCES organisaties(id),
  datum date NOT NULL,
  monteur_id int NOT NULL REFERENCES monteurs(id),
  regio_id int REFERENCES regios(id) ON DELETE SET NULL,
  start_min int NOT NULL DEFAULT 510,
  eind_min int NOT NULL DEFAULT 1110,
  alleen_zakelijk boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'open',
  gestart_op timestamptz,
  UNIQUE (datum, monteur_id)
);

CREATE TABLE IF NOT EXISTS werkorders (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL REFERENCES organisaties(id),
  extern_ref text NOT NULL,
  klant_naam text NOT NULL DEFAULT '',
  email text,
  telefoon text,
  straat text,
  huisnummer text,
  postcode text,
  plaats text,
  lat double precision,
  lon double precision,
  werksoort_id int REFERENCES werksoorten(id) ON DELETE SET NULL,
  omschrijving text,
  duur_min int NOT NULL DEFAULT 45,
  klanttype text NOT NULL DEFAULT 'particulier',
  vaardigheden text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'planbaar',
  token text NOT NULL UNIQUE,
  rit_id int REFERENCES ritten(id) ON DELETE SET NULL,
  tijdvak_code text,
  venster_van int,
  venster_tot int,
  volgorde int,
  gepland_aankomst_min int,
  eta_min int,
  aankomst_min int,
  vertrek_min int,
  aangekomen_op timestamptz,
  vertrokken_op timestamptz,
  afmeld_reden text,
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisatie_id, extern_ref)
);
CREATE INDEX IF NOT EXISTS werkorders_rit ON werkorders(rit_id);

-- Alleen de laatste positie per monteur wordt bewaard (dataminimalisatie).
CREATE TABLE IF NOT EXISTS posities (
  monteur_id int PRIMARY KEY REFERENCES monteurs(id) ON DELETE CASCADE,
  tijdstip timestamptz NOT NULL,
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  nauwkeurigheid double precision
);

CREATE TABLE IF NOT EXISTS berichten (
  id serial PRIMARY KEY,
  werkorder_id int REFERENCES werkorders(id) ON DELETE CASCADE,
  soort text NOT NULL,
  aan text,
  onderwerp text,
  tekst text,
  status text NOT NULL,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);

-- Uitbreidingen sinds versie 0.2 (veilig om opnieuw uit te voeren).
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS pauze_min int NOT NULL DEFAULT 30;
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS pauze_start_min int;
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS auto_verwerkt boolean NOT NULL DEFAULT false;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS monteur_notitie text;

-- Uitbreidingen sinds versie 0.5.
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS beoordeling int;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS beoordeling_tekst text;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS beoordeeld_op timestamptz;

-- Uitbreidingen sinds versie 0.6.
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS vertraging_gemeld_min int;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS geanonimiseerd_op timestamptz;
CREATE TABLE IF NOT EXISTS fotos (
  id serial PRIMARY KEY,
  werkorder_id int NOT NULL REFERENCES werkorders(id) ON DELETE CASCADE,
  mime text NOT NULL,
  data bytea NOT NULL,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fotos_werkorder ON fotos(werkorder_id);

-- Uitbreidingen sinds versie 0.7.
CREATE TABLE IF NOT EXISTS gebruikers (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  naam text NOT NULL,
  email text NOT NULL UNIQUE,
  wachtwoord_hash text NOT NULL,
  rol text NOT NULL DEFAULT 'planner',
  actief boolean NOT NULL DEFAULT true,
  laatst_ingelogd timestamptz
);
CREATE TABLE IF NOT EXISTS gebeurtenissen (
  id serial PRIMARY KEY,
  werkorder_id int NOT NULL REFERENCES werkorders(id) ON DELETE CASCADE,
  tekst text NOT NULL,
  door text NOT NULL DEFAULT 'systeem',
  op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gebeurtenissen_werkorder ON gebeurtenissen(werkorder_id);
CREATE TABLE IF NOT EXISTS weekindeling (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  monteur_id int NOT NULL REFERENCES monteurs(id) ON DELETE CASCADE,
  weekdag int NOT NULL,
  regio_id int REFERENCES regios(id) ON DELETE SET NULL,
  start_min int NOT NULL DEFAULT 510,
  eind_min int NOT NULL DEFAULT 1110,
  pauze_min int NOT NULL DEFAULT 30,
  alleen_zakelijk boolean NOT NULL DEFAULT false,
  UNIQUE (monteur_id, weekdag)
);
CREATE TABLE IF NOT EXISTS afwezigheid (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  monteur_id int NOT NULL REFERENCES monteurs(id) ON DELETE CASCADE,
  van date NOT NULL,
  tot date NOT NULL,
  reden text
);
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS taal text NOT NULL DEFAULT 'nl';
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS klant_opmerking text;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS wachtlijst_sinds timestamptz;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS wachtlijst_gemeld_op timestamptz;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS spoed boolean NOT NULL DEFAULT false;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS vorige_id int;

-- v0.8: opnieuw melden alleen bij een gewijzigd uur, herinneringen, notitie van kantoor, foutenlogboek, meldingen uit het team.
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS gemeld text;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS herinnerd_aantal int NOT NULL DEFAULT 0;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS herinnerd_dag date;
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS kantoor_notitie text;
CREATE TABLE IF NOT EXISTS fouten (
  id serial PRIMARY KEY,
  op timestamptz NOT NULL DEFAULT now(),
  plek text,
  tekst text,
  detail text
);
CREATE TABLE IF NOT EXISTS meldingen (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  van text NOT NULL,
  rol text NOT NULL,
  tekst text NOT NULL,
  werkorder_id int REFERENCES werkorders(id) ON DELETE SET NULL,
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  afgehandeld_op timestamptz,
  afgehandeld_door text,
  antwoord text
);
CREATE TABLE IF NOT EXISTS toestand (
  sleutel text PRIMARY KEY,
  waarde text
);

-- v0.9: soorten werk met eigen boekregels, ritten per soort werk en met meer regio's, geblokkeerde dagen,
-- voertuigen, prioriteit en de akkoordverklaring van de klant.
ALTER TABLE werksoorten ADD COLUMN IF NOT EXISTS soort text NOT NULL DEFAULT 'stop';      -- stop | ophalen | afleveren
ALTER TABLE werksoorten ADD COLUMN IF NOT EXISTS regels jsonb;                            -- null = de standaardregels
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS werk text NOT NULL DEFAULT 'alles';           -- alles | stop | transport
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS extra_regio_ids int[] NOT NULL DEFAULT '{}';
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS voertuig_id int;
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS naam text;
ALTER TABLE weekindeling ADD COLUMN IF NOT EXISTS werk text NOT NULL DEFAULT 'alles';
ALTER TABLE weekindeling ADD COLUMN IF NOT EXISTS extra_regio_ids int[] NOT NULL DEFAULT '{}';
ALTER TABLE weekindeling ADD COLUMN IF NOT EXISTS voertuig_id int;
ALTER TABLE weekindeling ADD COLUMN IF NOT EXISTS naam text;
ALTER TABLE weekindeling ADD COLUMN IF NOT EXISTS weken text NOT NULL DEFAULT 'alle';     -- alle | even | oneven
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS prioriteit int NOT NULL DEFAULT 0;        -- -1 laag, 0 gewoon, 1 hoog
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS akkoord jsonb;
CREATE TABLE IF NOT EXISTS geblokkeerd (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  datum date NOT NULL,
  omschrijving text,
  UNIQUE (organisatie_id, datum)
);
CREATE TABLE IF NOT EXISTS voertuigen (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  naam text NOT NULL,
  kenteken text,
  actief boolean NOT NULL DEFAULT true
);

-- v0.11: een regio kan ook een grens op de kaart zijn (een of meer vlakken), met een eigen kleur.
ALTER TABLE regios ADD COLUMN IF NOT EXISTS grens jsonb;      -- [[[lat, lon], ...], ...]: lijst van vlakken
ALTER TABLE regios ADD COLUMN IF NOT EXISTS kleur text;
ALTER TABLE regios ALTER COLUMN postcodes DROP NOT NULL;

-- v0.15: berichten tussen kantoor en monteur, twee kanten op. gelezen_op: gelezen door de ontvanger.
CREATE TABLE IF NOT EXISTS monteurberichten (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  monteur_id int NOT NULL REFERENCES monteurs(id) ON DELETE CASCADE,
  van text NOT NULL CHECK (van IN ('kantoor', 'monteur')),
  afzender text,
  tekst text NOT NULL,
  werkorder_id int REFERENCES werkorders(id) ON DELETE SET NULL,
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  gelezen_op timestamptz
);
CREATE INDEX IF NOT EXISTS monteurberichten_monteur ON monteurberichten(monteur_id, id);

-- v0.16: Nieuw binnen (proef). De toestemming voor WhatsApp komt uit het portaal mee; standaard zoals het altijd was
-- (wel sturen), zodat bestaande werkorders en de bestaande portaal-API niets merken.
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS whatsapp_toestemming boolean NOT NULL DEFAULT true;
-- Het nagebootste portaal (PORTAAL_BRON=nagebootst): tickets die kantoor nog moet beoordelen. `gegevens` heeft de vorm
-- uit src/portaalbron.js. Gevuld door `npm run proeftickets`; leeg en ongebruikt zolang de proef uit staat.
CREATE TABLE IF NOT EXISTS proeftickets (
  id serial PRIMARY KEY,
  gegevens jsonb NOT NULL,
  status text NOT NULL DEFAULT 'nieuw',     -- nieuw | goedgekeurd | afwachting | afgewezen
  besluit jsonb,
  beslist_op timestamptz,
  beslist_door text,
  werkorder_id int
);
-- Het echte portaal (PORTAAL_BRON=portaal): een werkorder waarvan het portaal de goedkeuring niet heeft bevestigd (geen
-- antwoord gekregen). Hij blijft staan zonder bericht aan de klant tot is nagegaan of het besluit is aangekomen
-- (src/routes/beheer5.js, rondOnzekerAf). Altijd false zolang de koppeling niet wordt gebruikt.
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS portaal_onzeker boolean NOT NULL DEFAULT false;

-- ==== Portaal v2, stap 1: het fundament (zie docs/v2-ontwerp.md, hoofdstuk 3, en docs/v2-bouwstenen.md) ====
-- Alles aanvullend: een bestaande installatie komt bij het starten vanzelf mee. Bedragen in hele centen.
-- Geen verwijzingen naar tabellen die de tests van de planner weggooien en opnieuw maken (regios, gebruikers): die
-- verwijzingen zouden bij elke testronde met CASCADE verdwijnen. Wie iets deed staat als tekst (`door`) in het logboek.

CREATE TABLE IF NOT EXISTS klanten (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1,
  naam text NOT NULL DEFAULT '',
  email text NOT NULL CHECK (email = lower(email) AND email LIKE '%@%'),
  telefoon text,
  zakelijk boolean NOT NULL DEFAULT false,
  bedrijfsnaam text,
  straat text, huisnummer text, postcode text, plaats text,
  lat double precision, lon double precision,
  taal text NOT NULL DEFAULT 'nl' CHECK (taal IN ('nl', 'en')),
  wachtwoord_hash text,                     -- leeg: (nog) geen wachtwoord, inloggen alleen per link
  email_bevestigd_op timestamptz,
  whatsapp_toestemming boolean NOT NULL DEFAULT false,
  marketing_toestemming boolean NOT NULL DEFAULT false,
  actief boolean NOT NULL DEFAULT true,
  laatst_ingelogd timestamptz,
  oud_id text,                              -- herkomst bij het overzetten uit het oude portaal
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  bijgewerkt_op timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisatie_id, email)
);
CREATE UNIQUE INDEX IF NOT EXISTS klanten_oud_id ON klanten(oud_id) WHERE oud_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS klanten_telefoon ON klanten(telefoon);

CREATE TABLE IF NOT EXISTS fietsen (
  id serial PRIMARY KEY,
  klant_id int NOT NULL REFERENCES klanten(id) ON DELETE CASCADE,
  merk text, model text, type text, framenummer text, kleur text, notitie text,
  qr_token text UNIQUE,                     -- voor een sticker op de fiets (werkplaats); leeg tot er een is
  actief boolean NOT NULL DEFAULT true,
  oud_id text,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fietsen_klant ON fietsen(klant_id);

CREATE TABLE IF NOT EXISTS partners (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1,
  naam text NOT NULL,
  kvk text,
  contact_naam text, contact_email text, contact_telefoon text,
  straat text, huisnummer text, postcode text, plaats text,
  status text NOT NULL DEFAULT 'aangevraagd' CHECK (status IN ('aangevraagd', 'actief', 'geblokkeerd')),
  notitie text,                             -- intern
  oud_id text,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS partner_gebruikers (
  id serial PRIMARY KEY,
  partner_id int NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  naam text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND email LIKE '%@%'),
  wachtwoord_hash text,
  actief boolean NOT NULL DEFAULT true,     -- rechten komen alleen doordat kantoor de partner op actief zet
  email_bevestigd_op timestamptz,
  laatst_ingelogd timestamptz,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_gebruikers_partner ON partner_gebruikers(partner_id);

-- Leesbaar en oplopend aanvraagnummer: A-10001, A-10002, ...
CREATE SEQUENCE IF NOT EXISTS aanvraag_nummer START 10001;
CREATE TABLE IF NOT EXISTS aanvragen (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1,
  nummer text NOT NULL UNIQUE DEFAULT ('A-' || nextval('aanvraag_nummer')),
  klant_id int REFERENCES klanten(id) ON DELETE SET NULL,
  bron text NOT NULL DEFAULT 'klant' CHECK (bron IN ('klant', 'partner', 'kantoor')),
  partner_id int REFERENCES partners(id) ON DELETE SET NULL,
  partner_gebruiker_id int REFERENCES partner_gebruikers(id) ON DELETE SET NULL,
  soort text NOT NULL CHECK (soort IN ('op_locatie', 'ophalen_brengen', 'werkplaats')),
  status text NOT NULL DEFAULT 'nieuw' CHECK (status IN ('nieuw', 'afwachting', 'goedgekeurd', 'afgewezen', 'geannuleerd', 'afgerond')),
  -- De gegevens zoals ze bij deze aanvraag horen (de klant kan zijn account later wijzigen; de aanvraag blijft kloppen).
  naam text NOT NULL DEFAULT '', email text, telefoon text, zakelijk boolean NOT NULL DEFAULT false, bedrijfsnaam text,
  straat text, huisnummer text, postcode text, plaats text,
  lat double precision, lon double precision,
  klant_opmerking text,                     -- van de klant; zichtbaar voor iedereen
  instructies text,                         -- intern, voor de monteur; nooit voor de klant
  duur_min int CHECK (duur_min IS NULL OR duur_min BETWEEN 5 AND 600),
  prijsindicatie_cent int CHECK (prijsindicatie_cent IS NULL OR prijsindicatie_cent >= 0),
  voorrijkosten_cent int CHECK (voorrijkosten_cent IS NULL OR voorrijkosten_cent >= 0),
  korting_cent int NOT NULL DEFAULT 0 CHECK (korting_cent >= 0),
  kortingscode text,
  fast_lane boolean NOT NULL DEFAULT false,
  garantie boolean NOT NULL DEFAULT false,
  whatsapp_toestemming boolean NOT NULL DEFAULT false,
  taal text NOT NULL DEFAULT 'nl' CHECK (taal IN ('nl', 'en')),
  token text NOT NULL UNIQUE,               -- voor /status/<token>
  afwachting_reden text,                    -- code uit AFWACHTING_REDENEN (src/portaalbron.js)
  reden text,                               -- toelichting bij afwachting, afwijzen of annuleren
  beslist_op timestamptz,
  beslist_door text,
  afgerond_op timestamptz,
  extra jsonb NOT NULL DEFAULT '{}',        -- vrije ruimte voor de schermen (bv. voorkeur voor een dag), zonder schemawijziging
  oud_id text,
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  bijgewerkt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aanvragen_status ON aanvragen(status, aangemaakt_op);
CREATE INDEX IF NOT EXISTS aanvragen_klant ON aanvragen(klant_id);
CREATE INDEX IF NOT EXISTS aanvragen_partner ON aanvragen(partner_id);
CREATE INDEX IF NOT EXISTS aanvragen_email ON aanvragen(lower(email));

CREATE TABLE IF NOT EXISTS aanvraag_fietsen (
  id serial PRIMARY KEY,
  aanvraag_id int NOT NULL REFERENCES aanvragen(id) ON DELETE CASCADE,
  fiets_id int REFERENCES fietsen(id) ON DELETE SET NULL,
  merk text, model text, type text,
  klacht text,
  werkplaats_fase text CHECK (werkplaats_fase IS NULL OR werkplaats_fase IN ('verwacht', 'ingenomen', 'diagnose', 'wacht_op_onderdelen', 'in_reparatie', 'klaar', 'opgehaald')),
  fase_sinds timestamptz,
  volgorde int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS aanvraag_fietsen_aanvraag ON aanvraag_fietsen(aanvraag_id);
CREATE INDEX IF NOT EXISTS aanvraag_fietsen_fase ON aanvraag_fietsen(werkplaats_fase) WHERE werkplaats_fase IS NOT NULL;

CREATE TABLE IF NOT EXISTS garantieaanvragen (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1,
  klant_id int NOT NULL REFERENCES klanten(id) ON DELETE CASCADE,
  aanvraag_id int REFERENCES aanvragen(id) ON DELETE SET NULL,          -- de oorspronkelijke reparatie
  fiets_id int REFERENCES fietsen(id) ON DELETE SET NULL,
  omschrijving text NOT NULL,
  status text NOT NULL DEFAULT 'nieuw' CHECK (status IN ('nieuw', 'in_behandeling', 'goedgekeurd', 'afgewezen')),
  besluit text,
  beslist_op timestamptz,
  beslist_door text,
  nieuwe_aanvraag_id int REFERENCES aanvragen(id) ON DELETE SET NULL,   -- de reparatie onder garantie, na goedkeuren
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS garantieaanvragen_klant ON garantieaanvragen(klant_id);

-- Bestanden: het bestand zelf staat in de opslag (src/opslag.js) onder `sleutel`. Een bijlage zonder aanvraag hoort bij
-- een formulier dat nog niet is ingediend (`concept`); die worden na een dag opgeruimd.
CREATE TABLE IF NOT EXISTS bijlagen (
  id serial PRIMARY KEY,
  aanvraag_id int REFERENCES aanvragen(id) ON DELETE CASCADE,
  aanvraag_fiets_id int REFERENCES aanvraag_fietsen(id) ON DELETE SET NULL,
  garantieaanvraag_id int REFERENCES garantieaanvragen(id) ON DELETE CASCADE,
  concept text,
  soort text NOT NULL CHECK (soort IN ('foto', 'video', 'aankoopnota')),
  mime text NOT NULL,
  grootte int NOT NULL CHECK (grootte > 0),
  sleutel text NOT NULL UNIQUE,
  naam text,                                -- oorspronkelijke bestandsnaam, alleen om te tonen
  door text NOT NULL DEFAULT 'klant',
  rol text NOT NULL DEFAULT 'klant',
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bijlagen_aanvraag ON bijlagen(aanvraag_id);
CREATE INDEX IF NOT EXISTS bijlagen_concept ON bijlagen(concept) WHERE concept IS NOT NULL;

CREATE TABLE IF NOT EXISTS aanvraag_logboek (
  id serial PRIMARY KEY,
  aanvraag_id int NOT NULL REFERENCES aanvragen(id) ON DELETE CASCADE,
  op timestamptz NOT NULL DEFAULT now(),
  door text NOT NULL DEFAULT 'systeem',
  rol text NOT NULL DEFAULT 'systeem' CHECK (rol IN ('klant', 'partner', 'kantoor', 'werkplaats', 'monteur', 'systeem')),
  soort text NOT NULL DEFAULT 'notitie',    -- aangemaakt, status, wijziging, fase, werkorder, bijlage, bericht, notitie
  tekst text NOT NULL,
  voor_klant boolean NOT NULL DEFAULT false -- mag de klant (en de partner) deze regel zien?
);
CREATE INDEX IF NOT EXISTS aanvraag_logboek_aanvraag ON aanvraag_logboek(aanvraag_id, id);

CREATE TABLE IF NOT EXISTS memos (
  id serial PRIMARY KEY,
  aanvraag_id int NOT NULL REFERENCES aanvragen(id) ON DELETE CASCADE,
  door text NOT NULL,
  tekst text NOT NULL,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS memos_aanvraag ON memos(aanvraag_id);

CREATE TABLE IF NOT EXISTS kortingscodes (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1,
  code text NOT NULL CHECK (code = upper(code) AND code ~ '^[A-Z0-9_-]{3,40}$'),
  omschrijving text,
  soort text NOT NULL CHECK (soort IN ('procent', 'bedrag')),
  waarde int NOT NULL CHECK (waarde > 0 AND (soort <> 'procent' OR waarde <= 100)),   -- procent, of een bedrag in centen
  geldig_van date,
  geldig_tot date,
  maximum int CHECK (maximum IS NULL OR maximum > 0),                                  -- hoe vaak hij gebruikt mag worden; leeg = onbeperkt
  gebruikt int NOT NULL DEFAULT 0 CHECK (gebruikt >= 0),
  actief boolean NOT NULL DEFAULT true,
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisatie_id, code)
);

CREATE TABLE IF NOT EXISTS abonnementen (
  id serial PRIMARY KEY,
  klant_id int NOT NULL REFERENCES klanten(id) ON DELETE CASCADE,
  plan text NOT NULL,
  status text NOT NULL DEFAULT 'actief' CHECK (status IN ('actief', 'gepauzeerd', 'opgezegd', 'verlopen')),
  bron text NOT NULL DEFAULT 'kantoor' CHECK (bron IN ('plugandpay', 'kantoor', 'oud')),
  extern_id text,
  sinds date,
  tot date,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS abonnementen_klant ON abonnementen(klant_id);
CREATE UNIQUE INDEX IF NOT EXISTS abonnementen_extern ON abonnementen(bron, extern_id) WHERE extern_id IS NOT NULL;

-- Eenmalige codes (e-mail bevestigen, wachtwoord vergeten, inloggen per link): alleen de hash van de code staat hier.
CREATE TABLE IF NOT EXISTS eenmalige_codes (
  id serial PRIMARY KEY,
  doel text NOT NULL CHECK (doel IN ('email_bevestigen', 'wachtwoord_vergeten', 'inloggen')),
  klant_id int REFERENCES klanten(id) ON DELETE CASCADE,
  partner_gebruiker_id int REFERENCES partner_gebruikers(id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  geldig_tot timestamptz NOT NULL,
  gebruikt_op timestamptz,
  aangemaakt_op timestamptz NOT NULL DEFAULT now(),
  CHECK ((klant_id IS NULL) <> (partner_gebruiker_id IS NULL))
);
CREATE INDEX IF NOT EXISTS eenmalige_codes_geldig ON eenmalige_codes(geldig_tot);

-- Elke aanroep naar een dienst buiten (src/integraties/): nooit geheimen of persoonsgegevens.
CREATE TABLE IF NOT EXISTS integratie_log (
  id serial PRIMARY KEY,
  op timestamptz NOT NULL DEFAULT now(),
  dienst text NOT NULL,
  wat text NOT NULL,
  stand text NOT NULL CHECK (stand IN ('nagebootst', 'echt')),
  uitkomst text NOT NULL CHECK (uitkomst IN ('gelukt', 'mislukt')),
  duur_ms int,
  referentie text,                          -- bv. een aanvraagnummer; nooit een naam, e-mailadres of telefoonnummer
  fout text
);
CREATE INDEX IF NOT EXISTS integratie_log_dienst ON integratie_log(dienst, op);

-- Aanvullingen op bestaande tabellen.
ALTER TABLE werkorders ADD COLUMN IF NOT EXISTS aanvraag_id int REFERENCES aanvragen(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS werkorders_aanvraag ON werkorders(aanvraag_id) WHERE aanvraag_id IS NOT NULL;
-- De regio's van de planner zijn ook het servicegebied (één bron). Leeg = de standaard uit de instellingen.
ALTER TABLE regios ADD COLUMN IF NOT EXISTS voorrijkosten_cent int;
ALTER TABLE regios ADD COLUMN IF NOT EXISTS fast_lane boolean NOT NULL DEFAULT true;
ALTER TABLE regios ADD COLUMN IF NOT EXISTS zichtbaar_voor_klant boolean NOT NULL DEFAULT true;
-- Tweede stap voor kantoor (src/totp.js). Het geheim staat versleuteld; van de herstelcodes alleen de hashes.
ALTER TABLE gebruikers ADD COLUMN IF NOT EXISTS totp_geheim text;
ALTER TABLE gebruikers ADD COLUMN IF NOT EXISTS totp_actief boolean NOT NULL DEFAULT false;
ALTER TABLE gebruikers ADD COLUMN IF NOT EXISTS totp_laatste_stap bigint;   -- dezelfde code werkt maar één keer
ALTER TABLE gebruikers ADD COLUMN IF NOT EXISTS herstelcodes text[] NOT NULL DEFAULT '{}';
ALTER TABLE monteurs ADD COLUMN IF NOT EXISTS email text;

-- v2: berichten rond een aanvraag (src/aanvraagberichten.js) hangen aan de aanvraag in plaats van aan een werkorder.
ALTER TABLE berichten ADD COLUMN IF NOT EXISTS aanvraag_id int REFERENCES aanvragen(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS berichten_aanvraag ON berichten(aanvraag_id) WHERE aanvraag_id IS NOT NULL;

-- v3: koppelingen die kantoor bij Instellingen > Koppelingen invult (src/koppelingen.js). Geheimen staan per veld
-- versleuteld (AES-256-GCM, src/geheimen.js, sleutel uit GEHEIMEN_SLEUTEL op de server); nooit een leesbare sleutel hier.
CREATE TABLE IF NOT EXISTS koppelingen (
  dienst text PRIMARY KEY,                     -- wati, moneybird, aircall, wilmar (src/integraties/beschrijvingen.js)
  stand text CHECK (stand IN ('uit', 'nagebootst', 'echt')),   -- NULL = de omgeving van de server beslist
  velden jsonb NOT NULL DEFAULT '{}',          -- gewone gegevens: adres, administratie, kanaal
  geheimen jsonb NOT NULL DEFAULT '{}',        -- veld -> versleutelde waarde
  geheim_gewijzigd jsonb NOT NULL DEFAULT '{}', -- veld -> { op, door }
  bijgewerkt_op timestamptz,
  bijgewerkt_door text,
  laatste_test jsonb                           -- { op, ok, melding, code, door, extra } zonder geheimen
);
-- Wie wat wanneer aan een koppeling wijzigde: alleen de namen van de velden, nooit een waarde.
CREATE TABLE IF NOT EXISTS koppeling_wijzigingen (
  id serial PRIMARY KEY,
  op timestamptz NOT NULL DEFAULT now(),
  dienst text NOT NULL,
  wat text NOT NULL,
  velden text[] NOT NULL DEFAULT '{}',
  door text
);
CREATE INDEX IF NOT EXISTS koppeling_wijzigingen_dienst ON koppeling_wijzigingen(dienst, id);

-- Eigen achtergronden (een foto, eventueel met een korte video als lus) die kantoor bij Instellingen toevoegt en achter het
-- aanvraagformulier of een inlogscherm kan zetten (src/achtergronden.js). De bestanden staan op de opslagplek (UPLOAD_MAP).
-- Welke achtergrond bij welk scherm hoort staat in organisaties.instellingen.achtergronden.
CREATE TABLE IF NOT EXISTS achtergronden (
  id serial PRIMARY KEY,
  naam text NOT NULL,
  foto_sleutel text NOT NULL UNIQUE,
  foto_mime text NOT NULL,
  foto_grootte int NOT NULL CHECK (foto_grootte > 0),
  video_sleutel text UNIQUE,                   -- NULL = alleen de foto
  video_grootte int,
  plek int NOT NULL DEFAULT 50 CHECK (plek BETWEEN 0 AND 100),   -- welk deel op een staand scherm in beeld blijft (0 = links, 100 = rechts)
  waas int NOT NULL DEFAULT 1 CHECK (waas BETWEEN 1 AND 3),      -- hoe donker de waas eroverheen is
  versie int NOT NULL DEFAULT 1,               -- loopt op bij een nieuw bestand, voor het adres (cache)
  door text,
  aangemaakt_op timestamptz NOT NULL DEFAULT now()
);

-- 0.22: dynamisch openzetten (src/dynamisch.js). De planner zet zelf een rit open voor de regio's waar genoeg werkorders
-- wachten. Een regel in het rooster (weekindeling) zonder vaste regio is een werkdag waarop dat mag.
ALTER TABLE weekindeling ADD COLUMN IF NOT EXISTS dynamisch boolean NOT NULL DEFAULT false;  -- true = de planner kiest de regio
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS dynamisch boolean NOT NULL DEFAULT false;       -- door de planner opengezet
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS opengezet_door text;                             -- 'claude' | 'regels' | naam van wie het voorstel goedkeurde
ALTER TABLE ritten ADD COLUMN IF NOT EXISTS reden text;                                      -- waarom, in één zin, voor kantoor
-- Elke keer dat de planner naar de vraag keek en iets deed (of iets te melden had). Geen persoonsgegevens: alleen
-- aantallen per regio, datums, nummers van monteurs en de uitleg.
CREATE TABLE IF NOT EXISTS dynamiek_rondes (
  id serial PRIMARY KEY,
  organisatie_id int NOT NULL DEFAULT 1 REFERENCES organisaties(id),
  op timestamptz NOT NULL,
  aanleiding text NOT NULL DEFAULT 'uur',      -- uur | wijziging | hand
  bron text NOT NULL,                          -- claude | regels | geen (er viel niets te beslissen)
  model text,
  kenmerk text NOT NULL,                       -- vingerafdruk van de invoer: bij dezelfde invoer wordt niet opnieuw gevraagd
  invoer jsonb NOT NULL,
  ritten jsonb NOT NULL DEFAULT '[]',          -- per voorgestelde rit: uitkomst opengezet | afgekeurd | voorstel | vervallen
  teruggenomen jsonb NOT NULL DEFAULT '[]',    -- lege ritten die zijn vervallen omdat er niemand meer wachtte
  toelichting text,
  fout text,                                   -- waarom Claude geen voorstel gaf (dan beslisten de ingebouwde regels)
  tokens jsonb,
  duur_ms int,
  door text
);
CREATE INDEX IF NOT EXISTS dynamiek_rondes_op ON dynamiek_rondes(organisatie_id, id DESC);
