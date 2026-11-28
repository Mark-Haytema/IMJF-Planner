# Het portaal aan de planner koppelen

Gebaseerd op de portaalcode in GitHub (`IkMaakJeFiets-Portal`, stand 1 mei 2026). Daar loopt alles naar Bumbal via één bestand, `server/freightliveService.ts`. De koppeling is daarom klein: één nieuw bestand en twee kleine toevoegingen. Zolang `PLANNER_PROEF` niet is ingesteld verandert er niets; alles blijft naar Bumbal gaan.

Draait het portaal op Replit met nieuwere code dan in GitHub staat, controleer dan of `freightliveService.ts` er nog zo uitziet.

## 1. Nieuw bestand

Zet `plannerService.ts` uit deze map in `server/` van het portaal.

## 2. `server/freightliveService.ts`: werkbon aanmaken

Bovenaan, bij de imports:

```ts
import { naarPlanner, maakPlannerWerkorder, werkPlannerNotitiesBij } from "./plannerService";
```

In `createFreightLiveActivity()`, direct na het blok dat `activityRef` bepaalt (voor `// Build activity payload`):

```ts
  // Proef met de eigen planner: werkbonnen in het proefgebied gaan daarheen in plaats van naar Bumbal.
  if (naarPlanner(activityPostalCode)) {
    return maakPlannerWerkorder({
      activityRef, taskType, durationMinutes, customerName, notes, shortRemarks,
      email: customer.email, phone: customer.phoneE164 || customer.phone,
      street: activityStreet, houseNumber: activityHouseNr, postalCode: activityPostalCode, city: activityCity,
    });
  }
```

Het antwoord heeft net als bij Bumbal een `id`; `routes.ts` slaat dat op als activiteit-id en hoeft niet te wijzigen.

## 3. `server/freightliveService.ts`: fietsgegevens bijwerken

In `updateFreightLiveActivityNotes()`, als eerste regel binnen de `try`:

```ts
    // Staat deze werkbon in de planner, dan daar bijwerken en Bumbal overslaan.
    if (await werkPlannerNotitiesBij(activityId, formatBikeInfoForFreightLive(updatedBikes))) return true;
```

## 4. Secrets in Replit

| Naam | Waarde |
|---|---|
| `PLANNER_URL` | adres van de planner, bijvoorbeeld `https://plan.ikmaakjefiets.nl` |
| `PLANNER_API_KEY` | de `PORTAL_API_KEY` uit de `.env` van de planner |
| `PLANNER_PROEF` | `postcodes` om te beginnen; later `alles`; `uit` om terug te gaan naar Bumbal |
| `PLANNER_PROEF_POSTCODES` | bijvoorbeeld `1101-1109` |

## Wat er dan gebeurt

- Goedkeuren van een werkbon op locatie in het proefgebied maakt een werkorder "reparatie" in de planner; "pickup" wordt "ophalen" en "dropoff" wordt "afleveren". De klant krijgt de planlink van de planner in plaats van de uitnodiging van Bumbal.
- De referentie is dezelfde als in Bumbal ("Ticket 6842 - vanmoof S3"), zodat kantoor de werkbon in beide systemen herkent.
- Buiten het proefgebied, of met `PLANNER_PROEF=uit`, gaat alles naar Bumbal zoals nu.

## Nog niet in deze stap

- **Status terug naar het portaal.** De planner kan elke stap melden (`PORTAL_WEBHOOK_URL`), maar het portaal heeft daar nog geen ontvanger en geen kolom voor. Dat vraagt een wijziging in de database van het portaal en doe ik liever als aparte stap, met de actuele code erbij.
- **Annuleren.** `annuleerPlannerWerkorder()` zit in het bestand, maar is nog niet aangesloten op afwijzen of verwijderen in `routes.ts`.
- **Inloggen bij Bumbal.** `routes.ts` logt bij goedkeuren nog in bij Bumbal voordat de werkbon wordt aangemaakt. Zolang de Bumbal-gegevens in Replit staan is dat geen probleem; bij het opzeggen van Bumbal moet dat stuk eruit.

## Toepassen

Met de hand zoals hierboven, of in één keer met de patch uit deze map:

```
git apply planner-koppeling.patch
```

## Wat is getest

- De wijziging is toegepast op de portaalcode uit GitHub (commit `7b1b976`, 1 mei 2026). De typecontrole geeft daarna dezelfde zeven bestaande meldingen als ervoor, geen in deze bestanden.
- De eigen functie van het portaal, `createFreightLiveActivity()`, is met de wijziging gedraaid tegen een lopende planner: een reparatie en een aflevering van hetzelfde ticket kwamen als twee werkorders binnen, gewijzigde fietsgegevens kwamen onder de omschrijving, annuleren werkte, en een postcode buiten het proefgebied ging niet naar de planner.
- Niet getest: het draaiende portaal op Replit, met de echte database en een echte goedkeuring. Dat kan pas als de planner een adres heeft.
