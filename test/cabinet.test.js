'use strict';
// Кабинет клиента: вход по коду из SMS, подписки, вес, покупка с оплатой Payme и Click, уведомления и push.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
process.env.PP_UNDO_PUSH_MS = '200'; // push о доставке уходит не сразу — курьер успевает нажать «Вернуть» (в программе 15 с)
process.env.PP_PUSH_TEST_HOSTS = '127.0.0.1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_PAYME_ID', 'PP_PAYME_KEY', 'PP_CLICK_SERVICE_ID', 'PP_CLICK_MERCHANT_ID', 'PP_CLICK_SECRET', 'PP_CANONICAL_HOST']) delete process.env[k];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-cab-'));
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const cabinet = require('../server/cabinet');
const pay = require('../server/pay');
let server; let base;

function agent() {
  const jar = {};
  return async (method, url, body, headers = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-PP-CSRF': '1', Cookie: cookie, ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const m = c.match(/^(pp_sid|rt_my)=([^;]*)/); if (m) jar[m[1]] = m[2]; }
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch (_) { j = t; }
    return { status: r.status, body: j };
  };
}
const lastCode = (phone) => { const r = db.get("SELECT text FROM sms_log WHERE kind = 'code' AND phone = ? ORDER BY created_at DESC LIMIT 1", phone); return r && (r.text.match(/(\d{6})/) || [])[1]; };
async function signIn(a, phone) {
  db.run('DELETE FROM client_codes WHERE phone = ?', phone.replace(/\D/g, '').replace(/^(\d{9})$/, '998$1'));
  const r = await a('POST', '/api/my/code', { phone });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ok = await a('POST', '/api/my/login', { phone, code: lastCode(phone.replace(/\D/g, '')) });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
}

