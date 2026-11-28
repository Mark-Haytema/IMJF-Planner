# Het portaal koppelen aan de planner

**Kant-en-klaar voor het huidige portaal:** in de map `portaal/` staat de koppeling uitgewerkt op de echte portaalcode (`server/freightliveService.ts`), met een proef per postcodegebied. Begin daar: `portaal/PATCH.md`. De rest van dit document beschrijft de algemene aanroepen.

Het portaal maakt nu activiteiten aan in Bumbal. Straks meldt het werkorders aan bij de planner. Er zijn twee manieren; kies er één.

## Manier 1: de eigen aanroep van de planner (aanbevolen)

1. Kopieer `planner-client.js` naar het portaal.
2. Zet de secrets `PLANNER_URL` en `PLANNER_API_KEY`.
3. Vervang op de plek waar nu de Bumbal-activiteit wordt aangemaakt:

```js
import { meldWerkorderAan } from './planner-client.js';

const antwoord = await meldWerkorderAan({
  referentie: werkorder.nummer,
  klant: { naam: werkorder.naam, email: werkorder.email, telefoon: werkorder.telefoon },
  adres: { straat: werkorder.straat, huisnummer: werkorder.huisnummer, postcode: werkorder.postcode, plaats: werkorder.plaats },
  werksoort: 'reparatie',
  omschrijving: werkorder.omschrijving,
});
// antwoord.plan_url is de link waarmee de klant zijn dag en tijdvak kiest.
// De planner mailt die link ook zelf, tenzij je stuur_planlink: false meegeeft.
```

## Manier 2: de Bumbal-velden blijven sturen

De planner neemt op `POST /api/bumbal/activity/set` dezelfde velden aan als de Bumbal-API. In het portaal veranderen dan alleen het adres en de sleutel. De sleutel mag als `Authorization: Bearer ...`, als kop `ApiKey` of als `?apiKey=` worden meegestuurd.

Zo worden de velden overgenomen:

| Bumbal-veld | Wordt in de planner |
| --- | --- |
| `nr` (anders `reference`) | referentie van de werkorder |
| `address.full_name`, anders `name_1` of `party_name` | naam van de klant |
| `address.street_1`, `house_nr` + `house_nr_addendum`, `zipcode`, `city` | adres |
| `address.latitude`, `address.longitude` | plek op de kaart (anders zoekt de planner het adres op via PDOK) |
| `communication.email`, `communication.phone_nr` | e-mail en telefoon van de klant |
| `duration` | duur van de klus in minuten |
| `description`, `remarks` | omschrijving |
| `tags` | vereiste vaardigheid, alleen als een monteur die vaardigheid heeft |

Niet overgenomen worden `date_time_from`, `date_time_to` en `time_slots`: in de planner kiest de klant zelf zijn dag en tijdvak. Ook `activity_type_name`, `priority`, `allowed_drivers` en `zones` doen niets; regio's en monteurs regel je in de planner zelf.

Het antwoord is dat van de planner (met `plan_url`), aangevuld met `id` en `nr`. Het is dus niet hetzelfde als het antwoord van Bumbal. Leest het portaal iets uit het Bumbal-antwoord, dan moet dat stukje wel worden aangepast.

## Statusmeldingen terug naar het portaal

1. Zet in de planner `PORTAL_WEBHOOK_URL` (en liefst `PORTAL_WEBHOOK_SECRET`).
2. Neem `webhook-voorbeeld.js` over en vul in wat het portaal met een melding moet doen.

Elke melding is in de planner terug te lezen onder Berichten, ook als hij mislukt.

## Wat er uit het portaal weg kan

Alles wat nu de planning bij Bumbal ophaalt of de klant naar het Bumbal-planportaal en de Bumbal track & trace stuurt. De klant gebruikt daarvoor `plan_url` en `volg_url` van de planner.

## Ophalen en afleveren (vanaf versie 0.9)

Het portaal maakt ophalen en afleveren als aparte activiteiten aan. Stuur ze naar de planner met `werksoort: 'ophalen'` of `werksoort: 'afleveren'`; een reparatie op locatie met `werksoort: 'reparatie'`. De klant krijgt dan de juiste teksten en alleen de dagen van de ritten voor dat soort werk. Via `/api/bumbal/activity/set` herkent de planner ophalen en afleveren aan het soort activiteit (pickup, dropoff).

## Naadloos met het portaal (vanaf versie 0.11)

Het portaal blijft de plek waar werkbonnen binnenkomen en worden beoordeeld; de planner neemt het over vanaf "Goedkeuren". Zo sluit het op elkaar aan:

| In het portaal | Wat de koppeling doet | In de planner |
|---|---|---|
| Ticket goedkeuren (op locatie) | `meldWerkorderAan()` met `werksoort: 'reparatie'` | Werkorder "planbaar"; klant krijgt de planlink |
| Ophalen of afleveren goedkeuren | idem met `werksoort: 'ophalen'` of `'afleveren'` | Werkorder met eigen tijdvakken en teksten |
| Ticket afwijzen of verwijderen na goedkeuring | `annuleerWerkorder()` | Afspraak vervalt, klant krijgt bericht |
| Kolom "Fase / status" | webhook + `statusVoorPortaal()` | Elke stap gaat terug: dag gekozen, ingepland met uur, onderweg, afgerond, niet gelukt |
| Menu | knop "Naar het portaal" in de planner | Onder Instellingen > Portaal en kantoor stel je het adres in |

Twee dingen maken het echt naadloos en vragen een kleine aanpassing in het portaal:

1. **Een adres per ticket.** Nu houdt het portaal op elke pagina hetzelfde webadres. Krijgt een ticket een eigen adres (bijvoorbeeld `/ticket/6842`), vul dat dan in de planner in als `https://portal.ikmaakjefiets.nl/ticket/{referentie}`: bij elke werkorder staat dan "Open in portaal".
2. **Een link terug.** Zet in het portaal bij een goedgekeurd ticket een link naar de planner: `https://<planner>/beheer` voor kantoor, of de `volg_url` uit het antwoord voor de klantpagina.

De servicegebieden van het portaal (primair, secundair, Fast Lane) bepalen de voorrijkosten; de regio's van de planner bepalen welke rit waar rijdt. Die twee hoeven niet gelijk te zijn.

