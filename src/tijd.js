// Alle planning rekent in lokale tijd (Europe/Amsterdam): een datum als 'JJJJ-MM-DD'
// en een tijdstip als minuten na middernacht. Dat voorkomt tijdzonefouten.
const TZ = 'Europe/Amsterdam';
let vasteKlok = null;

/** Alleen voor tests: zet de klok vast op bv. '2026-11-16T10:00'. */
export function zetKlok(tekst) { vasteKlok = tekst; }

/** Lokale datum en minuut (Europe/Amsterdam) van een tijdstip. */
export function lokaal(moment) {
  const delen = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(moment)).map(p => [p.type, p.value]));
  return { datum: `${delen.year}-${delen.month}-${delen.day}`, min: Number(delen.hour) * 60 + Number(delen.minute) };
}

export function nu() {
  if (vasteKlok) {
    const [d, t] = vasteKlok.split('T');
    const [u, m] = t.split(':').map(Number);
    return { datum: d, min: u * 60 + m };
  }
  return lokaal(new Date());
}

/** Het tijdstip (Date) dat bij een lokale datum en minuut hoort. */
export function vanLokaal(datum, min = 0) {
  const gok = new Date(`${datum}T00:00:00Z`).getTime() + min * 60_000;
  // Het verschil tussen UTC en Amsterdam op dat moment (een of twee uur).
  const l = lokaal(gok);
  return new Date(gok - (new Date(`${l.datum}T00:00:00Z`).getTime() + l.min * 60_000 - gok));
}

/** Het huidige tijdstip als Date, voor tijdstempels in de database. Volgt in tests de nepklok, anders dan now(). */
export function nuMoment() {
  if (!vasteKlok) return new Date();
  const n = nu();
  return vanLokaal(n.datum, n.min);
}

export function datumPlus(datum, dagen) {
  const d = new Date(datum + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + dagen);
  return d.toISOString().slice(0, 10);
}

/** 0 = zondag ... 6 = zaterdag */
export function weekdag(datum) { return new Date(datum + 'T00:00:00Z').getUTCDay(); }

export function minTekst(min) {
  if (min == null) return '';
  const m = Math.round(min);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 'dinsdag 17 november', of in het Engels 'Tuesday 17 November'. */
export function datumTekst(datum, taal = 'nl') {
  const d = new Date(datum + 'T00:00:00Z');
  return taal === 'en' ? `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : `${DAGEN[d.getUTCDay()]} ${d.getUTCDate()} ${MAANDEN[d.getUTCMonth()]}`;
}

const KORT_DAG = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const KORT_MAAND = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
/** Een tijdstip kort en leesbaar: 'vandaag 14:05', 'gisteren 09:10' of 'wo 25 nov 16:20'. */
export function momentTekst(moment) {
  const l = lokaal(moment), n = nu();
  if (l.datum === n.datum) return `vandaag ${minTekst(l.min)}`;
  if (l.datum === datumPlus(n.datum, -1)) return `gisteren ${minTekst(l.min)}`;
  const d = new Date(l.datum + 'T00:00:00Z');
  return `${KORT_DAG[d.getUTCDay()]} ${d.getUTCDate()} ${KORT_MAAND[d.getUTCMonth()]} ${minTekst(l.min)}`;
}

/** Paaszondag volgens de Gregoriaanse rekenregel. */
function pasen(jaar) {
  const a = jaar % 19, b = Math.floor(jaar / 100), c = jaar % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const maand = Math.floor((h + l - 7 * m + 114) / 31), dag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${jaar}-${String(maand).padStart(2, '0')}-${String(dag).padStart(2, '0')}`;
}

/**
 * Naam van de feestdag, of null. Geteld worden de dagen waarop bijna niemand werkt:
 * Nieuwjaarsdag, Pasen, Koningsdag, Hemelvaartsdag, Pinksteren en Kerst. Goede Vrijdag en Bevrijdingsdag niet.
 */
export function feestdag(datum) {
  const jaar = Number(datum.slice(0, 4)), p = pasen(jaar);
  const koningsdag = weekdag(`${jaar}-04-27`) === 0 ? `${jaar}-04-26` : `${jaar}-04-27`;
  const dagen = {
    [`${jaar}-01-01`]: 'Nieuwjaarsdag', [p]: 'Eerste Paasdag', [datumPlus(p, 1)]: 'Tweede Paasdag', [koningsdag]: 'Koningsdag',
    [datumPlus(p, 39)]: 'Hemelvaartsdag', [datumPlus(p, 49)]: 'Eerste Pinksterdag', [datumPlus(p, 50)]: 'Tweede Pinksterdag',
    [`${jaar}-12-25`]: 'Eerste Kerstdag', [`${jaar}-12-26`]: 'Tweede Kerstdag',
  };
  return dagen[datum] || null;
}
