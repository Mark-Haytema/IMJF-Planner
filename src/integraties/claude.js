// Claude (Anthropic): een voorstel voor dynamisch plannen. Welke regio krijgt op welke dag met welke monteur een rit?
// De kern (src/dynamisch.js) telt de vraag, maakt de invoer, keurt elk voorstel zakelijk na en voert het uit; valt Claude uit,
// dan beslissen daar ingebouwde regels. Deze module doet alleen de aanroep: van invoer (alleen aantallen, monteurs als nummer,
// geen persoonsgegevens) naar een voorstel waarvan de vorm is gecontroleerd.
//
//   claudeStaatAan()                         true als stand('claude') 'echt' is en er een sleutel is
//   vraagRitvoorstel(invoer, { tijdslimiet_ms })
//       -> { ritten: [{ datum, monteur_id, regio_ids, reden }], toelichting, model, tokens: { in, uit }, duur_ms }
//       gooit alleen ClaudeFout (.code: 'uit' | 'sleutel' | 'geweigerd' | 'tijd' | 'antwoord' | 'fout'); meldingen in gewone taal,
//       nooit een sleutel of ruwe tekst van de dienst.
//   testVerbinding(waarden)                  de verbindingstest voor Instellingen > Koppelingen (zie beschrijvingen.js)
//
// Sleutel, adres en model komen uit waardenVan('claude') (scherm vóór omgeving). Het adres staat in productie vast op
// https://api.anthropic.com; in tests wijst het naar een nepdienst. De aanroep gaat via de officiële SDK; die gebruikt zijn
// eigen fetch en niet veiligVerzoek, daarom eerst controleerBestemming en een vast adres.
import Anthropic from '@anthropic-ai/sdk';
import { stand, logAanroep } from './gedeeld.js';
import { waardenVan, wisGeheimen, controleerBestemming } from '../koppelingen.js';
import { TestFout } from './beschrijvingen.js';

export const STANDAARD_MODEL = 'claude-opus-5-5';
const TIJDSLIMIET_MS = 60_000;
const MAX_RITTEN = 40;

export class ClaudeFout extends Error {
  constructor(melding, code = 'fout') { super(melding); this.name = 'ClaudeFout'; this.code = code; }
}

// Een modelnaam zoals Anthropic die gebruikt (letters, cijfers, punt, streep). Komt in een adres terecht, dus streng.
const geldigModel = m => /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,99}$/.test(m);
const modelVan = waarden => String(waarden.model || '').trim() || STANDAARD_MODEL;

export function claudeStaatAan() {
  return stand('claude') === 'echt' && !!waardenVan('claude').waarden.sleutel;
}

// logLevel 'off': de SDK schrijft zelf niets naar de console (geen kopregels, geen fouttekst van buiten).
const maakClient = ({ sleutel, adres }, { timeout, maxRetries }) =>
  new Anthropic({ apiKey: sleutel, baseURL: adres, timeout, maxRetries, logLevel: 'off' });

// ---- Wat Claude terug moet geven (structured outputs) --------------------------------------------------------------
// Elk object additionalProperties: false en alle velden verplicht; geen minimum, maxLength en dergelijke (niet ondersteund).
// De grenzen (lengte, aantal) controleert controleerVorm hieronder.
export const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ritten', 'toelichting'],
  properties: {
    ritten: {
      type: 'array',
      description: 'De ritten die open moeten. Leeg als er niets zinnigs open te zetten is.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['datum', 'monteur_id', 'regio_ids', 'reden'],
        properties: {
          datum: { type: 'string', description: 'De dag als JJJJ-MM-DD, precies zoals in dagen.' },
          monteur_id: { type: 'integer', description: 'Het nummer van de monteur, precies zoals in dagen bij die datum.' },
          regio_ids: { type: 'array', items: { type: 'integer' }, description: 'De id van elke regio die de rit doet.' },
          reden: { type: 'string', description: 'Eén zin voor kantoor, met de aantallen.' },
        },
      },
    },
    toelichting: { type: 'string', description: 'Een of twee zinnen over het geheel, of waarom er niets open gaat.' },
  },
};

