// Teksten van de klantpagina's in het Nederlands en het Engels.
// t(taal)('sleutel', ...waarden) geeft de tekst; {0}, {1} worden vervangen door de waarden.
const NL = {
  laden: 'Laden...',
  taal_wissel: 'English',
  // planportaal (je-vorm, net als de rest van IkMaakJeFiets)
  plan_titel: 'Wanneer mogen we langskomen?', plan_titel_ophalen: 'Wanneer mogen we je fiets ophalen?', plan_titel_afleveren: 'Wanneer mogen we je fiets brengen?', afspraak_titel: 'Je afspraak',
  komt_naar: 'Onze monteur komt naar ', komt_naar_ophalen: 'We halen je fiets op bij ', komt_naar_afleveren: 'We brengen je fiets naar ', uw_adres: 'je adres',
  gepland_op: 'Gepland op', tussen: 'Tussen ', uur_later: '. De dag ervoor krijg je een tijdvak van een uur.',
  volgen: 'Afspraak volgen', agenda: 'Zet in agenda', afzeggen: 'Afspraak afzeggen',
  adres_onbekend: 'We konden je adres niet automatisch vinden. We nemen contact met je op om de afspraak in te plannen.',
  kies: 'Kies een dag en tijdvak', verzetten: 'Afspraak verzetten',
  geen_plek: 'Er zijn nu geen vrije momenten bij jou in de buurt.',
  per_buurt: 'We plannen onze ritten per buurt. Zodra er bij jou in de buurt een rit open gaat, krijg je een bericht en kies je hier een dag.',
  geen_plek_verzet: 'Er zijn nu geen andere vrije momenten bij jou in de buurt. Je afspraak blijft staan zoals hij is.',
  seintje: 'Geef me een seintje als er plek komt', seintje_aan: 'Je krijgt een e-mail zodra er een moment vrij is.', seintje_uit: 'Toch geen seintje',
  vol: 'Een doorgestreept tijdvak is vol.', vol_kort: 'vol', uw_keuze: 'je afspraak',
  niet_meer: 'Deze afspraak kun je niet meer online verzetten. Komt hij niet uit? Neem dan contact met ons op.',
  bevestig_knop: 'Bevestig afspraak', bezig: 'Een moment...', vast: 'Je afspraak staat vast. Je krijgt een bevestiging per e-mail.',
  afzeg_vraag: 'Weet je zeker dat je de afspraak wilt afzeggen? Je kunt daarna een nieuw moment kiezen.',
  afgezegd: 'Je afspraak is afgezegd. Hieronder kun je een nieuw moment kiezen.',
  opmerking_titel: 'Iets wat we moeten weten?', opmerking_hulp: 'Bijvoorbeeld waar de fiets staat of waar we moeten aanbellen.',
  opslaan: 'Opslaan', opgeslagen: 'Opgeslagen', whatsapp: 'Vragen? Stuur ons een WhatsApp',
  // het oogje boven de kop: wat voor bezoek het is
  soort_stop: 'Fietsreparatie op locatie', soort_ophalen: 'Fiets ophalen', soort_afleveren: 'Fiets brengen',
  fout_titel: 'Dat ging niet goed',
  // hoeveel woorden aan het eind van een kop in de merkkleur staan (zie kopDelen)
  nadruk: { kop_onderweg: 2, kop_klaar_afleveren: 2, kop_mislukt: 2 },
  // volgpagina
  haltes: ['Gekozen', 'Ingepland', 'Onderweg', 'Bij jou', 'Klaar'], stap: 'Stap {0} van 5: {1}',
  kop_geen: 'Er staat nog geen afspraak', kop_gepland: 'Je afspraak staat gepland', kop_onderweg: 'We zijn onderweg naar jou',
  kop_bij_u: 'We zijn er', kop_klaar: 'Je fiets is klaar', kop_klaar_ophalen: 'Je fiets is opgehaald', kop_klaar_afleveren: 'Je fiets is weer thuis', kop_mislukt: 'Het bezoek is niet gelukt', kop_geannuleerd: 'Deze afspraak is geannuleerd',
  verwacht: 'Verwachte aankomst', rond: 'rond {0}', volgende: 'Jij bent de volgende stop.',
  nog_een: 'Nog 1 adres voor jou. Dit tijdvak kan nog iets verschuiven.', nog_meer: 'Nog {0} adressen voor jou. Dit tijdvak kan nog iets verschuiven.',
  kan_schuiven: 'Dit tijdvak kan nog iets verschuiven.', bezoek_op: 'Bezoek op {0}',
  ziet_hier: '. De dag ervoor zie je hier een tijdvak van een uur.',
  contact_nieuw: 'We nemen contact met je op voor een nieuwe afspraak.', plannen: 'Afspraak plannen',
  uw_monteur: 'Bij jou komt: {0}', ververst: 'Deze pagina ververst vanzelf.',
  hoe_ging: 'Hoe ging het?', sterren: 'Aantal sterren', ster: '{0} ster', sterren_n: '{0} sterren',
  opmerking: 'Opmerking', opmerking_vraag: 'Wil je er iets bij vertellen? (mag leeg blijven)',
  kies_sterren: 'Kies eerst een aantal sterren.', versturen: 'Beoordeling versturen', bedankt: 'Bedankt voor je beoordeling',
  review_titel: 'Help je ons verder?', review_tekst: 'Met een review op Google help je andere fietsers ons te vinden. Het kost één minuut.', review_knop: 'Schrijf een Google-review', review_nee: 'Nee, bedankt',
  kaart_titel: 'Kaart: waar de monteur nu is', kaart_monteur: 'De monteur', kaart_jij: 'Jouw adres',
};
const EN = {
  laden: 'Loading...',
  taal_wissel: 'Nederlands',
  plan_titel: 'When can we come by?', afspraak_titel: 'Your appointment',
  komt_naar: 'Our mechanic will come to ', uw_adres: 'your address',
  gepland_op: 'Scheduled for', tussen: 'Between ', uur_later: '. The day before the visit you will get a one-hour window.',
  volgen: 'Follow appointment', agenda: 'Add to calendar', afzeggen: 'Cancel appointment',
  adres_onbekend: 'We could not find your address automatically. We will contact you to schedule the appointment.',
  kies: 'Pick a day and time slot', verzetten: 'Reschedule',
  geen_plek: 'There are no free slots in your area right now.',
  per_buurt: 'We plan our routes by neighbourhood. As soon as a route opens up near you, we will send you a message and you can choose a day here.',
  geen_plek_verzet: 'There are no other free slots in your area right now. Your appointment stays as it is.',
  seintje: 'Let me know when a slot opens up', seintje_aan: 'You will get an e-mail as soon as a slot is available.', seintje_uit: 'No need to notify me',
  vol: 'A crossed-out slot is full.', vol_kort: 'full', uw_keuze: 'your appointment',
  niet_meer: 'This appointment can no longer be rescheduled online. If it does not suit you, please contact us.',
  bevestig_knop: 'Confirm appointment', bezig: 'One moment...', vast: 'Your appointment is confirmed. You will receive a confirmation by e-mail.',
  afzeg_vraag: 'Are you sure you want to cancel the appointment? You can pick a new moment afterwards.',
  afgezegd: 'Your appointment has been cancelled. You can pick a new moment below.',
  opmerking_titel: 'Anything we should know?', opmerking_hulp: 'For example where the bike is, or which doorbell to ring.',
  opslaan: 'Save', opgeslagen: 'Saved', whatsapp: 'Questions? Send us a WhatsApp',
  soort_stop: 'Bike repair at your door', soort_ophalen: 'Bike pick-up', soort_afleveren: 'Bike delivery',
  fout_titel: 'Something went wrong',
  nadruk: { plan_titel: 2, plan_titel_ophalen: 2, plan_titel_afleveren: 2, kop_geen: 2, kop_onderweg: 2, kop_klaar_ophalen: 2, kop_klaar_afleveren: 2, kop_mislukt: 3 },
  plan_titel_ophalen: 'When can we pick up your bike?', plan_titel_afleveren: 'When can we deliver your bike?', komt_naar_ophalen: 'We will pick up your bike at ', komt_naar_afleveren: 'We will deliver your bike to ',
  kop_klaar_ophalen: 'Your bike has been picked up', kop_klaar_afleveren: 'Your bike is back home',
  haltes: ['Chosen', 'Scheduled', 'On the way', 'With you', 'Done'], stap: 'Step {0} of 5: {1}',
  kop_geen: 'No appointment scheduled yet', kop_gepland: 'Your appointment is scheduled', kop_onderweg: 'We are on our way to you',
  kop_bij_u: 'We have arrived', kop_klaar: 'Your bike is ready', kop_mislukt: 'The visit did not succeed', kop_geannuleerd: 'This appointment has been cancelled',
  verwacht: 'Expected arrival', rond: 'around {0}', volgende: 'You are the next stop.',
  nog_een: '1 more address before you. This window may still shift a little.', nog_meer: '{0} more addresses before you. This window may still shift a little.',
  kan_schuiven: 'This window may still shift a little.', bezoek_op: 'Visit on {0}',
  ziet_hier: '. The day before the visit you will see a one-hour window here.',
  contact_nieuw: 'We will contact you for a new appointment.', plannen: 'Schedule appointment',
  uw_monteur: 'Your mechanic: {0}', ververst: 'This page refreshes automatically.',
  hoe_ging: 'How did it go?', sterren: 'Number of stars', ster: '{0} star', sterren_n: '{0} stars',
  opmerking: 'Comment', opmerking_vraag: 'Anything you would like to add? (optional)',
  kies_sterren: 'Please pick a number of stars first.', versturen: 'Send rating', bedankt: 'Thank you for your rating',
  review_titel: 'Will you help us out?', review_tekst: 'A Google review helps other cyclists find us. It takes one minute.', review_knop: 'Write a Google review', review_nee: 'No, thanks',
  kaart_titel: 'Map: where the mechanic is now', kaart_monteur: 'The mechanic', kaart_jij: 'Your address',
};

export function t(taal) {
  const boek = taal === 'en' ? EN : NL;
  return (sleutel, ...waarden) => {
    const tekst = boek[sleutel] ?? NL[sleutel] ?? sleutel;
    return typeof tekst === 'string' ? tekst.replace(/\{(\d)\}/g, (_, i) => waarden[i] ?? '') : tekst;
  };
}

/** Splitst een kop in het begin en de laatste n woorden; die laatste komen in de merkkleur (<em> in de h1). */
export function kopDelen(tekst, n = 1) {
  const woorden = String(tekst).split(' ');
  if (woorden.length <= n) return ['', tekst];
  return [woorden.slice(0, -n).join(' '), woorden.slice(-n).join(' ')];
}