before(async () => {
  time.setTestNow('2027-02-01T05:00:00Z'); // понедельник, 10:00 по Ташкенту
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

const owner = agent();
/** Сеанс сотрудника закрывается после недели без работы: после перевода часов входим заново. */
const ownerLogin = async () => assert.equal((await owner('POST', '/api/auth/login', { phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
const nig = agent();
let cid; let subId;

test('владелец, клиент и подписка; страница кабинета открывается', async () => {
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  const c = await owner('POST', '/api/clients', { first_name: 'Нигора', last_name: 'Каримова', phone: '+998 90 555 66 77', addr: 'ул. Навои, 1' });
  cid = c.body.id;
  const s = await owner('POST', '/api/subs', { client_id: cid, plan: 'bal', days: 12, start: '2027-02-02', price: 990000, pay: 'now', method: 'наличные' });
  subId = s.body.id;
  // адреса (1.53.0): главный — кабинет, /staff — программа сотрудников, старые адреса кабинета работают
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /my\.js\?v=/);
  for (const u of ['/my', '/my/paid/1001', '/paid/1001', '/my?plan=bal']) assert.match(await (await fetch(base + u)).text(), /my\.js\?v=/, u);
  assert.match(await (await fetch(base + '/staff')).text(), /app\.js\?v=/);
  // приложение сотрудников, установленное раньше, открывает «/»: вход сотрудника без входа клиента — на /staff
  let r = await fetch(base + '/?x=1', { redirect: 'manual', headers: { cookie: 'pp_sid=abc' } });
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/staff?x=1');
  r = await fetch(base + '/', { redirect: 'manual', headers: { cookie: 'pp_sid=abc; rt_my=def' } });
  assert.equal(r.status, 200, 'вошёл и как клиент — главный адрес остаётся кабинетом');
  const mf = await (await fetch(base + '/manifest.webmanifest')).json(), mm = await (await fetch(base + '/my.webmanifest')).json();
  assert.deepEqual([mf.id, mf.start_url, mf.scope], ['/', '/staff', '/staff']);
  assert.deepEqual([mm.id, mm.start_url, mm.scope], ['/my', '/', '/']);
});

test('вход по коду из SMS: ограничения, неверный код, сеанс', async () => {
  assert.equal((await nig('GET', '/api/my')).status, 401);
  assert.equal((await nig('POST', '/api/my/code', { phone: '123' })).status, 400);
  const r = await nig('POST', '/api/my/code', { phone: '+998 90 555 66 77' });
  assert.equal(r.status, 200);
  assert.equal(r.body.test, true);
  // в тестовом режиме код виден владельцу в журнале SMS
  const code = lastCode('998905556677');
  assert.match(code, /^\d{6}$/);
  const again = await nig('POST', '/api/my/code', { phone: '+998905556677' });
  assert.equal(again.status, 429);
  const wrong = await nig('POST', '/api/my/login', { phone: '905556677', code: code === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.error.message, /Осталось попыток: 4/);
  const ok = await nig('POST', '/api/my/login', { phone: '905556677', code });
  assert.equal(ok.status, 200);
  // код одноразовый
  assert.equal((await agent()('POST', '/api/my/login', { phone: '905556677', code })).status, 400);
  const me = await nig('GET', '/api/my');
  assert.equal(me.status, 200);
  assert.equal(me.body.cid, cid);
  assert.equal(me.body.client.first_name, 'Нигора');
  assert.equal(me.body.phone, '+998 90 555 66 77');
  // кабинет не пускает в программу кухни, а сотрудник не видит кабинет
  assert.equal((await nig('GET', '/api/state')).status, 401);
  assert.equal((await owner('GET', '/api/my')).status, 401);
});

test('подписка в кабинете: дни, доставлено, осталось, ближайшая доставка', async () => {
  const me = (await nig('GET', '/api/my')).body;
  const s = me.subs[0];
  assert.equal(s.name, 'Ritmo Balance');
  assert.equal(s.days, 12);
  assert.equal(s.pay, 'paid');
  assert.equal(s.status, 'soon');
  assert.equal(s.left, 12);
  assert.deepEqual(s.next, { eve: '2027-02-01', days: ['2027-02-02'] }); // каждый вечер — на завтра
  // курьер отметил доставку — в кабинете «доставлено» и уведомление
  const cr = await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: subId, status: 'ok' });
  assert.equal(cr.status, 200);
  const me2 = (await nig('GET', '/api/my')).body;
  assert.equal(me2.subs[0].ok, 1);
  assert.equal(me2.subs[0].left, 11);
  assert.deepEqual(me2.subs[0].next, { eve: '2027-02-02', days: ['2027-02-03'] });
  const n = me2.notices.find((x) => x.kind === 'delivered');
  assert.ok(n, 'уведомление о доставке');
  assert.match(n.body, /2 фев/);
  assert.match(n.body, /Осталось доставить 11 дней/);
  assert.equal(me2.unread >= 1, true);
  assert.equal((await nig('POST', '/api/my/notices/read', { cid })).status, 200);
  assert.equal((await nig('GET', '/api/my')).body.unread, 0);
});

test('дневник веса: клиент пишет сам, владелец видит; вес из заметок переносится', async () => {
  // владелец записал вес при опросе — он попадает в дневник
  assert.equal((await owner('POST', `/api/clients/${cid}/checkin`, { weight_kg: '82,5' })).status, 200);
  time.setTestNow('2027-02-08T05:00:00Z');
  await ownerLogin();
  await signIn(nig, '+998905556677');
  assert.equal((await nig('POST', '/api/my/weight', { cid, kg: '81,2', waist_cm: 88 })).status, 200);
  assert.equal((await nig('POST', '/api/my/weight', { cid, kg: 500 })).status, 400);
  assert.equal((await nig('POST', '/api/my/weight', { cid, kg: 80, date: '2027-02-20' })).status, 400);
  const me = (await nig('GET', '/api/my')).body;
  assert.deepEqual(me.weights.map((w) => [w.date, w.kg, w.by_client]), [['2027-02-01', 82.5, false], ['2027-02-08', 81.2, true]]);
  const st = (await owner('GET', '/api/state')).body;
  assert.equal(st.clients.find((c) => c.id === cid).weight_kg, 81.2);
  assert.equal(st.weights.filter((w) => w.client_id === cid).length, 2);
  assert.ok(st.clients.find((c) => c.id === cid).cab, 'владелец видит, что клиент заходил в кабинет');
  // запись менеджера клиент удалить не может, свою — может
  const mgr = me.weights.find((w) => !w.by_client), own = me.weights.find((w) => w.by_client);
  assert.equal((await nig('POST', '/api/my/weight/delete', { cid, id: mgr.id })).status, 404);
  assert.equal((await nig('POST', '/api/my/weight/delete', { cid, id: own.id })).status, 200);
  assert.equal((await owner('GET', '/api/state')).body.clients.find((c) => c.id === cid).weight_kg, 82.5);
  // перенос старых записей «Вес: 84 → 83 кг» из заметок (как при первом запуске 1.21)
  db.run("INSERT INTO client_notes(id, client_id, date, text, created_at) VALUES ('n-old', ?, '2027-01-10', 'Вес: 84 → 83,4 кг (−0,6)', '2027-01-10T10:00:00Z')", cid);
  db.run("DELETE FROM meta WHERE key = 'weights_filled'");
  assert.ok(require('../server/domain').fillWeights() >= 1);
  assert.equal(db.get("SELECT kg FROM weights WHERE client_id = ? AND date = '2027-01-10'", cid).kg, 83.4);
});

test('новый номер: регистрация в кабинете', async () => {
  const a = agent();
  await signIn(a, '+998 93 777 00 11');
  const me = (await a('GET', '/api/my')).body;
  assert.equal(me.cid, null);
  assert.deepEqual(me.profiles, []);
  assert.equal((await a('POST', '/api/my/buy', { plan: 'bal', days: 6, start: '2027-02-10', provider: 'payme' })).status, 409);
  assert.equal((await a('POST', '/api/my/register', { first_name: 'Азиз', addr: '' })).status, 400);
  // точка на карте: Ташкент (~200 км) — не принимаем, кривые координаты — тоже
  const far = await a('POST', '/api/my/register', { first_name: 'Азиз', addr: 'Бабура, 5', lat: '41.311081', lng: '69.240562' });
  assert.equal(far.status, 400); assert.match(far.body.error.message, /дальше 60 км/);
  assert.equal((await a('POST', '/api/my/register', { first_name: 'Азиз', addr: 'Бабура, 5', lat: 'abc', lng: '71' })).status, 400);
  // адрес по точке — только для вошедших в кабинет
  assert.equal((await agent()('GET', '/api/my/geo/reverse?lat=41&lng=71.6')).status, 401);
  assert.equal((await a('GET', '/api/my/geo/reverse?lat=abc&lng=1')).status, 400);
  const r = await a('POST', '/api/my/register', { first_name: 'Азиз', last_name: 'Алиев', addr: 'Бабура, 5', mark: 'у школы', lat: '41.003512', lng: '71.668801' });
  assert.equal(r.status, 200);
  const pt = db.get('SELECT lat, lng FROM clients WHERE id = ?', r.body.id);
  assert.deepEqual([pt.lat, pt.lng], [41.003512, 71.668801], 'точка с карты сохранена — курьер увидит «Маршрут»');
  const me2 = (await a('GET', '/api/my')).body;
  assert.equal(me2.client.first_name, 'Азиз');
  assert.equal(me2.client.phone, '+998 93 777 00 11');
  assert.equal(me2.shop.terms[0].k, 't', 'новому клиенту доступны пробные дни');
  assert.equal((await a('POST', '/api/my/register', { first_name: 'Ещё', addr: 'Адрес 1' })).status, 409);
});

test('первый день: до 15:00 — завтра, позже — ближайший день по графику', () => {
  const c = require('../server/domain').cfg();
  assert.equal(cabinet.minStart(c, '2027-02-01', 10), '2027-02-02'); // пн утром → вт (везём сегодня вечером)
  assert.equal(cabinet.minStart(c, '2027-02-01', 16), '2027-02-03'); // пн после 15:00 → ср (везём во вторник)
  assert.equal(cabinet.minStart(c, '2027-02-02', 16), '2027-02-04'); // вт вечером → чт, его везут в среду
  assert.equal(cabinet.priceOf(c, 'bal', 12, false), Math.round(99000 * 12 * 0.93 / 100) * 100);
});

test('подбор рациона: по цели, по норме калорий и для части дня', async () => {
  assert.equal((await nig('GET', '/api/my')).body.shop.rec, null, 'анкета не заполнена — не советуем');
  assert.equal((await nig('POST', '/api/my/prefs', { cid, goal: 'lose' })).status, 400);
  let r = await nig('POST', '/api/my/prefs', { cid, goal: 'lose', meals: 'full' });
  assert.equal(r.status, 200);
  assert.equal(r.body.rec.k, 'lite');
  assert.equal(r.body.rec.precise, false);
  assert.match(r.body.rec.why, /Укажите пол, возраст, рост, вес/);
  assert.equal((await nig('POST', '/api/my/prefs', { cid, goal: 'lose', meals: 'full', sex: 'f' })).status, 400, 'данные тела — все вместе');
  // женщина 32 года, 165 см, 78,4 кг, лёгкая активность: расход ~2050, для похудения норма 1640 → «Ritmo Balance» (1500)
  r = await nig('POST', '/api/my/prefs', { cid, goal: 'lose', meals: 'full', sex: 'f', age: 32, height_cm: 165, weight_kg: '78,4', activity: 'low' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.rec.k, r.body.rec.target, r.body.rec.tdee, r.body.rec.precise], ['bal', 1640, 2050, true]);
  assert.match(r.body.rec.why, /1 640 ккал/);
  const me = (await nig('GET', '/api/my')).body;
  assert.equal(me.shop.rec.k, 'bal');
  assert.deepEqual([me.client.age, me.client.sex, me.client.pref_meals], [32, 'f', 'full']);
  // владелец видит анкету в карточке клиента, вес — в дневнике
  const st = (await owner('GET', '/api/state')).body;
  const c = st.clients.find((x) => x.id === cid);
  assert.deepEqual([c.goal, c.pref_meals, c.height_cm, c.weight_kg, c.activity], ['lose', 'full', 165, 78.4, 'low']);
  assert.ok(st.weights.some((w) => w.client_id === cid && w.kg === 78.4 && w.by_client));
  // набор массы — самый лёгкий не ниже нормы (2300 → «Ritmo Max», 2250)
  r = await nig('POST', '/api/my/prefs', { cid, goal: 'gain', meals: 'full' });
  assert.deepEqual([r.body.rec.k, r.body.rec.target], ['max', 2300]);
  // «Обед и ужин» из анкеты убран: ответ со старой страницы (meals: 'ou') — рацион на весь день, без ошибки
  r = await nig('POST', '/api/my/prefs', { cid, goal: 'keep', meals: 'ou' });
  assert.equal(r.status, 200);
  assert.equal(r.body.rec.meals, 'full');
  assert.ok(!['ou', 'brk'].includes(r.body.rec.k));
  assert.equal(db.get('SELECT pref_meals FROM clients WHERE id = ?', cid).pref_meals, 'full');
  assert.equal((await nig('POST', '/api/my/prefs', { cid, goal: 'lose', meals: 'full' })).status, 200);
});

test('покупка: без ключей онлайн-оплата недоступна, со ссылкой Payme — правильный заказ', async () => {
  const me = (await nig('GET', '/api/my')).body;
  assert.deepEqual(me.shop.providers, []);
  assert.equal(me.shop.terms[0].k, 't', 'пробных дней не было — их можно взять');
  assert.equal(me.shop.plans.find((p) => p.k === 'bal').price['12'], cabinet.priceOf(require('../server/domain').cfg(), 'bal', 12));
  assert.equal((await nig('POST', '/api/my/buy', { cid, plan: 'bal', days: 12, start: '2027-02-16', provider: 'payme' })).status, 400);
  process.env.PP_PAYME_ID = 'merchant123'; process.env.PP_PAYME_KEY = 'secret-key';
  assert.equal((await nig('POST', '/api/my/buy', { cid, plan: 'bal', days: 12, start: '2027-02-08', provider: 'payme' })).status, 400, 'сегодня — нельзя');
  assert.equal((await nig('POST', '/api/my/buy', { cid, plan: 'bal', days: 7, start: '2027-02-16', provider: 'payme' })).status, 400);
  assert.equal((await nig('POST', '/api/my/buy', { cid, plan: 'bal', days: 12, start: '2027-02-14', provider: 'payme' })).status, 400, 'воскресенье');
  const r = await nig('POST', '/api/my/buy', { cid, plan: 'bal', days: 12, start: '2027-02-16', provider: 'payme' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.url, /^https:\/\/checkout\.paycom\.uz\//);
  const m = Buffer.from(r.body.url.split('/').pop(), 'base64').toString();
  assert.equal(m, `m=merchant123;ac.order_id=${r.body.no};a=${cabinet.priceOf(require('../server/domain').cfg(), 'bal', 12) * 100};c=${base}/paid/${r.body.no};l=ru`);
});

const rpc = (method, params, key = 'secret-key') => owner('POST', '/api/pay/payme', { jsonrpc: '2.0', id: 7, method, params },
  { Authorization: 'Basic ' + Buffer.from('Paycom:' + key).toString('base64'), 'X-PP-CSRF': '', Cookie: '' });

test('Payme: проверка, создание, проведение — подписка сразу в графике; возврат', async () => {
  const co = db.get("SELECT * FROM checkouts WHERE status = 'new' ORDER BY no DESC LIMIT 1");
  const amount = co.amount * 100;
  assert.equal((await rpc('CheckPerformTransaction', { amount, account: { order_id: String(co.no) } }, 'wrong')).body.error.code, -32504);
  assert.equal((await rpc('CheckPerformTransaction', { amount: amount + 100, account: { order_id: String(co.no) } })).body.error.code, -31001);
  assert.equal((await rpc('CheckPerformTransaction', { amount, account: { order_id: '999999' } })).body.error.code, -31050);
  assert.deepEqual((await rpc('CheckPerformTransaction', { amount, account: { order_id: String(co.no) } })).body.result, { allow: true });
  const bad = await owner('POST', '/api/pay/payme', 'не json', { Authorization: 'Basic ' + Buffer.from('Paycom:secret-key').toString('base64') });
  assert.equal(bad.status, 200);
  assert.equal(bad.body.error.code, -32700);
  const cr = await rpc('CreateTransaction', { id: 'pm-1', time: Date.now(), amount, account: { order_id: String(co.no) } });
  assert.equal(cr.body.result.state, 1);
  assert.deepEqual((await rpc('CreateTransaction', { id: 'pm-1', time: Date.now(), amount, account: { order_id: String(co.no) } })).body.result, cr.body.result);
  assert.equal((await rpc('CreateTransaction', { id: 'pm-2', time: Date.now(), amount, account: { order_id: String(co.no) } })).body.error.code, -31053, 'вторая транзакция на тот же заказ');
  const pf = await rpc('PerformTransaction', { id: 'pm-1' });
  assert.equal(pf.body.result.state, 2);
  assert.deepEqual((await rpc('PerformTransaction', { id: 'pm-1' })).body.result, pf.body.result, 'повтор возвращает то же');
  // подписка создана, оплачена через Payme, видна владельцу и в кабинете
  const st = (await owner('GET', '/api/state')).body;
  const s = st.subs.find((x) => x.src === 'cabinet' && x.client_id === cid);
  assert.ok(s);
  assert.equal(s.paid, true);
  assert.equal(s.pay_method, 'Payme');
  assert.equal(s.start, '2027-02-16');
  assert.equal(st.payments.filter((p) => p.ref_id === s.id && !p.cancelled_at).reduce((a, p) => a + p.amount, 0), co.amount);
  const st2 = await nig('GET', `/api/my/checkout/${co.no}`);
  assert.equal(st2.body.status, 'paid');
  assert.equal(st2.body.start, '2027-02-16');
  const me = (await nig('GET', '/api/my')).body;
  assert.ok(me.notices.some((n) => n.kind === 'paid' && /Оплата получена/.test(n.title)));
  assert.equal(me.shop.start, '2027-03-02', 'следующая покупка — после этой подписки');
  const ck = await rpc('CheckTransaction', { id: 'pm-1' });
  assert.equal(ck.body.result.state, 2);
  const stm = await rpc('GetStatement', { from: 0, to: Date.now() + time.getTestOffset() + 1000 });
  assert.equal(stm.body.result.transactions.length, 1);
  assert.equal(stm.body.result.transactions[0].account.order_id, String(co.no));
  // повторно оплатить тот же заказ нельзя
  assert.equal((await rpc('CheckPerformTransaction', { amount, account: { order_id: String(co.no) } })).body.error.code, -31051);
  // возврат через Payme: оплата снимается, подписка остаётся — владелец решает сам
  const cn = await rpc('CancelTransaction', { id: 'pm-1', reason: 5 });
  assert.equal(cn.body.result.state, -2);
  const st3 = (await owner('GET', '/api/state')).body;
  assert.equal(st3.subs.find((x) => x.id === s.id).paid, false);
  assert.ok(st3.payments.filter((p) => p.ref_id === s.id).every((p) => p.cancelled_at));
  assert.ok(st3.notes.some((n) => /Возврат через Payme/.test(n.text)));
  assert.equal((await rpc('CheckTransaction', { id: 'nope' })).body.error.code, -31003);
  assert.equal((await rpc('Unknown', {})).body.error.code, -32601);
});

const clickSigned = (p, complete) => ({ ...p, sign_string: pay.ckSign(p, complete) });
const form = (o) => new URLSearchParams(o).toString();
test('Click: Prepare и Complete с подписью; повтор — «уже оплачено»', async () => {
  Object.assign(process.env, { PP_CLICK_SERVICE_ID: '555', PP_CLICK_MERCHANT_ID: '777', PP_CLICK_SECRET: 'click-secret' });
  assert.equal((await nig('POST', '/api/my/buy', { cid, plan: 'ou', days: 6, start: '2027-03-02', provider: 'click' })).status, 400, 'Duo снят с продажи');
  const r = await nig('POST', '/api/my/buy', { cid, plan: 'lite', days: 6, start: '2027-03-02', provider: 'click' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = new URL(r.body.url);
  assert.equal(u.origin + u.pathname, 'https://my.click.uz/services/pay');
  assert.equal(u.searchParams.get('transaction_param'), String(r.body.no));
  const amount = u.searchParams.get('amount');
  const H = { 'Content-Type': 'application/x-www-form-urlencoded', 'X-PP-CSRF': '', Cookie: '' };
  const p = { click_trans_id: '9001', service_id: '555', click_paydoc_id: '1', merchant_trans_id: String(r.body.no), amount, action: '0', error: '0', error_note: 'Success', sign_time: '2027-02-08 10:00:00' };
  const badSign = await owner('POST', '/api/pay/click/prepare', form({ ...p, sign_string: 'x' }), H);
  assert.equal(badSign.body.error, -1);
  const badAmount = await owner('POST', '/api/pay/click/prepare', form(clickSigned({ ...p, amount: '1000' }, false)), H);
  assert.equal(badAmount.body.error, -2);
  const pr = await owner('POST', '/api/pay/click/prepare', form(clickSigned(p, false)), H);
  assert.equal(pr.body.error, 0, JSON.stringify(pr.body));
  assert.equal(pr.body.merchant_prepare_id, r.body.no);
  const q = { ...p, action: '1', merchant_prepare_id: String(pr.body.merchant_prepare_id) };
  const cm = await owner('POST', '/api/pay/click/complete', form(clickSigned(q, true)), H);
  assert.equal(cm.body.error, 0, JSON.stringify(cm.body));
  assert.equal((await owner('POST', '/api/pay/click/complete', form(clickSigned(q, true)), H)).body.error, -4);
  const st = (await owner('GET', '/api/state')).body;
  const s = st.subs.find((x) => x.src === 'cabinet' && x.plan === 'lite');
  assert.equal(s.paid, true);
  assert.equal(s.pay_method, 'Click');
  // отменённый в Click платёж не создаёт подписку
  const r2 = await nig('POST', '/api/my/buy', { cid, plan: 'mass', days: 6, start: '2027-03-02', provider: 'click' });
  const p2 = { ...p, click_trans_id: '9002', merchant_trans_id: String(r2.body.no), amount: new URL(r2.body.url).searchParams.get('amount') };
  assert.equal((await owner('POST', '/api/pay/click/prepare', form(clickSigned(p2, false)), H)).body.error, 0);
  const c2 = { ...p2, action: '1', merchant_prepare_id: String(r2.body.no), error: '-5017' };
  assert.equal((await owner('POST', '/api/pay/click/complete', form(clickSigned(c2, true)), H)).body.error, -9);
  assert.equal(db.get('SELECT status FROM checkouts WHERE no = ?', r2.body.no).status, 'new');
  assert.ok(!(await owner('GET', '/api/state')).body.subs.some((x) => x.plan === 'mass' && x.src === 'cabinet'));
});

test('наличные курьеру: включает владелец, подписка сразу в графике с долгом курьеру', async () => {
  assert.equal((await nig('POST', '/api/my/buy', { cid, plan: 'mini', days: 6, start: '2027-03-16', provider: 'cash' })).status, 400);
  const st = (await owner('GET', '/api/state')).body;
  const cfg = { ...st.cfg, cabinet: { ...st.cfg.cabinet, cash: true } };
  assert.equal((await owner('PUT', '/api/settings', cfg)).status, 200);
  const me = (await nig('GET', '/api/my')).body;
  assert.ok(me.shop.providers.some((p) => p.id === 'cash'));
  const r = await nig('POST', '/api/my/buy', { cid, plan: 'mini', days: 6, start: '2027-03-16', provider: 'cash' });
  assert.equal(r.status, 200);
  assert.equal(r.body.done, true);
  const s = (await owner('GET', '/api/state')).body.subs.find((x) => x.plan === 'mini' && x.src === 'cabinet');
  assert.equal(s.paid, false);
  assert.equal(s.collect, s.price);
  const cab = await owner('GET', '/api/cabinet');
  assert.equal(cab.status, 200);
  assert.equal(cab.body.pay.payme.ready, true);
  assert.equal(cab.body.users, 2);
  assert.ok(cab.body.checkouts.length >= 3);
  assert.equal((await nig('GET', '/api/cabinet')).status, 401);
});

test('уведомления по расписанию: доставка сегодня и «подписка заканчивается»', async () => {
  time.setTestNow('2027-02-10T05:00:00Z'); // среда
  await ownerLogin();
  db.run("DELETE FROM notices WHERE kind = 'delivery'");
  assert.equal(await cabinet.tick({ hour: 12 }), 0, 'до 17:00 о доставке не пишем');
  const n = await cabinet.tick({ hour: 17 });
  assert.ok(n >= 1);
  const row = db.get("SELECT * FROM notices WHERE kind = 'delivery' AND client_id = ?", cid);
  assert.match(row.body, /на 11 фев\./); // каждый вечер — на завтра
  assert.equal(await cabinet.tick({ hour: 17 }), 0, 'второй раз не пишем');
  assert.equal(await cabinet.tick({ hour: 23 }), 0, 'ночью молчим');
});

test('push: подписка браузера, шифрование и подпись VAPID', async () => {
  // отложенные push «Питание доставлено» из прошлых проверок (PP_UNDO_PUSH_MS) должны уйти до подписки, иначе придут сюда лишними
  await new Promise((r) => setTimeout(r, 450));
  time.setTestNow('2027-02-10T05:00:00Z');
  await signIn(nig, '+998905556677');
  const got = [];
  const ps = http.createServer((req, res) => { const ch = []; req.on('data', (c) => ch.push(c)); req.on('end', () => { got.push({ url: req.url, headers: req.headers, body: Buffer.concat(ch) }); res.writeHead(201); res.end(); }); });
  await new Promise((r) => ps.listen(0, '127.0.0.1', r));
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const authKey = crypto.randomBytes(16);
  const endpoint = `http://127.0.0.1:${ps.address().port}/push/abc`;
  assert.equal((await nig('POST', '/api/my/push', { sub: { endpoint: 'https://evil.example.com/x', keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: authKey.toString('base64url') } } })).status, 400);
  const on = await nig('POST', '/api/my/push', { sub: { endpoint, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: authKey.toString('base64url') } } });
  assert.equal(on.status, 200);
  const t = await nig('POST', '/api/my/push/test');
  assert.deepEqual(t.body, { sent: 1, total: 1 });
  const req = got[0];
  assert.equal(req.headers['content-encoding'], 'aes128gcm');
  // расшифровка как в браузере (RFC 8291)
  const b = req.body, salt = b.subarray(0, 16), idlen = b[20], asPub = b.subarray(21, 21 + idlen), ct = b.subarray(21 + idlen);
  const hm = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const ikm = hm(hm(authKey, ua.computeSecret(asPub)), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub, Buffer.from([1])]));
  const prk = hm(salt, ikm);
  const cek = hm(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hm(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(-16));
  const pt = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
  assert.equal(pt[pt.length - 1], 2);
  const msg = JSON.parse(pt.subarray(0, -1).toString());
  assert.equal(msg.title, 'Ritmo');
  // подпись VAPID проверяется открытым ключом из кабинета
  const m = req.headers.authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  const me = (await nig('GET', '/api/my')).body;
  assert.equal(m[2], me.push.key);
  const [h, p, s] = m[1].split('.');
  const pub = Buffer.from(me.push.key, 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, new URL(endpoint).origin);
  // уведомление о доставке тоже приходит push-ем
  const before = got.length;
  await owner('POST', '/api/deliveries', { date: '2027-02-10', kind: 'ev', ref_id: subId, status: 'ok' });
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(got.length, before + 1);
  // «Вернуть» сразу после отметки: push не уходит, уведомление из кабинета убирается
  const b2 = got.length;
  await owner('POST', '/api/deliveries', { date: '2027-02-11', kind: 'ev', ref_id: subId, status: 'ok' });
  assert.equal(db.get("SELECT count(*) AS n FROM notices WHERE kind = 'delivered' AND ref = ?", `${subId}|2027-02-11`).n, 1);
  await owner('POST', '/api/deliveries', { date: '2027-02-11', kind: 'ev', ref_id: subId, status: '' });
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(got.length, b2);
  assert.equal(db.get("SELECT count(*) AS n FROM notices WHERE kind = 'delivered' AND ref = ?", `${subId}|2027-02-11`).n, 0);
  // подписка устарела (410) — удаляется
  ps.removeAllListeners('request');
  ps.on('request', (rq, rs) => { rq.resume(); rq.on('end', () => { rs.writeHead(410); rs.end(); }); });
  assert.deepEqual((await nig('POST', '/api/my/push/test')).body, { sent: 0, total: 1, status: 410, reason: '' });
  assert.equal(db.get('SELECT count(*) AS n FROM push_subs').n, 0);
  // проверка с этого телефона: сервер «забыл» подписку — запоминает снова и шлёт только на неё
  ps.removeAllListeners('request');
  ps.on('request', (rq, rs) => { const ch = []; rq.on('data', (c) => ch.push(c)); rq.on('end', () => { got.push({ url: rq.url, headers: rq.headers }); rs.writeHead(201); rs.end(); }); });
  const n0 = got.length;
  const t2 = await nig('POST', '/api/my/push/test', { sub: { endpoint, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: authKey.toString('base64url') } } });
  assert.deepEqual(t2.body, { sent: 1, total: 1 });
  assert.equal(got.length, n0 + 1);
  assert.equal(got[n0].headers.urgency, 'high');
  // подпись не меняется чаще раза в час (так просит Apple)
  assert.equal(got[n0].headers.authorization, req.headers.authorization);
  assert.equal(db.get('SELECT count(*) AS n FROM push_subs').n, 1);
  ps.close();
});

test('2.6.0: подбор рациона по работе и спорту — расход каждого вида по MET, карточка клиента у владельца', async () => {
  // женщина 32 года, 165 см, 78,4 кг: обмен 10×78,4 + 6,25×165 − 5×32 − 161 = 1494,25; сидячая × 1,2 = 1793,1
  // плавание 2 × 45 мин спокойно: (6 − 1) × 78,4 × 0,75 = 294 за раз; ходьба 5 × 30 мин быстро: (4,8 − 1) × 78,4 × 0,5 = 148,96
  // за неделю 588 + 744,8 = 1332,8 → 190,4 в день; расход 1983,5 → 1980; похудение −20% → 1590
  const base = { cid, goal: 'lose', meals: 'full', sex: 'f', age: 32, height_cm: 165, weight_kg: '78,4' };
  let r = await nig('POST', '/api/my/prefs', { ...base, life: 'sit', sports: [{ k: 'swim', n: 2, min: 45, hi: 0 }, { k: 'walk', n: 5, min: 30, hi: 1 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.rec.tdee, r.body.rec.target], [1980, 1590]);
  assert.match(r.body.rec.how.join(' '), /Обмен веществ 1\s494 ккал × 1,2 — сидячая работа: 1\s793 ккал/);
  assert.match(r.body.rec.how.join(' '), /\+190 ккал в день \(1\s333 ккал за неделю\)/);
  const me = (await nig('GET', '/api/my')).body;
  assert.equal(me.client.life, 'sit');
  assert.deepEqual(me.client.sports, [{ k: 'swim', n: 2, min: 45, hi: 0 }, { k: 'walk', n: 5, min: 30, hi: 1 }]);
  // уровень «как раньше» — по итоговому коэффициенту 1983,5 / 1494,25 = 1,33 → «лёгкая»
  assert.equal(db.get('SELECT activity FROM clients WHERE id = ?', cid).activity, 'low');
  assert.equal((await nig('POST', '/api/my/prefs', { ...base, life: 'sit', sports: [{ k: 'ski', n: 2, min: 45 }] })).status, 400, 'неизвестный вид спорта');
  assert.equal((await nig('POST', '/api/my/prefs', { ...base, life: 'sit', sports: [{ k: 'run', n: 30, min: 45 }] })).status, 400, '30 раз в неделю');
  assert.equal((await nig('POST', '/api/my/prefs', { ...base, life: 'office' })).status, 400);
  // владелец: в карточке те же ответы; сохраняет свои — физический труд и бег
  let st = (await owner('GET', '/api/state')).body;
  let c = st.clients.find((x) => x.id === cid);
  assert.equal(c.life, 'sit');
  assert.equal(c.sports.length, 2);
  r = await owner('PUT', `/api/clients/${cid}/body`, { sex: 'f', age: 32, height_cm: 165, weight_kg: '78,4', goal: 'keep', life: 'labor', sports: [{ k: 'run', n: 3, min: 30, hi: 1 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  c = db.get('SELECT activity, life, sports FROM clients WHERE id = ?', cid);
  assert.deepEqual([c.life, JSON.parse(c.sports)], ['labor', [{ k: 'run', n: 3, min: 30, hi: 1 }]]);
  // 1494,25 × 1,55 = 2316,1; бег (9,8 − 1) × 78,4 × 0,5 = 344,96 × 3 = 1034,9 → 147,8 в день; 2463,9 / 1494,25 = 1,65 → «высокая»
  assert.equal(c.activity, 'high');
  // старая анкета (уровень активности) по-прежнему принимается
  r = await owner('PUT', `/api/clients/${cid}/body`, { sex: 'f', age: 32, height_cm: 165, weight_kg: '78,4', goal: 'keep', activity: 'mid' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.values(db.get('SELECT activity, life, sports FROM clients WHERE id = ?', cid)), ['mid', '', '']);
});

test('выход из кабинета', async () => {
  assert.equal((await nig('POST', '/api/my/logout')).status, 200);
  assert.equal((await nig('GET', '/api/my')).status, 401);
});