// ---- De systeemopdracht ---------------------------------------------------------------------------------------------
export const SYSTEEM = `Je helpt de planner van IkMaakJeFiets. IkMaakJeFiets repareert fietsen (vooral e-bikes en bakfietsen) bij klanten op locatie in de regio Amsterdam. Elke monteur rijdt per werkdag één rit door een of meer regio's en doet onderweg een reeks reparaties. Een rit staat "open" als klanten erop kunnen boeken of als kantoor er wachtende werkorders op kan zetten.

Je taak: bepaal welke regio op welke dag met welke monteur een nieuwe rit krijgt, op basis van hoeveel werk er per regio wacht. Je antwoord is een voorstel. De planner controleert elk voorstel daarna zelf en voert alleen uit wat aan de regels voldoet; een rit die niet klopt valt dus weg. Een goed onderbouwd, voorzichtig voorstel is meer waard dan een vol voorstel.

## De invoer
Je krijgt één JSON-object. Er staan geen namen, adressen of andere persoonsgegevens in; monteurs zijn alleen een nummer.
- vandaag: de datum van vandaag (JJJJ-MM-DD).
- regels.min_per_rit: hoeveel wachtende werkorders er minstens in de regio's van een rit samen moeten zijn voordat die rit open mag.
- regels.max_wacht_dagen: hoe lang een klant hooguit zou moeten wachten. Een regio waar de oudste werkorder deze grens nadert of voorbij is, verdient voorrang.
- regels.combineer_km: regio's waarvan het midden verder dan dit uit elkaar ligt horen niet samen in één rit.
- regels.eerste_dag en regels.laatste_dag: de periode waarin nieuwe ritten mogen vallen.
- regios: per regio:
  - id en naam;
  - wachtend: werkorders in deze regio die op een plek wachten;
  - waarvan_in_beoordeling: hoeveel daarvan kantoor nog beoordeelt (ze tellen mee, maar zijn iets minder zeker);
  - fast_lane: hoeveel daarvan Fast Lane hebben (de klant betaalt voor voorrang);
  - oudste_wacht_dagen: hoeveel dagen de oudste wachtende werkorder al wacht;
  - werk_min: de geschatte werktijd van de wachtenden samen, in minuten;
  - vrije_plekken: plekken die in al geplande ritten door deze regio nog vrij zijn;
  - tekort: werkorders die nog geen plek hebben (wachtend min vrije_plekken). Dit getal telt voor de beslissing;
  - buren: regio's die in de buurt liggen, elk met id en de afstand in km.
- dagen: de combinaties van dag en monteur die nog vrij zijn: datum, weekdag, monteur_id, capaciteit (hoeveel werkorders een rit van die monteur hooguit kan doen) en werk (welk soort werk die monteur die dag doet; "alles" is elk soort).
- open_ritten: ritten die al open staan (datum, monteur_id, regio_ids, stops die al gevuld zijn, capaciteit, en of de rit eerder dynamisch is geopend). Ter informatie: hun vrije plekken zitten al in vrije_plekken en tekort.

## De regels, en waarom
1. Zet een rit alleen open als het tekort in zijn regio's samen minstens regels.min_per_rit is. Een halflege rit kost een monteur een hele dag voor weinig werk; de eigenaar wil die niet.
2. Haalt één regio het minimum niet, combineer hem dan met een of meer buren uit buren, zodat ze samen wel genoeg hebben. Kies daarbij de dichtstbijzijnde buren en geen combinaties over grote afstand (verder dan regels.combineer_km), want de monteur verliest dan zijn dag in het verkeer. Combineer alleen regio's die in elkaars buren staan.
3. Kies dag en monteur alleen uit dagen, en gebruik elke combinatie van datum en monteur_id hooguit één keer: een monteur rijdt één rit per dag.
4. Houd rekening met capaciteit: een rit met capaciteit 9 dekt hooguit 9 wachtenden. Blijft er in dezelfde regio's daarna nog minstens min_per_rit over, dan mag er een tweede rit (op een andere dag of met een andere monteur); anders niet, om dezelfde reden als regel 1.
5. Wie het langst wacht en Fast Lane gaan voor: die regio's krijgen eerder een rit en een vroegere dag. Kies in het algemeen een vroege dag, zodat klanten niet langer wachten dan nodig. Kost het niets, spreid dan over monteurs en dagen, zodat niet één monteur alles krijgt en er ruimte blijft voor werk dat nog binnenkomt.
6. Is er niets zinnigs open te zetten, geef dan een lege lijst ritten en zeg in toelichting waarom, met de aantallen (bijvoorbeeld: "Noord heeft 3 wachtenden, 2 te weinig voor een rit; geen buur om mee te combineren."). Een lege lijst is een goed antwoord als de regels geen rit toelaten; de planner wacht dan op meer aanvragen.

## Het antwoord
Geef alleen het JSON-object volgens het schema:
- ritten: per rit datum (JJJJ-MM-DD, uit dagen), monteur_id (uit dagen bij die datum), regio_ids (de id's uit regios) en reden: één korte zin voor kantoor met de aantallen, bijvoorbeeld "7 wachtenden in Zuid en Oost, oudste wacht 6 dagen, 1 Fast Lane.".
- toelichting: een of twee zinnen over het geheel: wat je openzet en wat je bewust laat liggen.
Schrijf in het Nederlands, zakelijk en kort.`;

