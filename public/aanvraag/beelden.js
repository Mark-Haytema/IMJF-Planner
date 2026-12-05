// Eigen foto's van IkMaakJeFiets op het aanvraagformulier: hier staat welk beeld waar hoort. Zet het bestand in
// public/aanvraag/beelden/ (jpg of webp, liefst niet groter dan 200 kB; staand of vierkant werkt het best op de kaarten)
// en vul hieronder het pad in, bijvoorbeeld '/aanvraag/beelden/monteur-aan-huis.webp'. Leeg (null) = de getekende
// illustratie; er verschijnt dan nooit een leeg vak. `alt` is de beschrijving voor schermlezers (Nederlands en Engels).
export const BEELDEN = {
  // De grote keuzekaarten in stap 1.
  op_locatie: null,        // { src: '/aanvraag/beelden/op-locatie.webp', alt: { nl: '...', en: '...' } }
  werkplaats: null,        // { src: '/aanvraag/beelden/werkplaats.webp', alt: { nl: '...', en: '...' } }
  ophalen_brengen: null,   // alleen als deze soort in Instellingen aan staat
  // Het bedankscherm na het indienen (breed beeld boven "Wat gebeurt er nu?").
  bedankt: null,           // { src: '/aanvraag/beelden/bedankt.webp', alt: { nl: '...', en: '...' } }
};
