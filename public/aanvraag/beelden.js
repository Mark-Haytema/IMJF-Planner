// Eigen foto's van IkMaakJeFiets op het aanvraagformulier: hier staat welk beeld waar hoort. Zet het bestand in
// public/aanvraag/beelden/ (jpg of webp, liefst niet groter dan 200 kB; staand of vierkant werkt het best op de kaarten)
// en vul hieronder het pad in. Leeg (null) = de getekende illustratie; er verschijnt dan nooit een leeg vak.
// `alt` is de beschrijving voor schermlezers (Nederlands en Engels).
// De repository is openbaar: zet hier alleen foto's zonder herkenbare personen, klantgegevens of leesbare merken van anderen,
// tenzij daar toestemming voor is. De huidige vier komen uit de eigen fotomap (FIETS) en zijn daarop uitgezocht.
export const BEELDEN = {
  // De grote keuzekaarten in stap 1.
  op_locatie: { src: '/aanvraag/beelden/op-locatie.jpg', alt: { nl: 'De werkbus van IkMaakJeFiets', en: 'The IkMaakJeFiets service van' } },
  werkplaats: { src: '/aanvraag/beelden/werkplaats.jpg', alt: { nl: 'De werkplaats van IkMaakJeFiets, met banden aan de wand', en: 'The IkMaakJeFiets workshop, with tyres on the wall' } },
  // Alleen te zien als deze soort in Instellingen aan staat.
  ophalen_brengen: { src: '/aanvraag/beelden/ophalen-brengen.jpg', alt: { nl: 'De werkbus van IkMaakJeFiets voor de deur', en: 'The IkMaakJeFiets van at the door' } },
  // Het bedankscherm na het indienen (breed beeld boven "Wat gebeurt er nu?").
  bedankt: { src: '/aanvraag/beelden/bedankt.jpg', alt: { nl: 'Handen van een monteur die remblokken plaatst', en: 'A mechanic fitting brake pads' } },
};