// ---- De vorm van het antwoord nalopen -------------------------------------------------------------------------------
const schoon = (t, max) => wisGeheimen(String(t).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(), 'claude', { patronen: false }).slice(0, max);
const isDatum = d => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};
const isId = n => Number.isSafeInteger(n) && n > 0;

/** Controleert de vorm (niet de inhoud: die doet src/dynamisch.js). Gooit ClaudeFout 'antwoord'. */
export function controleerVorm(d) {
  const fout = m => new ClaudeFout(`Het antwoord van Claude heeft niet de afgesproken vorm (${m}).`, 'antwoord');
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw fout('geen object');
  if (!Array.isArray(d.ritten)) throw fout('geen lijst met ritten');
  if (typeof d.toelichting !== 'string') throw fout('geen toelichting');
  if (d.ritten.length > MAX_RITTEN) throw fout(`meer dan ${MAX_RITTEN} ritten`);
  const ritten = d.ritten.map((r, i) => {
    const n = `rit ${i + 1}`;
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw fout(`${n} is geen object`);
    if (!isDatum(r.datum)) throw fout(`${n}: datum is geen JJJJ-MM-DD`);
    if (!isId(r.monteur_id)) throw fout(`${n}: monteur_id is geen geheel getal`);
    if (!Array.isArray(r.regio_ids) || !r.regio_ids.length || !r.regio_ids.every(isId)) throw fout(`${n}: regio_ids zijn geen gehele getallen`);
    if (typeof r.reden !== 'string') throw fout(`${n}: reden is geen tekst`);
    return { datum: r.datum, monteur_id: r.monteur_id, regio_ids: [...new Set(r.regio_ids)], reden: schoon(r.reden, 300) };
  });
  return { ritten, toelichting: schoon(d.toelichting, 600) };
}

/** De tekst van het antwoord: de tekstblokken na de laatste wissel naar een ander model (server-side fallback). */
function tekstVan(content) {
  const blokken = Array.isArray(content) ? content : [];
  let start = 0;
  blokken.forEach((b, i) => { if (b?.type === 'fallback') start = i + 1; });
  return blokken.slice(start).filter(b => b?.type === 'text').map(b => b.text).join('');
}

/** Zet een fout van de SDK om in een ClaudeFout. Meest specifiek eerst; geen tekst van buiten in de melding. */
function vertaalFout(e) {
  if (e instanceof ClaudeFout) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return new ClaudeFout(`Claude weigert de sleutel (${e.status}). Controleer de sleutel bij Instellingen > Koppelingen.`, 'sleutel');
  if (e instanceof Anthropic.RateLimitError) return new ClaudeFout('Claude krijgt te veel verzoeken (429). Probeer het later opnieuw.', 'fout');
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ClaudeFout('Claude antwoordt niet op tijd.', 'tijd');
  if (e instanceof Anthropic.APIConnectionError) return new ClaudeFout('Claude is niet bereikbaar.', 'fout');
  if (e instanceof Anthropic.NotFoundError) return new ClaudeFout('Claude kent het gekozen model niet (404). Controleer het model bij Instellingen > Koppelingen.', 'fout');
  if (e instanceof Anthropic.APIError) return new ClaudeFout(e.status ? `Claude gaf een fout terug (status ${e.status}).` : 'Claude gaf een fout terug.', 'fout');
  if (e instanceof TestFout) return new ClaudeFout(e.message, 'fout'); // controleerBestemming: eigen tekst
  return new ClaudeFout('Het voorstel van Claude kon niet worden opgehaald.', 'fout');
}

/**
 * Vraagt Claude om een ritvoorstel. `invoer` is het object dat src/dynamisch.js maakt (zie SYSTEEM); het gaat ongewijzigd
 * als JSON mee. Gooit alleen ClaudeFout.
 */
