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
