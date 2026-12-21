'use strict';
// Персональные данные: политика конфиденциальности, согласие при входе, запрос на удаление, удаление владельцем,
// сроки хранения, адрес клиента для ограничений на SMS-коды.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_CANONICAL_HOST', 'PP_SITE_HOST']) delete process.env[k];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-priv-'));
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const erase = require('../server/erase');
const privacy = require('../server/privacy');
let server; let base;

function agent() {
  const jar = {};
  return async (method, url, body, headers = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-PP-CSRF': '1', Cookie: cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const m = c.match(/^(pp_sid|rt_my)=([^;]*)/); if (m) jar[m[1]] = m[2]; }
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; }
    return { status: r.status, body: j };
  };
}
const lastCode = (p) => { const r = db.get("SELECT text FROM sms_log WHERE kind = 'code' AND phone = ? ORDER BY created_at DESC LIMIT 1", p); return r && (r.text.match(/(\d{6})/) || [])[1]; };
async function signIn(a, phone, headers) {
  db.run('DELETE FROM client_codes WHERE phone = ?', phone); // код — раз в минуту на номер
  const r = await a('POST', '/api/my/code', { phone }, headers);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await a('POST', '/api/my/login', { phone, code: lastCode(phone) })).status, 200);
}

before(async () => {
  time.setTestNow('2027-02-01T05:00:00Z');
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

const owner = agent();
let cid;

test('политика: три языка, оператор и ИНН из настроек, проверка ИНН и e-mail', async () => {
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  for (const [l, t] of [['ru', 'Политика конфиденциальности'], ['uz', 'Maxfiylik siyosati'], ['en', 'Privacy policy']]) {
    const r = await fetch(`${base}/privacy?lang=${l}`); const h = await r.text();
    assert.equal(r.status, 200); assert.match(h, new RegExp(`<h1>${t}</h1>`)); assert.match(h, new RegExp(`<html lang="${l}">`));
    assert.equal(h.match(/<section>/g).length, privacy.TEXT[l].s.length, 'все разделы на месте');
  }
  for (const l of ['uz', 'en']) assert.equal(privacy.TEXT[l].s.length, privacy.TEXT.ru.s.length, `${l}: столько же разделов`);
  assert.match(await (await fetch(`${base}/privacy`)).text(), /сервис правильного питания Ritmo \(Наманган\)/, 'без настроек — название сервиса');
  const cfg = (await owner('GET', '/api/state')).body.cfg;
  assert.equal((await owner('PUT', '/api/settings', { ...cfg, legal: { name: 'ИП Каххаров', inn: '12345', email: '' } })).status, 400, 'ИНН — 9 или 14 цифр');
  assert.equal((await owner('PUT', '/api/settings', { ...cfg, legal: { name: 'x', inn: '', email: 'нет-почты' } })).status, 400);
  assert.equal((await owner('PUT', '/api/settings', { ...cfg, legal: { name: 'ИП Каххаров А.', inn: '123 456 789', email: 'data@ritmo-food.uz', addr: 'Наманган, ул. Навои, 1' } })).status, 200);
  const h = await (await fetch(`${base}/privacy`)).text();
  assert.match(h, /ИП Каххаров А\., ИНН 123456789, адрес: Наманган, ул\. Навои, 1/);
  assert.match(h, /href="mailto:data@ritmo-food\.uz"/);
});

test('вход в кабинет = согласие с текущей редакцией; адрес клиента — X-Real-IP, иначе правый в X-Forwarded-For', async () => {
  cid = (await owner('POST', '/api/clients', { first_name: 'Нигора', phone: '+998 90 555 66 77', addr: 'Давлатобод, 5', mark: 'школа' })).body.id;
  const nig = agent();
  await signIn(nig, '998905556677', { 'X-Forwarded-For': '6.6.6.6, 203.0.113.9' });
  assert.equal(db.get('SELECT ip FROM client_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1', '998905556677').ip, '203.0.113.9', 'левый адрес клиент может подделать');
  const c = db.all("SELECT * FROM consents WHERE phone = '998905556677'");
  assert.equal(c.length, 1); assert.equal(c[0].ver, privacy.VERSION); assert.equal(c[0].doc, 'privacy');
  await signIn(nig, '998905556677', { 'X-Real-IP': '198.51.100.4', 'X-Forwarded-For': '6.6.6.6, 203.0.113.9' });
  assert.equal(db.get('SELECT ip FROM client_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1', '998905556677').ip, '198.51.100.4', 'X-Real-IP от Railway — главнее');
  assert.equal(db.get("SELECT count(*) AS n FROM consents WHERE phone = '998905556677'").n, 1, 'та же редакция — одна запись');
});

test('клиент просит удалить данные: владелец видит запрос, может снять его, удаляет — карточка обезличена', async () => {
  const nig = agent();
  await signIn(nig, '998905556677');
  // данные, которые должны исчезнуть
  db.run("INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES ('w1', ?, '2027-02-01', 70, 1, '2027-02-01T05:00:00Z')", cid);
  db.run("INSERT INTO notices(id, client_id, kind, ref, title, body, created_at) VALUES ('n1', ?, 'x', 'r', 'Привет', 'текст', '2027-02-01T05:00:00Z')", cid);
  db.run("INSERT INTO food_logs(id, client_id, date, meal, name, grams, kcal, p, f, c, src, created_at) VALUES ('f1', ?, '2027-02-01', 'lunch', 'Плов', 300, 500, 20, 20, 60, 'own', '2027-02-01T05:00:00Z')", cid);
  const sub = (await owner('POST', '/api/subs', { client_id: cid, plan: 'bal', days: 6, start: '2027-02-02', price: 594000, pay: 'now', method: 'наличные', note: 'без лука' })).body.id;
  let r = await nig('POST', '/api/my/erase', {});
  assert.equal(r.status, 200); assert.ok(r.body.at);
  assert.ok((await nig('GET', '/api/my')).body.erase, 'кабинет показывает «Запрос отправлен»');
  let st = (await owner('GET', '/api/state')).body;
  assert.ok(st.clients.find((c) => c.id === cid).erase_req_at, 'владелец видит запрос');
  assert.equal((await owner('POST', `/api/clients/${cid}/erase/cancel`, {})).status, 200);
  assert.equal((await owner('GET', '/api/state')).body.clients.find((c) => c.id === cid).erase_req_at, null);
  await nig('POST', '/api/my/erase', {});
  assert.equal((await owner('POST', `/api/clients/${cid}/erase`, {})).status, 400, 'нужно подтверждение');
  r = await owner('POST', `/api/clients/${cid}/erase`, { confirm: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = db.get('SELECT * FROM clients WHERE id = ?', cid);
  assert.equal(c.name, erase.ERASED); assert.equal(c.phone, ''); assert.equal(c.addr, ''); assert.equal(c.mark, ''); assert.equal(c.first_name, '');
  assert.ok(c.erased_at && c.deleted_at); assert.equal(c.erase_req_at, null);
  for (const tb of ['weights', 'notices', 'food_logs', 'client_notes']) assert.equal(db.get(`SELECT count(*) AS n FROM ${tb} WHERE client_id = ?`, cid).n, 0, tb);
  assert.equal(db.get('SELECT note FROM subs WHERE id = ?', sub).note, '', 'заметка подписки стёрта');
  assert.equal(db.get('SELECT price FROM subs WHERE id = ?', sub).price, 594000, 'сумма осталась для учёта');
  for (const tb of ['client_sessions', 'consents', 'client_codes']) assert.equal(db.get(`SELECT count(*) AS n FROM ${tb} WHERE phone = '998905556677'`).n, 0, tb);
  assert.equal(db.get("SELECT count(*) AS n FROM sms_log WHERE phone LIKE '%905556677%'").n, 0, 'журнал SMS без номера');
  assert.equal((await nig('GET', '/api/my')).status, 401, 'вход в кабинет закрыт');
  st = (await owner('GET', '/api/state')).body;
  assert.ok(!st.clients.some((x) => x.id === cid), 'в списке клиентов её больше нет');
  assert.equal((await owner('POST', `/api/clients/${cid}/erase`, { confirm: true })).status, 404, 'второй раз нечего удалять');
});

test('без карточки клиента (только вошёл) данные стираются сразу', async () => {
  const a = agent();
  await signIn(a, '998907778899');
  const r = await a('POST', '/api/my/erase', {});
  assert.equal(r.status, 200); assert.equal(r.body.done, true);
  for (const tb of ['client_sessions', 'consents', 'client_codes']) assert.equal(db.get(`SELECT count(*) AS n FROM ${tb} WHERE phone = '998907778899'`).n, 0, tb);
  assert.equal((await a('GET', '/api/my')).status, 401);
});

test('сроки хранения: журнал SMS — год, журнал действий — 400 дней, старые входы', () => {
  const old = (d) => new Date(time.nowMs() - d * 86400000).toISOString();
  db.run("INSERT INTO sms_log(id, created_at, kind, ref, phone, text, status) VALUES ('s-old', ?, 'x', 'old', '998901', 'старое', 'sent')", old(370));
  db.run("INSERT INTO sms_log(id, created_at, kind, ref, phone, text, status) VALUES ('s-new', ?, 'x', 'new', '998901', 'свежее', 'sent')", old(10));
  db.run("INSERT INTO audit_log(at, action) VALUES (?, 'old')", old(410));
  db.run("INSERT INTO client_sessions(token_hash, phone, created_at, last_seen_at, expires_at) VALUES ('t-old', '998901', ?, ?, ?)", old(300), old(300), old(120));
  const r = erase.retention();
  assert.ok(r.sms >= 1 && r.audit >= 1 && r.sessions >= 1, JSON.stringify(r));
  assert.ok(db.get("SELECT 1 FROM sms_log WHERE id = 's-new'"));
  assert.ok(!db.get("SELECT 1 FROM sms_log WHERE id = 's-old'"));
  assert.ok(erase.retentionIfDue(), 'раз в сутки из планировщика');
  assert.equal(erase.retentionIfDue(), null, 'второй раз за день не запускается');
});

test('копия базы себе: свежая копия скачивается, владелец больше не видит напоминание неделю', async () => {
  assert.equal((await owner('GET', '/api/state')).body.backupDl, null, 'ещё не скачивали');
  const r = await fetch(base + '/api/system/backup-latest', { headers: { Cookie: '' } });
  assert.equal(r.status, 401, 'без входа — нельзя');
  const st0 = (await owner('GET', '/api/state')).body;
  const sid = db.get('SELECT token_hash FROM sessions LIMIT 1'); assert.ok(sid);
  const dl = await owner('GET', '/api/system/backup-latest');
  assert.equal(dl.status, 200);
  assert.ok((await owner('GET', '/api/state')).body.backupDl > (st0.backupDl || ''), 'отметка о скачивании');
});