export async function vraagRitvoorstel(invoer, { tijdslimiet_ms = TIJDSLIMIET_MS } = {}) {
  if (stand('claude') !== 'echt') throw new ClaudeFout('Claude staat uit (Instellingen > Koppelingen).', 'uit');
  const { waarden } = waardenVan('claude');
  if (!waarden.sleutel) throw new ClaudeFout('Er is geen sleutel voor Claude ingevuld (Instellingen > Koppelingen).', 'sleutel');
  const model = modelVan(waarden);
  if (!geldigModel(model)) throw new ClaudeFout('De naam van het model voor Claude is ongeldig (Instellingen > Koppelingen).', 'fout');

  const begin = performance.now();
  const duur = () => Math.round(performance.now() - begin);
  let uitkomst = null;
  try {
    let inhoud;
    try { inhoud = JSON.stringify(invoer); } catch { throw new ClaudeFout('De invoer voor Claude is niet als JSON te schrijven.', 'fout'); }
    await controleerBestemming(waarden.adres);
    const client = maakClient(waarden, { timeout: tijdslimiet_ms, maxRetries: 1 });
    const antwoord = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEEM,
      messages: [{ role: 'user', content: inhoud }],
    });
    if (antwoord?.stop_reason === 'refusal') throw new ClaudeFout('Claude weigerde dit verzoek te beantwoorden.', 'geweigerd');
    if (antwoord?.stop_reason === 'max_tokens') throw new ClaudeFout('Het antwoord van Claude was te lang en is afgebroken.', 'antwoord');
    let ruw;
    try { ruw = JSON.parse(tekstVan(antwoord?.content)); } catch { throw new ClaudeFout('Het antwoord van Claude is geen geldige JSON.', 'antwoord'); }
    const voorstel = controleerVorm(ruw);
    uitkomst = {
      ...voorstel,
      model: typeof antwoord.model === 'string' && geldigModel(antwoord.model) ? antwoord.model : model,
      tokens: { in: Number(antwoord.usage?.input_tokens) || 0, uit: Number(antwoord.usage?.output_tokens) || 0 },
      duur_ms: duur(),
    };
    await logAanroep({ dienst: 'claude', wat: 'ritvoorstel', stand: 'echt', uitkomst: 'gelukt', duur_ms: uitkomst.duur_ms });
    return uitkomst;
  } catch (e) {
    const f = vertaalFout(e);
    // Alleen de code in het log: nooit de invoer, het antwoord of een tekst van buiten.
    await logAanroep({ dienst: 'claude', wat: 'ritvoorstel', stand: 'echt', uitkomst: 'mislukt', duur_ms: duur(), fout: f.code });
    throw f;
  }
}

// ---- De verbindingstest (Instellingen > Koppelingen) ----------------------------------------------------------------
/** Vraagt het gekozen model op. Kost niets: er wordt geen bericht verstuurd. Gooit TestFout. */
export async function testVerbinding(waarden) {
  const model = modelVan(waarden);
  if (!geldigModel(model)) throw new TestFout('De naam van het model is ongeldig. Laat het veld leeg voor claude-opus-5-5.');
  await controleerBestemming(waarden.adres);
  try {
    const info = await maakClient(waarden, { timeout: 10_000, maxRetries: 0 }).models.retrieve(model);
    const naam = String(info?.display_name || info?.id || model).replace(/[^\p{L}\p{N} ._:()-]/gu, '').slice(0, 80) || model;
    return { ok: true, melding: `Werkt: model ${naam} gevonden.` };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new TestFout(`Sleutel geweigerd (${e.status})`, 'geweigerd');
    if (e instanceof Anthropic.NotFoundError) throw new TestFout(`Model ${model} bestaat niet voor deze sleutel (404). Laat het veld model leeg voor claude-opus-5-5.`);
    if (e instanceof Anthropic.RateLimitError) throw new TestFout('De dienst vraagt om even te wachten (429). Probeer het over een minuut opnieuw.');
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new TestFout('Dienst antwoordt niet binnen 10 seconden.', 'onbereikbaar');
    if (e instanceof Anthropic.APIConnectionError) throw new TestFout('Dienst niet bereikbaar.', 'onbereikbaar');
    if (e instanceof Anthropic.APIError) throw new TestFout(e.status >= 500 ? `Storing bij de dienst (${e.status}). Probeer het later opnieuw.` : `Onverwacht antwoord van de dienst (${e.status ?? 'onbekend'}).`);
    throw new TestFout('Testen is niet gelukt.');
  }
}
