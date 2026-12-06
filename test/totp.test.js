// v2: de tweede stap voor kantoor (src/totp.js en src/routes/kantoor-tweestap.js). De rekenkern tegen de testvectoren
// uit RFC 4226 en RFC 6238; daarna het inloggen met een code, herstelcodes, uitzetten en herstellen door een beheerder.
// Het tweede deel draait tegen een echte PostgreSQL-database. Let op: de test maakt de opgegeven database leeg.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const heeftDb = !!process.env.DATABASE_URL;
process.env.ADMIN_PASSWORD = 'test-wachtwoord';
process.env.PORTAL_API_KEY = 'test-sleutel';
process.env.SESSION_SECRET = 'test-geheim';
process.env.PORTAAL_BRON = 'uit';
delete process.env.SMTP_URL;

const totp = await import('../src/totp.js');
let server, basis, db;
const cookies = {};

async function roep(pad, { method, body, als } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (als) headers.Cookie = cookies[als];
  const res = await fetch(basis + pad, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

before(async () => {
  if (!heeftDb) return;
  db = await import('../src/db.js');
  await db.db().query('DROP TABLE IF EXISTS dynamiek_rondes, monteurberichten, geblokkeerd, voertuigen, fouten, meldingen, toestand, gebruikers, gebeurtenissen, weekindeling, afwezigheid, fotos, berichten, posities, werkorders, ritten, werksoorten, regios, monteurs, organisaties CASCADE');
  const { maakApp } = await import('../src/server.js');
  const app = await maakApp();
  await new Promise(klaar => { server = app.listen(0, klaar); });
  basis = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (!heeftDb) return; server?.close(); await db.sluit(); });

test('HOTP volgens RFC 4226 (bijlage D)', () => {
  const sleutel = Buffer.from('12345678901234567890');
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => totp.hotp(sleutel, i)),
    ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']);
});

test('TOTP volgens RFC 6238 (bijlage B): SHA1, SHA256 en SHA512, acht cijfers', () => {
  const sleutels = {
    sha1: Buffer.from('12345678901234567890'),
    sha256: Buffer.from('12345678901234567890123456789012'),
    sha512: Buffer.from('1234567890123456789012345678901234567890123456789012345678901234'),
  };
  const vectoren = [
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ];
  for (const [sec, ...codes] of vectoren) {
    ['sha1', 'sha256', 'sha512'].forEach((alg, i) =>
      assert.equal(totp.code(sleutels[alg], totp.stapVan(sec * 1000), { cijfers: 8, algoritme: alg }), codes[i], `${alg} op ${sec}`));
  }
});

test('base32, het otpauth-adres en het versleuteld bewaren', () => {
  assert.equal(totp.base32(Buffer.from('12345678901234567890')), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(totp.vanBase32('gezd gnbv gy3t qojq gezd gnbv gy3t qojq'), Buffer.from('12345678901234567890'));
  assert.throws(() => totp.vanBase32('niet-1-base32!'), /base32/);
  const g = totp.maakGeheim();
  assert.match(g, /^[A-Z2-7]{32}$/);
  assert.equal(totp.otpauthAdres({ geheim: 'ABC', account: 'anna@example.com' }),
    'otpauth://totp/IkMaakJeFiets%3Aanna%40example.com?secret=ABC&issuer=IkMaakJeFiets&algorithm=SHA1&digits=6&period=30');
  const verborgen = totp.verberg(g);
  assert.ok(!verborgen.includes(g));
  assert.equal(totp.onthul(verborgen), g);
  assert.equal(totp.onthul(verborgen.slice(0, -2) + 'xx'), null, 'gewijzigd: niet te lezen');
  assert.equal(totp.onthul('onzin'), null);
});

test('een code controleren: één stap speling, geen hergebruik', () => {
  const g = totp.maakGeheim(), moment = 1_800_000_000_000, stap = totp.stapVan(moment);
  const c = s => totp.code(g, s);
  assert.deepEqual(totp.controleer(g, c(stap), { moment }), { ok: true, stap });
  assert.deepEqual(totp.controleer(g, c(stap - 1), { moment }), { ok: true, stap: stap - 1 });
  assert.deepEqual(totp.controleer(g, c(stap + 1), { moment }), { ok: true, stap: stap + 1 });
  assert.equal(totp.controleer(g, c(stap - 2), { moment }).ok, false);
  assert.equal(totp.controleer(g, c(stap + 2), { moment }).ok, false);
  assert.equal(totp.controleer(g, c(stap), { moment, laatsteStap: stap }).ok, false, 'dezelfde code werkt maar één keer');
  assert.equal(totp.controleer(g, c(stap - 1), { moment, laatsteStap: stap }).ok, false, 'en een oudere ook niet meer');
  assert.equal(totp.controleer(g, c(stap + 1), { moment, laatsteStap: stap }).ok, true);
  assert.equal(totp.controleer(g, `${c(stap).slice(0, 3)} ${c(stap).slice(3)}`, { moment }).ok, true, 'spaties mogen');
  for (const fout of ['', '12345', '1234567', 'abcdef', null]) assert.equal(totp.controleer(g, fout, { moment }).ok, false);
});

test('herstelcodes: alleen hashes bewaren, elke code één keer', () => {
  const { codes, hashes } = totp.maakHerstelcodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  assert.ok(codes.every(c => /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/.test(c)));
  assert.ok(hashes.every(h => /^[0-9a-f]{64}$/.test(h) && !codes.includes(h)));
  const over = totp.gebruikHerstelcode(hashes, codes[3].toUpperCase().replace(/-/g, ' '));
  assert.equal(over.length, 9);
  assert.equal(totp.gebruikHerstelcode(over, codes[3]), null);
  assert.equal(totp.gebruikHerstelcode(hashes, 'aaaa-bbbb-cccc'), null);
});

test('kantoor: inloggen met de tweede stap', { skip: !heeftDb && 'DATABASE_URL niet gezet' }, async t => {

  let geheim, herstel, anna;
  const ANNA = { email: 'anna@example.com', wachtwoord: 'een-lang-wachtwoord' };
  // De volgende code die nog niet is gebruikt: na het aanzetten is de stap van nu al gebruikt; een stap verder mag (speling).
  const volgende = () => totp.code(geheim, totp.stapVan() + 1);

  await t.test('aanzetten: geheim tonen, bevestigen met een code, herstelcodes één keer', async () => {
    cookies.baas = (await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).cookie;
    anna = (await roep('/api/beheer/gebruikers', { als: 'baas', body: { naam: 'Anna', rol: 'planner', ...ANNA } })).data;
    assert.equal((await roep('/api/beheer/tweestap/start', { als: 'baas', body: {} })).status, 409, 'het gedeelde wachtwoord heeft geen eigen account');
    assert.equal((await roep('/api/beheer/tweestap/start', { body: {} })).status, 401);
    const login = await roep('/api/beheer/login', { body: ANNA });
    assert.deepEqual([login.status, login.data.rol], [200, 'planner']);
    cookies.anna = login.cookie;
    assert.deepEqual((await roep('/api/beheer/tweestap', { als: 'anna' })).data, { naam: 'Anna', rol: 'planner', eigen_account: true, actief: false, herstelcodes_over: 0 });
    const start = (await roep('/api/beheer/tweestap/start', { als: 'anna', body: {} })).data;
    geheim = start.geheim;
    assert.match(start.otpauth, /^otpauth:\/\/totp\/IkMaakJeFiets%3Aanna%40example\.com\?secret=/);
    const [rij] = await db.q('SELECT totp_geheim, totp_actief FROM gebruikers WHERE id=$1', [anna.id]);
    assert.deepEqual([rij.totp_actief, rij.totp_geheim.includes(geheim)], [false, false], 'versleuteld bewaard, nog niet aan');
    assert.equal((await roep('/api/beheer/tweestap/bevestig', { als: 'anna', body: { code: '000000' } })).status, 400);
    const aan = await roep('/api/beheer/tweestap/bevestig', { als: 'anna', body: { code: totp.code(geheim) } });
    assert.equal(aan.status, 200, JSON.stringify(aan.data));
    herstel = aan.data.herstelcodes;
    assert.equal(herstel.length, 10);
    const [na] = await db.q('SELECT totp_actief, herstelcodes FROM gebruikers WHERE id=$1', [anna.id]);
    assert.equal(na.totp_actief, true);
    assert.ok(!na.herstelcodes.some(h => herstel.includes(h)), 'alleen de hashes');
    assert.equal((await roep('/api/beheer/tweestap/start', { als: 'anna', body: {} })).status, 409, 'staat al aan');
    const lijst = (await roep('/api/beheer/gebruikers', { als: 'baas' })).data;
    assert.equal(lijst.find(g => g.id === anna.id).tweede_stap, true);
  });

  await t.test('inloggen: na het wachtwoord een tussenbewijs, pas met een code een sessie', async () => {
    const stap1 = await roep('/api/beheer/login', { body: ANNA });
    assert.deepEqual([stap1.status, stap1.data.tweede_stap, stap1.cookie], [200, true, undefined], 'nog geen cookie');
    assert.equal((await roep('/api/beheer/ik', { als: 'anna' })).status, 200, 'een sessie van vóór het aanzetten blijft geldig');
    // Het tussenbewijs is geen sessie.
    cookies.nep = `beheer=${encodeURIComponent(stap1.data.bewijs)}`;
    assert.equal((await roep('/api/beheer/ik', { als: 'nep' })).status, 401);
    assert.equal((await roep('/api/beheer/login/code', { body: { bewijs: stap1.data.bewijs, code: '123456' } })).status, 401);
    assert.equal((await roep('/api/beheer/login/code', { body: { bewijs: 'onzin', code: volgende() } })).status, 401);
    const code = volgende();
    const stap2 = await roep('/api/beheer/login/code', { body: { bewijs: stap1.data.bewijs, code } });
    assert.equal(stap2.status, 200, JSON.stringify(stap2.data));
    assert.deepEqual([stap2.data.naam, stap2.data.rol, stap2.data.herstelcodes_over], ['Anna', 'planner', 10]);
    cookies.anna2 = stap2.cookie;
    assert.equal((await roep('/api/beheer/ik', { als: 'anna2' })).data.naam, 'Anna');
    assert.equal((await roep('/api/beheer/login/code', { body: { bewijs: stap1.data.bewijs, code } })).status, 401, 'dezelfde code werkt maar één keer');
  });

  await t.test('herstelcode in plaats van een code; elke herstelcode één keer', async () => {
    const stap1 = await roep('/api/beheer/login', { body: ANNA });
    const ok = await roep('/api/beheer/login/code', { body: { bewijs: stap1.data.bewijs, herstelcode: herstel[0] } });
    assert.deepEqual([ok.status, ok.data.herstelcodes_over], [200, 9]);
    const tweede = await roep('/api/beheer/login/code', { body: { bewijs: stap1.data.bewijs, herstelcode: herstel[0] } });
    assert.equal(tweede.status, 401);
    assert.match(tweede.data.fout || tweede.data.error || JSON.stringify(tweede.data), /herstelcode klopt niet of is al gebruikt/, 'melding over de herstelcode, niet over de app');
    // Nieuwe herstelcodes: met het wachtwoord; de oude vervallen.
    assert.equal((await roep('/api/beheer/tweestap/herstelcodes', { als: 'anna2', body: { wachtwoord: 'fout' } })).status, 401);
    const nieuw = (await roep('/api/beheer/tweestap/herstelcodes', { als: 'anna2', body: { wachtwoord: ANNA.wachtwoord } })).data.herstelcodes;
    assert.equal(nieuw.length, 10);
    const stap = await roep('/api/beheer/login', { body: ANNA });
    assert.equal((await roep('/api/beheer/login/code', { body: { bewijs: stap.data.bewijs, herstelcode: herstel[1] } })).status, 401);
  });

  await t.test('een nieuw wachtwoord maakt een openstaand tussenbewijs ongeldig', async () => {
    const stap1 = await roep('/api/beheer/login', { body: ANNA });
    await roep(`/api/beheer/gebruikers/${anna.id}`, { als: 'baas', method: 'PUT', body: { naam: 'Anna', email: ANNA.email, rol: 'planner', wachtwoord: 'nog-een-lang-wachtwoord' } });
    assert.equal((await roep('/api/beheer/login/code', { body: { bewijs: stap1.data.bewijs, herstelcode: 'x' } })).status, 401);
    ANNA.wachtwoord = 'nog-een-lang-wachtwoord';
  });

  await t.test('uitzetten met het wachtwoord, en herstellen door een beheerder', async () => {
    assert.equal((await roep('/api/beheer/tweestap/uit', { als: 'anna2', body: { wachtwoord: 'fout' } })).status, 401);
    assert.equal((await roep('/api/beheer/tweestap/uit', { als: 'anna2', body: { wachtwoord: ANNA.wachtwoord } })).status, 200);
    const zonder = await roep('/api/beheer/login', { body: ANNA });
    assert.deepEqual([zonder.status, zonder.data.ok, !!zonder.cookie], [200, true, true], 'zonder tweede stap: meteen binnen');
    // Weer aan, en dan zet een beheerder hem uit (telefoon kwijt).
    cookies.anna3 = zonder.cookie;
    geheim = (await roep('/api/beheer/tweestap/start', { als: 'anna3', body: {} })).data.geheim;
    assert.equal((await roep('/api/beheer/tweestap/bevestig', { als: 'anna3', body: { code: totp.code(geheim) } })).status, 200);
    assert.equal((await roep('/api/beheer/login', { body: ANNA })).data.tweede_stap, true);
    assert.equal((await roep(`/api/beheer/gebruikers/${anna.id}/tweestap-herstel`, { als: 'anna3', body: {} })).status, 403, 'alleen een beheerder');
    assert.equal((await roep(`/api/beheer/gebruikers/${anna.id}/tweestap-herstel`, { body: {} })).status, 401);
    assert.equal((await roep(`/api/beheer/gebruikers/${anna.id}/tweestap-herstel`, { als: 'baas', body: {} })).status, 200);
    assert.equal((await roep('/api/beheer/login', { body: ANNA })).data.ok, true);
    // Het gedeelde beheerwachtwoord blijft de noodingang.
    assert.equal((await roep('/api/beheer/login', { body: { wachtwoord: 'test-wachtwoord' } })).status, 200);
  });
});
