'use strict';
// Сквозные проверки API на настоящей базе во временной папке.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-test-'));
const app = require('../server/app');
const db = require('../server/db');
let server; let base;

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-PP-CSRF': '1', Cookie: cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    for (const c of sc) { const m = c.match(/pp_sid=([^;]*)/); if (m) cookie = m[1] ? 'pp_sid=' + m[1] : ''; }
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch (_) { j = t; }
    return { status: r.status, body: j };
  };
}

before(async () => {
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const owner = client();
const cook = client();
const courier = client();
let clientId; let subId;

test('первичная настройка и вход владельца', async () => {
  assert.equal((await owner('GET', '/api/setup/status')).body.needed, true);
  const bad = await owner('POST', '/api/setup', { setup_code: 'wrong', name: 'А', phone: '901112233', password: 'password1' });
  assert.equal(bad.status, 400);
  const ok = await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' });
  assert.equal(ok.status, 200);
  const me = await owner('GET', '/api/me');
  assert.equal(me.body.staff.role, 'owner');
  assert.equal((await owner('GET', '/api/state')).body.cfg.brand, 'Ritmo');
  assert.equal((await owner('GET', '/api/setup/status')).body.needed, false);
});

test('без защитного заголовка изменения отклоняются', async () => {
  const r = await owner('POST', '/api/clients', { name: 'Без заголовка' }, { 'X-PP-CSRF': '0' });
  assert.equal(r.status, 403);
});

test('клиент, подписка с оплатой, пауза и продление дней', async () => {
  const c = await owner('POST', '/api/clients', { name: 'Нигора', phone: '+998 90 555 66 77', district: 'Центр', addr: 'ул. Навои, 1', excl: 'рыба' });
  assert.equal(c.status, 200); clientId = c.body.id;
  const s = await owner('POST', '/api/subs', { client_id: clientId, plan: 'bal', days: 12, start: '2027-01-19', price: 1014600, pay: 'now', method: 'Click' });
  assert.equal(s.status, 200); subId = s.body.id;
  let st = (await owner('GET', '/api/state')).body;
  assert.equal(st.subs[0].paid, true);
  assert.equal(st.payments.filter((p) => !p.cancelled_at).length, 1);
  assert.equal(st.payments[0].amount, 1014600);
  await owner('POST', `/api/subs/${subId}/pause`, { date: '2027-01-20', on: true });
  st = (await owner('GET', '/api/state')).body;
  assert.deepEqual(st.subs[0].pauses, ['2027-01-20']);
  // изменение цены оплаченной подписки пересоздаёт оплату
  await owner('PUT', `/api/subs/${subId}`, { plan: 'bal', days: 12, start: '2027-01-19', price: 1000000 });
  st = (await owner('GET', '/api/state')).body;
  const act = st.payments.filter((p) => !p.cancelled_at);
  assert.equal(act.length, 1); assert.equal(act[0].amount, 1000000);
  // снятие оплаты
  await owner('POST', `/api/subs/${subId}/pay`, { paid: false });
  st = (await owner('GET', '/api/state')).body;
  assert.equal(st.subs[0].paid, false);
  assert.equal(st.payments.filter((p) => !p.cancelled_at).length, 0);
});

test('оплата курьеру наличными и приём в кассу', async () => {
  const s = await owner('POST', '/api/subs', { client_id: clientId, plan: 'lite', days: 6, start: '2027-02-02', price: 436500, pay: 'courier' });
  const sid = s.body.id;
  const st = (await owner('GET', '/api/state')).body;
  assert.equal(st.subs.find((x) => x.id === sid).collect, 436500);
  const r1 = await owner('POST', '/api/deliveries/accept-cash', { date: '2027-02-01', ref_id: sid });
  assert.equal(r1.status, 409);
  await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: sid, status: 'ok', cash: 436500 });
  const r2 = await owner('POST', '/api/deliveries/accept-cash', { date: '2027-02-01', ref_id: sid });
  assert.equal(r2.status, 200);
  const st2 = (await owner('GET', '/api/state')).body;
  const sub = st2.subs.find((x) => x.id === sid);
  assert.equal(sub.paid, true); assert.equal(sub.collect, 0);
  const again = await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: sid, cash: 0 });
  assert.equal(again.status, 409);
});

test('разовые заказы и витрина Ocean убраны (1.57.0); расход и поступление с защитой от повтора', async () => {
  assert.equal((await owner('POST', '/api/orders', { date: '2027-01-20', who: 'Офис', channel: 'office', lunch: 8 })).status, 404);
  assert.equal((await owner('POST', '/api/pool', { date: '2027-01-19', item: 'snack', brought: 10 })).status, 404);
  assert.equal((await owner('POST', '/api/deliveries', { date: '2027-01-19', kind: 'am', ref_id: subId, status: 'ok' })).status, 400);
  let st = (await owner('GET', '/api/state')).body;
  const rid = '5f1d7a3e-1111-4c2b-9a77-1234567890ab';
  const e1 = await owner('POST', '/api/expenses', { request_id: rid, date: '2027-01-20', cat: 'Продукты', amount: 2850000, note: 'Чорсу' });
  const e2 = await owner('POST', '/api/expenses', { request_id: rid, date: '2027-01-20', cat: 'Продукты', amount: 2850000, note: 'Чорсу' });
  assert.equal(e1.body.id, e2.body.id); assert.equal(e2.body.replayed, true);
  const p = await owner('POST', '/api/payments', { request_id: '5f1d7a3e-2222-4c2b-9a77-1234567890ab', date: '2027-01-21', who: 'Прочее', amount: 50000, method: 'наличные' });
  assert.equal(p.status, 200);
  const c = await owner('POST', `/api/payments/${p.body.id}/cancel`, { reason: 'ошибка' });
  assert.equal(c.status, 200);
  st = (await owner('GET', '/api/state')).body;
  assert.ok(st.payments.find((x) => x.id === p.body.id).cancelled_at);
  const csv = await owner('GET', '/api/money.csv?month=2027-01');
  assert.equal(csv.status, 200); assert.match(csv.body, /Продукты/);
});

test('повар и курьер: свои права и свои данные', async () => {
  const a = await owner('POST', '/api/staff', { name: 'Повар Дилшод', phone: '93 111 22 33', role: 'cook', password: 'temporary1' });
  assert.equal(a.status, 200);
  const b = await owner('POST', '/api/staff', { name: 'Курьер Бобур', phone: '+998931112244', role: 'courier', password: 'temporary2' });
  assert.equal(b.status, 200);
  const dup = await owner('POST', '/api/staff', { name: 'Дубль', phone: '+998 93 111 22 33', role: 'cook', password: 'temporary3' });
  assert.equal(dup.status, 409);
  const l = await cook('POST', '/api/auth/login', { phone: '+998 93 111 22 33', password: 'temporary1' });
  assert.equal(l.body.must_change_password, true);
  assert.equal((await cook('GET', '/api/state')).status, 403);
  assert.equal((await cook('POST', '/api/auth/change-password', { current_password: 'temporary1', new_password: 'cookpass99' })).status, 200);
  const cs = (await cook('GET', '/api/state')).body;
  assert.equal(cs.payments, undefined); assert.equal(cs.expenses, undefined);
  assert.equal(cs.subs[0].price, undefined);
  // для наклейки на коробку повар видит телефон и адрес клиента, но не цены и оплаты
  assert.equal(cs.clients[0].phone, '+998 90 555 66 77'); assert.equal(cs.clients[0].addr, 'ул. Навои, 1');
  assert.equal(cs.clients[0].lat, undefined); assert.equal(cs.clients[0].weight_kg, undefined);
  // повар отмечает «готово» только за сегодня; прошлые и будущие дни меняет владелец
  assert.equal((await cook('POST', '/api/kitchen/mark', { date: cs.today, type: 'done', key: 'Завтрак', on: true })).status, 200);
  assert.equal((await cook('POST', '/api/kitchen/mark', { date: '2027-01-19', type: 'done', key: 'Завтрак', on: true })).status, 403);
  assert.equal((await owner('POST', '/api/kitchen/mark', { date: '2027-01-19', type: 'done', key: 'Завтрак', on: true })).status, 200);
  // отметки фасовки (1.65.0): контейнер за контейнером или «все» — несколько ключей сразу; их видят все повара
  const pk = ['pk_2027_01_21_Обед_bal_0', 'pk_2027_01_21_Обед_bal_1', 'pk_2027_01_21_Обед_pro_0'];
  assert.equal((await cook('POST', '/api/kitchen/mark', { date: cs.today, type: 'pack', keys: pk, on: true })).status, 200);
  assert.equal((await cook('POST', '/api/kitchen/mark', { date: cs.today, type: 'pack', key: pk[2], on: false })).status, 200);
  assert.deepEqual((await cook('GET', '/api/state')).body.marks.filter((m) => m.type === 'pack').map((m) => m.key).sort(), pk.slice(0, 2).sort());
  assert.equal((await cook('POST', '/api/kitchen/mark', { date: cs.today, type: 'pack', keys: Array.from({ length: 61 }, (_, i) => 'k' + i), on: true })).status, 400);
  assert.equal((await cook('POST', '/api/kitchen/mark', { date: cs.today, type: 'done', keys: pk, on: true })).status, 400);
  assert.equal((await cook('POST', '/api/expenses', { request_id: '5f1d7a3e-3333-4c2b-9a77-1234567890ab', date: '2027-01-20', cat: 'Продукты', amount: 1 })).status, 403);
  assert.equal((await cook('GET', '/api/money.csv')).status, 403);
  assert.equal((await cook('POST', '/api/deliveries', { date: '2027-01-19', kind: 'ev', ref_id: subId, status: 'ok' })).status, 403);
  assert.deepEqual(cs.orders, []); assert.deepEqual(cs.pool, []);

  await courier('POST', '/api/auth/login', { phone: '931112244', password: 'temporary2' });
  await courier('POST', '/api/auth/change-password', { current_password: 'temporary2', new_password: 'courier99' });
  const rs = (await courier('GET', '/api/state')).body;
  assert.equal(rs.clients[0].phone, '+998 90 555 66 77');
  assert.equal(rs.payments, undefined);
  // курьер отмечает доставку только за сегодня
  assert.equal((await courier('POST', '/api/deliveries', { date: rs.today, kind: 'ev', ref_id: subId, note: 'у ворот' })).status, 200);
  assert.equal((await courier('POST', '/api/deliveries', { date: '2027-01-19', kind: 'ev', ref_id: subId, note: 'вчера' })).status, 403);
  assert.equal((await owner('POST', '/api/deliveries', { date: '2027-01-19', kind: 'ev', ref_id: subId, note: 'вчера' })).status, 200);
  assert.deepEqual(rs.orders, []);
  assert.equal((await courier('POST', '/api/clients', { name: 'Чужой' })).status, 403);
});

test('точка на карте: форма владельца, курьер у ворот, разбор ссылок', async () => {
  // владелец ставит точку в карточке; без полей lat/lng точка сохраняется как была
  assert.equal((await owner('PUT', `/api/clients/${clientId}`, { name: 'Нигора', phone: '+998 90 555 66 77', district: 'Центр', addr: 'ул. Навои, 1', excl: 'рыба', lat: '41.000512', lng: 71.672634 })).status, 200);
  let c = (await owner('GET', '/api/state')).body.clients.find((x) => x.id === clientId);
  assert.equal(c.lat, 41.000512); assert.equal(c.lng, 71.672634);
  await owner('PUT', `/api/clients/${clientId}`, { name: 'Нигора', phone: '+998 90 555 66 77', district: 'Центр', addr: 'ул. Навои, 1', excl: 'рыба' });
  c = (await owner('GET', '/api/state')).body.clients.find((x) => x.id === clientId);
  assert.equal(c.lat, 41.000512); assert.equal(c.excl, 'рыба');
  assert.equal((await owner('PUT', `/api/clients/${clientId}`, { name: 'Нигора', lat: 'abc', lng: 71 })).status, 400);
  assert.equal((await owner('PUT', `/api/clients/${clientId}`, { name: 'Нигора', phone: '+998 90 555 66 77', district: 'Центр', addr: 'ул. Навои, 1', excl: 'рыба', lat: null, lng: null })).status, 200);
  c = (await owner('GET', '/api/state')).body.clients.find((x) => x.id === clientId);
  assert.equal(c.lat, null);
  // точку ставит только владелец (в том числе по GPS у ворот); курьер её видит, повару она не нужна
  assert.equal((await courier('POST', '/api/geo', { kind: 'client', id: clientId, lat: 40.99876, lng: 71.65432 })).status, 403);
  assert.equal((await owner('POST', '/api/geo', { kind: 'client', id: clientId, lat: 40.99876, lng: 71.65432 })).status, 200);
  const rs = (await courier('GET', '/api/state')).body;
  assert.equal(rs.clients.find((x) => x.id === clientId).lng, 71.65432);
  assert.equal((await owner('POST', '/api/geo', { kind: 'client', id: clientId })).status, 400);
  assert.equal((await cook('POST', '/api/geo', { kind: 'client', id: clientId, lat: 41, lng: 71 })).status, 403);
  assert.equal((await cook('GET', '/api/state')).body.clients[0].lat, undefined);
  // точки заказов больше нет — разовые заказы убраны в 1.57.0
  assert.equal((await owner('POST', '/api/geo', { kind: 'order', id: clientId, lat: 41.02, lng: 71.67 })).status, 400);
  // точка кухни (1.64.1) сохраняется сразу, без «Сохранить настройки»; остальные настройки не трогает
  const brand0 = (await owner('GET', '/api/state')).body.cfg.brand;
  assert.equal((await courier('POST', '/api/geo', { kind: 'kitchen', lat: 41.0005, lng: 71.6726 })).status, 403);
  assert.equal((await owner('POST', '/api/geo', { kind: 'kitchen', lat: 'abc', lng: 71 })).status, 400);
  const kp = await owner('POST', '/api/geo', { kind: 'kitchen', lat: 41.0005, lng: 71.6726 });
  assert.equal(kp.status, 200); assert.equal(kp.body.lat, 41.0005);
  let kc = (await courier('GET', '/api/state')).body.cfg;
  assert.deepEqual(kc.kitchen, { lat: 41.0005, lng: 71.6726 }); assert.equal(kc.brand, brand0);
  assert.equal((await owner('POST', '/api/geo', { kind: 'kitchen', lat: '', lng: '' })).status, 200);
  kc = (await owner('GET', '/api/state')).body.cfg;
  assert.deepEqual(kc.kitchen, { lat: null, lng: null });
  // ссылки из карт и координаты
  const g = await owner('POST', '/api/geo/parse', { text: 'https://maps.google.com/maps?q=41.0005%2C71.6726&z=17' });
  assert.equal(g.status, 200); assert.equal(g.body.lat, 41.0005); assert.equal(g.body.far, false);
  assert.equal((await courier('POST', '/api/geo/parse', { text: '41.0, 71.6' })).status, 403);
  const y = await owner('POST', '/api/geo/parse', { text: 'https://yandex.uz/maps/?whatshere%5Bpoint%5D=71.672611%2C41.000522&z=17' });
  assert.equal(y.body.lng, 71.672611);
  assert.equal((await owner('POST', '/api/geo/parse', { text: 'ул. Навои, 27' })).status, 400);
  assert.equal((await cook('POST', '/api/geo/parse', { text: '41.0, 71.6' })).status, 403);
});

test('калории: данные клиента, вес в заметках, права', async () => {
  const bad = await owner('PUT', `/api/clients/${clientId}/body`, { sex: 'f', age: 34, height_cm: 165, weight_kg: '7', activity: 'mid', goal: 'lose' });
  assert.equal(bad.status, 400);
  assert.equal((await owner('PUT', `/api/clients/${clientId}/body`, { sex: 'f', age: 34, height_cm: 165, weight_kg: '72,5', activity: 'mid', goal: 'lose' })).status, 200);
  let st = (await owner('GET', '/api/state')).body;
  const c = st.clients.find((x) => x.id === clientId);
  assert.equal(c.sex, 'f'); assert.equal(c.weight_kg, 72.5); assert.equal(c.height_cm, 165); assert.equal(c.goal, 'lose');
  assert.equal(Number(st.today.slice(0, 4)) - c.birth_year, 34);
  assert.ok(st.notes.some((n) => n.client_id === clientId && n.text === 'Вес на старте: 72,5 кг'));
  await owner('PUT', `/api/clients/${clientId}/body`, { sex: 'f', age: 34, height_cm: 165, weight_kg: 71, activity: 'mid', goal: 'lose' });
  st = (await owner('GET', '/api/state')).body;
  assert.ok(st.notes.some((n) => n.text === 'Вес: 72,5 → 71 кг (−1,5)'));
  // обычное сохранение карточки не стирает данные для калорий
  await owner('PUT', `/api/clients/${clientId}`, { name: 'Нигора', phone: '+998 90 555 66 77', district: 'Центр', addr: 'ул. Навои, 1', excl: 'рыба' });
  assert.equal((await owner('GET', '/api/state')).body.clients.find((x) => x.id === clientId).weight_kg, 71);
  assert.equal((await courier('GET', '/api/state')).body.clients[0].weight_kg, undefined);
  assert.equal((await courier('PUT', `/api/clients/${clientId}/body`, { sex: 'f', age: 30, height_cm: 160, weight_kg: 60, activity: 'low', goal: 'keep' })).status, 403);
});

test('график доставки: каждый день питания ровно в одной доставке', async () => {
  const c = (await owner('GET', '/api/state')).body.cfg;
  assert.deepEqual(c.kcal, { mini: 1000, lite: 1250, bal: 1500, bal2: 1750, sport: 2000, max: 2250, mass: 2500, ou: 820, brk: 550 });
  const put = (delivery, extra = {}) => owner('PUT', '/api/settings', { ...c, delivery, ...extra });
  assert.equal((await put([{ eve: 1, days: [2, 3] }, { eve: 3, days: [4, 5] }, { eve: 5, days: [6] }])).status, 400); // понедельник без доставки
  assert.equal((await put([{ eve: 1, days: [2, 3] }, { eve: 2, days: [3, 4, 5] }, { eve: 5, days: [6] }, { eve: 6, days: [1] }])).status, 400); // среда дважды
  assert.equal((await put([{ eve: 1, days: [2, 3, 5] }, { eve: 3, days: [4] }, { eve: 5, days: [6] }, { eve: 6, days: [1] }])).status, 400); // пятница за 4 дня
  const ok = await put([{ eve: 1, days: [2] }, { eve: 2, days: [3] }, { eve: 3, days: [4] }, { eve: 4, days: [5] }, { eve: 5, days: [6] }, { eve: 6, days: [1] }, { eve: 6, days: [] }], { kcal: { lite: 1200, bal: 1550, sport: 2100 } });
  assert.equal(ok.status, 200);
  const c2 = (await owner('GET', '/api/state')).body.cfg;
  assert.equal(c2.delivery.length, 6); assert.equal(c2.kcal.bal, 1550);
  assert.equal((await put(c.delivery, { kcal: c.kcal })).status, 200);
});

test('рационы, скидки за срок и пробные дни', async () => {
  const c = (await owner('GET', '/api/state')).body.cfg;
  assert.deepEqual(c.disc, { 6: 3, 12: 7, 24: 12 });
  assert.equal(c.trialPct, 22);
  assert.equal(c.prices.max, 139000); assert.equal(c.prices.ou, 55000); assert.equal(c.prices.brk, 35000);
  assert.equal(c.prices.mini, 69000); assert.equal(c.prices.bal2, 109000); assert.equal(c.prices.mass, 159000);
  for (const plan of ['mini', 'bal2', 'max', 'mass']) {
    const r = await owner('POST', '/api/subs', { client_id: clientId, plan, days: 2, start: '2027-03-01', price: 100000, trial: true });
    assert.equal(r.status, 200, plan);
    await owner('POST', `/api/subs/${r.body.id}/delete`);
  }
  // Duo и Morning сняты с продажи (1.57.0): новую подписку не оформить, а старую можно поправить, не меняя рацион
  for (const plan of ['ou', 'brk']) {
    assert.equal((await owner('POST', '/api/subs', { client_id: clientId, plan, days: 6, start: '2027-03-01', price: 100000 })).status, 400, plan);
    const old = require('node:crypto').randomUUID();
    db.run("INSERT INTO subs(id, client_id, plan, days, start, price, created_at, updated_at) VALUES (?,?,?,6,'2027-03-01',300000,'2027-01-01T00:00:00Z','2027-01-01T00:00:00Z')", old, clientId, plan);
    assert.equal((await owner('PUT', `/api/subs/${old}`, { client_id: clientId, plan, days: 6, start: '2027-03-02', price: 300000 })).status, 200, plan);
    assert.equal((await owner('PUT', `/api/subs/${old}`, { client_id: clientId, plan: plan === 'ou' ? 'brk' : 'ou', days: 6, start: '2027-03-02', price: 300000 })).status, 400, plan);
    await owner('POST', `/api/subs/${old}/delete`);
  }
  assert.equal((await owner('POST', '/api/subs', { client_id: clientId, plan: 'giga', days: 6, start: '2027-03-01', price: 1 })).status, 400);
  // направление подписки: своё, по рациону по умолчанию, неизвестное — ошибка
  const g1 = await owner('POST', '/api/subs', { client_id: clientId, plan: 'bal', goal: 'lose', days: 6, start: '2027-03-01', price: 1 });
  const g2 = await owner('POST', '/api/subs', { client_id: clientId, plan: 'max', days: 6, start: '2027-03-01', price: 1 });
  const g3 = await owner('POST', '/api/subs', { client_id: clientId, plan: 'mini', days: 6, start: '2027-03-01', price: 1 });
  assert.equal((await owner('POST', '/api/subs', { client_id: clientId, plan: 'bal', goal: 'detox', days: 6, start: '2027-03-01', price: 1 })).status, 400);
  let gs = (await owner('GET', '/api/state')).body.subs;
  assert.equal(gs.find((x) => x.id === g1.body.id).goal, 'lose');
  assert.equal(gs.find((x) => x.id === g2.body.id).goal, 'gain');
  assert.equal(gs.find((x) => x.id === g3.body.id).goal, 'lose');
  assert.equal((await owner('PUT', `/api/subs/${g1.body.id}`, { client_id: clientId, plan: 'sport', goal: 'sport', days: 6, start: '2027-03-01', price: 1 })).status, 200);
  assert.equal((await owner('PUT', `/api/subs/${g2.body.id}`, { client_id: clientId, plan: 'sport', days: 6, start: '2027-03-01', price: 1 })).status, 200);
  gs = (await owner('GET', '/api/state')).body.subs;
  assert.equal(gs.find((x) => x.id === g1.body.id).goal, 'sport');
  assert.equal(gs.find((x) => x.id === g2.body.id).goal, 'gain'); // без goal направление не теряется
  const ck = (await cook('GET', '/api/state')).body.subs.find((x) => x.id === g1.body.id);
  if (ck) assert.equal(ck.goal, undefined); // повару направление не нужно
  for (const x of [g1, g2, g3]) await owner('POST', `/api/subs/${x.body.id}/delete`);
  // старые скидки 3/5/8%, которые никто не менял, переходят на новую лесенку; свои скидки остаются
  db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", JSON.stringify({ disc: { 6: 3, 12: 5, 24: 8 } }));
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.disc, { 6: 3, 12: 7, 24: 12 });
  db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", JSON.stringify({ disc: { 6: 2, 12: 5, 24: 8 } }));
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.disc, { 6: 2, 12: 5, 24: 8 });
  const r = await owner('PUT', '/api/settings', { ...c, disc: { 6: 3, 12: 5, 24: 8 }, trialPct: 25, kcal: { ...c.kcal, brk: 560 } });
  assert.equal(r.status, 200);
  const c2 = (await owner('GET', '/api/state')).body.cfg; // сохранённые вручную 3/5/8% уже не трогаем
  assert.deepEqual(c2.disc, { 6: 3, 12: 5, 24: 8 }); assert.equal(c2.trialPct, 25); assert.equal(c2.kcal.brk, 560);
  assert.equal((await owner('PUT', '/api/settings', { ...c, trialPct: 80 })).status, 400);
  // соцсети для сайта: имя из ссылки или с @; неверное имя не сохраняется; без поля — остаются прежние
  assert.equal((await owner('PUT', '/api/settings', { ...c, social: { instagram: 'https://www.instagram.com/ritmo.food/?hl=ru', telegram: '@ritmo_food' } })).status, 200);
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.social, { instagram: 'ritmo.food', telegram: 'ritmo_food' });
  assert.equal((await owner('PUT', '/api/settings', { ...c, social: undefined })).status, 200);
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.social, { instagram: 'ritmo.food', telegram: 'ritmo_food' });
  for (const bad of [{ instagram: 'ритмо' }, { telegram: 't.me/+AbCdEf' }, { instagram: 'a b' }]) assert.equal((await owner('PUT', '/api/settings', { ...c, social: bad })).status, 400, JSON.stringify(bad));
  assert.equal((await owner('PUT', '/api/settings', { ...c, social: { instagram: '', telegram: '' } })).status, 200);
  // точка кухни: сохраняется, без поля — остаётся, пустая — стирается, неверная — 400
  assert.equal((await owner('PUT', '/api/settings', { ...c, kitchen: { lat: '41.001', lng: '71.672' } })).status, 200);
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.kitchen, { lat: 41.001, lng: 71.672 });
  assert.equal((await owner('PUT', '/api/settings', { ...c, kitchen: undefined })).status, 200);
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.kitchen, { lat: 41.001, lng: 71.672 });
  assert.equal((await owner('PUT', '/api/settings', { ...c, kitchen: { lat: 'abc', lng: '71' } })).status, 400);
  assert.equal((await owner('PUT', '/api/settings', { ...c, kitchen: { lat: '', lng: '' } })).status, 200);
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.kitchen, { lat: null, lng: null });
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.social, { instagram: '', telegram: '' });
  assert.equal((await owner('PUT', '/api/settings', c)).status, 200);
});

test('еженедельный опрос и напоминания о продлении', async () => {
  const before = (await owner('GET', '/api/state')).body.clients.find((x) => x.id === clientId).weight_kg;
  assert.equal((await owner('POST', `/api/clients/${clientId}/checkin`, {})).status, 400);
  assert.equal((await owner('POST', `/api/clients/${clientId}/checkin`, { weight_kg: '12' })).status, 400);
  assert.equal((await owner('POST', `/api/clients/${clientId}/checkin`, { weight_kg: '70,4', text: 'бодрее' })).status, 200);
  let st = (await owner('GET', '/api/state')).body;
  assert.equal(st.clients.find((x) => x.id === clientId).weight_kg, 70.4);
  assert.ok(st.notes.some((n) => n.client_id === clientId && n.text.startsWith(`Вес: ${String(before).replace('.', ',')} → 70,4 кг`) && n.text.endsWith(' · бодрее')));
  assert.equal((await owner('POST', `/api/clients/${clientId}/checkin`, { text: 'всё хорошо' })).status, 200);
  assert.equal((await cook('POST', `/api/clients/${clientId}/checkin`, { text: 'x' })).status, 403);
  // напоминания: опрос без подписки, продление — только со своей подпиской, повтор за день не дублируется
  const sid = st.subs.find((x) => x.client_id === clientId).id;
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'week' })).status, 200);
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'week' })).status, 200);
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'renew' })).status, 400);
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'renew', ref_id: sid })).status, 200);
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'call', ref_id: sid })).status, 400);
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'skip', ref_id: sid })).status, 200);
  // напоминание об оплате («Должники» на «Сегодня») — тоже только со своей подпиской
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'pay' })).status, 400);
  assert.equal((await owner('POST', '/api/reminders', { client_id: clientId, kind: 'pay', ref_id: sid })).status, 200);
  assert.equal((await cook('POST', '/api/reminders', { client_id: clientId, kind: 'pay', ref_id: sid })).status, 403);
  st = (await owner('GET', '/api/state')).body;
  assert.ok(st.reminders.some((r) => r.kind === 'pay' && r.ref_id === sid));
  assert.equal(st.reminders.filter((r) => r.kind === 'week').length, 1);
  assert.ok(st.reminders.some((r) => r.kind === 'skip' && r.ref_id === sid));
  assert.equal((await owner('POST', '/api/reminders/clear', { client_id: clientId, kind: 'skip' })).status, 200);
  assert.ok(!(await owner('GET', '/api/state')).body.reminders.some((r) => r.kind === 'skip'));
  assert.equal((await courier('GET', '/api/state')).body.reminders, undefined);
  assert.equal((await courier('POST', '/api/reminders', { client_id: clientId, kind: 'week' })).status, 403);
});

test('замена нелюбимых блюд', async () => {
  const st = (await owner('GET', '/api/state')).body;
  assert.equal(st.menu.backup.length, 5);
  const dish = st.menu.days[0].find((m) => m[0] === 'Ужин')[1];
  const key = 'Ужин|' + dish;
  const r = await owner('PUT', `/api/clients/${clientId}/swaps`, { swaps: [key, key] });
  assert.equal(r.status, 200); assert.deepEqual(r.body.swaps, [key]);
  assert.deepEqual((await owner('GET', '/api/state')).body.clients.find((x) => x.id === clientId).swaps, [key]);
  assert.equal((await owner('PUT', `/api/clients/${clientId}/swaps`, { swaps: ['Ужин|Пицца'] })).status, 400);
  assert.equal((await owner('PUT', `/api/clients/${clientId}/swaps`, {})).status, 400);
  assert.equal((await cook('PUT', `/api/clients/${clientId}/swaps`, { swaps: [] })).status, 403);
  const ck = (await cook('GET', '/api/state')).body.clients.find((x) => x.id === clientId);
  if (ck) assert.deepEqual(ck.swaps, [key]); // повар видит замены, чтобы положить запасное блюдо
  assert.equal((await owner('PUT', `/api/clients/${clientId}/swaps`, { swaps: [] })).status, 200);
});

test('меню: 14 дней по 5 приёмов, у каждого продукта есть цена, замены переносятся на новые блюда', async () => {
  const m = (await owner('GET', '/api/state')).body.menu;
  assert.equal(m.days.length, 14);
  for (const d of m.days) assert.deepEqual(d.map((x) => x[0]), ['Завтрак', 'Перекус', 'Обед', 'Полдник', 'Ужин']);
  // калории приёмов по техкартам: из них кухня считает множители порций; день Ritmo Balance — около 1500 ккал
  assert.deepEqual(Object.keys(m.mealKcal), ['Завтрак', 'Перекус', 'Обед', 'Полдник', 'Ужин']);
  const day = Object.values(m.mealKcal).reduce((a, b) => a + b, 0);
  assert.ok(day > 1450 && day < 1600, String(day));
  for (const [, , ing] of [...m.days.flat(), ...m.backup]) for (const [n, g] of ing) { assert.ok(m.prices[n] > 0, n); assert.ok(g > 0, n); }
  const keys = new Set(m.days.flat().map(([a, b]) => a + '|' + b));
  // замены из миграции 010 могли указывать на блюда, которые 011 убрала, поэтому проверяем последнюю
  const sql = fs.readFileSync(path.join(__dirname, '..', 'server', 'migrations', '011_no_hake.sql'), 'utf8');
  for (const [, to] of sql.matchAll(/'"([^"|]+\|[^"]+)"'\)/g)) assert.ok(keys.has(to), to);
  const all = JSON.stringify(m.days);
  for (const w of ['хек', 'хумус', 'сузьм', 'Хек', 'Хумус', 'Сузьм']) assert.ok(!all.includes(w), w);
});

test('неверный пароль и ограничение попыток', async () => {
  const x = client();
  for (let i = 0; i < 8; i++) assert.equal((await x('POST', '/api/auth/login', { phone: '+998 99 000 00 00', password: 'nopenope' })).status, 401);
  assert.equal((await x('POST', '/api/auth/login', { phone: '+998 99 000 00 00', password: 'nopenope' })).status, 429);
});

test('настройки, пример данных и резервная копия', async () => {
  const st = (await owner('GET', '/api/state')).body;
  const c = st.cfg;
  const keep = { ...c.prices, bal: 92000 }; for (const k of ['ou', 'brk', 'lunch', 'snack', 'kids', 'iftar']) delete keep[k];
  const r = await owner('PUT', '/api/settings', { ...c, prices: keep, poolPct: undefined, ingPrices: { 'куриное филе': 55000 } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const st2 = (await owner('GET', '/api/state')).body;
  assert.equal(st2.cfg.prices.bal, 92000);
  assert.equal(st2.cfg.prices.ou, c.prices.ou, 'цена снятого с продажи Duo — как была'); assert.equal(st2.cfg.poolPct, c.poolPct);
  assert.equal(st2.menu.prices['куриное филе'], 55000);
  assert.equal((await owner('POST', '/api/demo/load')).status, 200);
  assert.equal((await owner('POST', '/api/demo/load')).status, 409);
  const st3 = (await owner('GET', '/api/state')).body;
  assert.equal(st3.clients.filter((x) => x.demo).length, 7);
  assert.ok(st3.subs.some((x) => x.demo && x.plan === 'lite') && st3.subs.some((x) => x.demo && x.plan === 'max'));
  assert.ok(!st3.subs.some((x) => x.demo && ['ou', 'brk'].includes(x.plan)) && !st3.orders.some((x) => x.demo) && !st3.pool.some((x) => x.demo));
  const tr = st3.subs.find((x) => x.demo && x.trial);
  assert.equal(tr.days, 2); assert.equal(tr.price, 144000); // Ritmo Balance 92 000 × 2 − 22%, до тысячи
  assert.ok(st3.clients.some((x) => x.demo && x.swaps.length === 1));
  assert.equal((await owner('POST', '/api/demo/clear')).status, 200);
  const st4 = (await owner('GET', '/api/state')).body;
  assert.equal(st4.clients.filter((x) => x.demo).length, 0);
  assert.equal(st4.clients.length, 1);
  const bk = await owner('POST', '/api/system/backup');
  assert.equal(bk.status, 200); assert.match(bk.body.name, /^pp-manual-/);
  const sys = await owner('GET', '/api/system');
  assert.equal(sys.body.backups.length, 1);
  const ex = await owner('GET', '/api/export.json');
  assert.equal(ex.status, 200); assert.equal(ex.body.app, 'pp-kitchen');
});

test('страница и статика отдаются с защитными заголовками', async () => {
  const r = await fetch(base + '/staff');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(r.headers.get('content-security-policy'), /img-src 'self' data: https:\/\/tile\.openstreetmap\.org/);
  assert.match(r.headers.get('permissions-policy'), /geolocation=\(self\)/);
  const html = await r.text();
  assert.match(html, /app\.js\?v=[0-9a-f]{12}/);
  assert.match(html, /vendor\/leaflet\/leaflet\.js\?v=[0-9a-f]{12}/);
  const css = await (await fetch(base + '/style.css')).text();
  assert.match(css, /onest-cyrillic-400-normal\.woff2\?v=[0-9a-f]{12}/);
  assert.equal((await fetch(base + '/api/health')).status, 200);
});

test('CHANGELOG.md совпадает с версией', async () => {
  // при каждом обновлении программы: версия в package.json и запись в CHANGELOG.md (см. CLAUDE.md)
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const vs = app.readChangelog();
  assert.ok(vs.length > 0, 'в CHANGELOG.md нет версий');
  assert.equal(vs[0].version, pkg.version, 'верхняя запись CHANGELOG.md должна быть про версию из package.json');
  const num = (v) => v.split('.').map(Number);
  for (let i = 0; i < vs.length; i++) {
    assert.ok(vs[i].items.length > 0 && vs[i].date, `у версии ${vs[i].version} нет даты или пунктов`);
    if (i) { const [a, b] = [num(vs[i - 1].version), num(vs[i].version)]; assert.ok(a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]))), `версии идут не по убыванию: ${vs[i - 1].version} → ${vs[i].version}`); }
  }
  const r = await owner('GET', '/api/changelog');
  assert.equal(r.status, 200);
  assert.equal(r.body.version, pkg.version);
  assert.equal(r.body.versions[0].version, pkg.version);
  assert.equal((await client()('GET', '/api/changelog')).status, 401);
  assert.equal((await owner('GET', '/api/health')).body.version, pkg.version);
});

test('доставленные приёмы: сервер считает сумку при каждой отметке, итог — в подписке', async () => {
  const c = await owner('POST', '/api/clients', { name: 'Шахноза', phone: '+998 90 777 88 99' });
  // Ritmo Lite: 4 приёма в день (без полдника), 6 дней со вторника 2 февраля 2027
  const s = await owner('POST', '/api/subs', { client_id: c.body.id, plan: 'lite', days: 6, start: '2027-02-02', price: 436500, pay: 'later' });
  const sid = s.body.id;
  const got = async () => (await owner('GET', '/api/state')).body.subs.find((x) => x.id === sid).got;
  assert.deepEqual(await got(), { ok: 0, okDays: 0, fail: 0, failDays: 0 });
  // каждый вечер — на завтра: в понедельник 1 февраля везём вторник, 1 день × 4 приёма
  const r = await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: sid, status: 'ok' });
  assert.equal(r.status, 200); assert.equal(r.body.days, 1); assert.equal(r.body.meals, 4);
  assert.equal((await owner('POST', '/api/deliveries', { date: '2027-02-03', kind: 'ev', ref_id: sid, status: 'fail' })).body.meals, 4);
  assert.deepEqual(await got(), { ok: 4, okDays: 1, fail: 4, failDays: 1 });
  // комментарий не меняет счёт; снятая отметка уходит из «доставлено»
  await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: sid, note: 'у ворот' });
  assert.equal((await got()).ok, 4);
  await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: sid, status: '' });
  assert.equal((await got()).ok, 0);
  // курьер не может отметить чужой день
  assert.equal((await courier('POST', '/api/deliveries', { date: '2027-02-05', kind: 'ev', ref_id: sid, status: 'ok' })).status, 403);
  // старые отметки без сумки досчитываются при запуске
  db.run("INSERT INTO deliveries(date, kind, ref_id, status, note, cash, cash_accepted, updated_at) VALUES ('2027-02-05', 'ev', ?, 'ok', '', 0, 0, '2027-02-05T15:00:00Z')", sid);
  const dom = require('../server/domain');
  assert.equal(dom.fillBags(), 1);
  assert.deepEqual(await got(), { ok: 4, okDays: 1, fail: 4, failDays: 1 });
  // приёмов в дне — как в интерфейсе: у каждого рациона своё число
  assert.deepEqual(Object.keys(dom.MEALS_N).sort(), ['bal', 'bal2', 'brk', 'mass', 'max', 'mini', 'lite', 'ou', 'sport'].sort());
  assert.equal(dom.MEALS_N.ou, 2); assert.equal(dom.MEALS_N.mini, 4); assert.equal(dom.MEALS_N.bal, 5);
});

test('наклейки: КБЖУ каждого продукта меню и настройки наклейки', async () => {
  const st = (await owner('GET', '/api/state')).body, m = st.menu;
  for (const [, , ing] of [...m.days.flat(), ...m.backup]) for (const [n] of ing) { assert.ok(Array.isArray(m.nutr[n]) && m.nutr[n].length === 4, n); }
  // день Ritmo Balance по КБЖУ продуктов — те же ~1530 ккал, что в техкартах
  const day = (d) => d.reduce((a, [, , ing]) => a + ing.reduce((b, [n, g]) => b + g / 100 * m.nutr[n][0], 0), 0);
  const avg = m.days.reduce((a, d) => a + day(d), 0) / m.days.length;
  assert.ok(Math.abs(avg - Object.values(m.mealKcal).reduce((a, b) => a + b, 0)) < 5, String(avg));
  assert.deepEqual(st.cfg.label, { w: 58, h: 60, shelf: 48, store: '+2…+6 °C', qr: true, roll: 'plain' });
  const put = (label) => owner('PUT', '/api/settings', { ...st.cfg, label });
  assert.equal((await put({ w: 10, h: 40, shelf: 48, store: 'x' })).status, 400);
  assert.equal((await put({ w: 40, h: 30, shelf: 72, store: '+4 °C' })).status, 200);
  assert.deepEqual((await owner('GET', '/api/state')).body.cfg.label, { w: 40, h: 30, shelf: 72, store: '+4 °C', qr: true, roll: 'plain' });
  // рулон: белый, с полосой или с окном; без поля в запросе — остаётся как был; старое «pre: да» из версии 1.31 — полоса
  const roll = async () => (await owner('GET', '/api/state')).body.cfg.label.roll;
  assert.equal((await put({ w: 58, h: 60, shelf: 48, store: 'x', roll: 'window' })).status, 200);
  assert.equal(await roll(), 'window');
  assert.equal((await put({ w: 58, h: 60, shelf: 48, store: 'x' })).status, 200);
  assert.equal(await roll(), 'window');
  assert.equal((await put({ w: 58, h: 60, shelf: 48, store: 'x', roll: 'gold' })).status, 400);
  assert.equal((await put({ w: 58, h: 60, shelf: 48, store: 'x', pre: true })).status, 200);
  assert.equal(await roll(), 'band');
  assert.equal((await owner('GET', '/api/state')).body.cfg.label.pre, undefined);
  assert.equal((await put({ w: 58, h: 60, shelf: 48, store: 'x', roll: 'plain' })).status, 200);
  // вид наклеек один: старое поле «style» из прежней версии программы не мешает сохранить и не сохраняется
  assert.equal((await put({ w: 58, h: 60, shelf: 48, store: 'x', style: 'c' })).status, 200);
  assert.equal((await owner('GET', '/api/state')).body.cfg.label.style, undefined);
  assert.equal((await put(st.cfg.label)).status, 200);
});

test('SMS: тестовый режим, расписание, один раз, отказ клиента, права', async () => {
  const dom = require('../server/domain');
  const st = (await owner('GET', '/api/state')).body, T = st.today;
  assert.equal(st.cfg.sms.on, false);
  assert.equal((await dom.smsTick({ hour: 18 })), 0); // выключено — ничего не уходит
  // клиент с подпиской: 3 дня питания с сегодня — завтра и послезавтра последние, а сегодня вечером доставка
  const c = await owner('POST', '/api/clients', { name: 'Зарина Алиева', phone: '+998 93 777 11 22' });
  const s = await owner('POST', '/api/subs', { client_id: c.body.id, plan: 'bal', days: 3, start: T, price: 267000, pay: 'later' });
  assert.equal(s.status, 200);
  const off = await owner('POST', '/api/clients', { name: 'Без SMS', phone: '+998 93 777 11 33', sms_off: true });
  await owner('POST', '/api/subs', { client_id: off.body.id, plan: 'bal', days: 3, start: T, price: 267000, pay: 'later' });
  assert.equal((await owner('GET', '/api/state')).body.clients.find((x) => x.id === off.body.id).sms_off, true);
  const sms = { ...st.cfg.sms, on: true, phone: '+998 90 000 00 01' };
  assert.equal((await owner('PUT', '/api/settings', { ...st.cfg, sms })).status, 200);
  await dom.smsTick({ hour: 8 }); // ночью и утром до 9 не пишем
  const rows = () => db.all('SELECT kind, text, status FROM sms_log WHERE client_id = ? ORDER BY kind', c.body.id);
  assert.equal(rows().length, 0);
  await dom.smsTick({ hour: 18 });
  const r1 = rows();
  assert.deepEqual(r1.map((r) => r.kind), ['renew', 'welcome'].concat(r1.some((r) => r.kind === 'delivery') ? ['delivery'] : []).sort());
  for (const r of r1) { assert.equal(r.status, 'test'); assert.ok(r.text.startsWith('Здравствуйте, Зарина!'), r.text); assert.ok(!/\{/.test(r.text), r.text); }
  assert.ok(r1.find((r) => r.kind === 'renew').text.includes('+998900000001')); // телефон без пробелов — короче
  await dom.smsTick({ hour: 19 }); // повторно не уходит
  assert.equal(rows().length, r1.length);
  assert.equal(db.all('SELECT 1 FROM sms_log WHERE client_id = ?', off.body.id).length, 0);
  // экран SMS и проверка на свой номер — только владелец
  const v = await owner('GET', '/api/sms');
  assert.equal(v.body.mode, 'test'); assert.ok(v.body.log.length >= r1.length);
  assert.equal((await owner('POST', '/api/sms/test', {})).body.status, 'test');
  assert.equal((await cook('GET', '/api/sms')).status, 403);
  assert.equal((await courier('POST', '/api/sms/test', {})).status, 403);
  assert.equal(dom.smsFill('{имя}, до {дата} {нет}', { имя: 'Аня', дата: '2 дек' }), 'Аня, до 2 дек {нет}');
  // каждое сообщение — не больше 2 SMS (134 знака): длинный шаблон не сохраняется, при отправке лишнее обрезается
  assert.equal(dom.SMS_MAX, 134);
  for (const k of ['delivery', 'renew', 'welcome']) { assert.ok(dom.smsWorst(st.cfg.sms[k].text, '+998 90 000 00 01') <= 134, k); assert.ok(st.cfg.sms[k].text.startsWith('Здравствуйте, {имя}!'), k); }
  for (const r of db.all('SELECT text FROM sms_log')) assert.ok(r.text.length <= 134, r.text);
  const long = { ...sms, delivery: { ...sms.delivery, text: sms.delivery.text + ' Спасибо, что вы с нами, ждём ваших отзывов!' } };
  const bad = await owner('PUT', '/api/settings', { ...st.cfg, sms: long });
  assert.equal(bad.status, 400); assert.match(bad.body.error.message, /до \d+ знаков/);
  assert.equal(dom.smsFit('слово '.repeat(40)).length <= 134, true);
  assert.equal((await owner('POST', '/api/sms/test', { text: 'я'.repeat(135) })).status, 400);
  assert.equal((await owner('PUT', '/api/settings', { ...st.cfg })).status, 200);
});

test('SMS: шлюз Eskiz — вход, отправка, повторный вход после 401', async () => {
  const http = require('node:http');
  const seen = []; let tokens = 0, reject = true;
  const gw = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
      const field = (k) => { const m = b.match(new RegExp(`name="${k}"\\r\\n\\r\\n([^\\r]*)`)); return m ? m[1] : null; };
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/auth/login') { tokens++; return res.end(JSON.stringify({ message: 'token_generated', data: { token: 'tok' + tokens } })); }
      if (req.url === '/api/message/sms/send') {
        if (reject && req.headers.authorization === 'Bearer tok1') { reject = false; res.statusCode = 401; return res.end('{}'); }
        seen.push({ auth: req.headers.authorization, to: field('mobile_phone'), text: field('message'), from: field('from') });
        return res.end(JSON.stringify({ id: 'msg-1', message: 'Waiting for SMS provider', status: 'waiting' }));
      }
      if (req.url === '/api/user/get-limit') return res.end(JSON.stringify({ data: { balance: 15000 } }));
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((r) => gw.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { PP_SMS_URL: `http://127.0.0.1:${gw.address().port}/api`, PP_SMS_EMAIL: 'owner@example.uz', PP_SMS_PASSWORD: 'x', PP_SMS_FROM: '4546' });
  try {
    const r = await owner('POST', '/api/sms/test', { phone: '90 123 45 67', text: 'Это тест от Eskiz' });
    assert.equal(r.status, 200); assert.equal(r.body.status, 'sent');
    assert.equal(tokens, 2); // первый токен шлюз отверг — вошли заново
    assert.deepEqual(seen, [{ auth: 'Bearer tok2', to: '998901234567', text: 'Это тест от Eskiz', from: '4546' }]);
    const v = (await owner('GET', '/api/sms')).body;
    assert.equal(v.mode, 'live'); assert.equal(v.balance, 15000); assert.equal(v.log[0].status, 'sent');
    assert.equal((await owner('POST', '/api/sms/test', { phone: '123' })).status, 400);
  } finally {
    for (const k of ['PP_SMS_URL', 'PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_SMS_FROM']) delete process.env[k];
    require('../server/sms').resetToken(); gw.close();
  }
});

test('клиент: имя и фамилия раздельно, старый запрос с одним name тоже работает', async () => {
  const a = await owner('POST', '/api/clients', { first_name: '  Гульноза ', last_name: 'Абдуллаева', phone: '+998 90 321 00 11' });
  assert.equal(a.status, 200);
  const get = async (id) => (await owner('GET', '/api/state')).body.clients.find((x) => x.id === id);
  let c = await get(a.body.id);
  assert.deepEqual([c.first_name, c.last_name, c.name], ['Гульноза', 'Абдуллаева', 'Гульноза Абдуллаева']);
  assert.equal((await owner('PUT', `/api/clients/${a.body.id}`, { first_name: 'Гульноза', last_name: 'Каримова' })).status, 200);
  c = await get(a.body.id);
  assert.equal(c.name, 'Гульноза Каримова');
  assert.equal((await owner('POST', '/api/clients', { first_name: '', last_name: 'Без имени' })).status, 400);
  const b = await owner('POST', '/api/clients', { name: 'Ойша  Тошпулатова Бахтиёровна' });
  c = await get(b.body.id);
  assert.deepEqual([c.first_name, c.last_name], ['Ойша', 'Тошпулатова Бахтиёровна']);
  const one = await owner('POST', '/api/clients', { name: 'Офис' });
  c = await get(one.body.id);
  assert.deepEqual([c.first_name, c.last_name, c.name], ['Офис', '', 'Офис']);
  // повару клиенты без подписки не видны
  assert.equal((await cook('GET', '/api/state')).body.clients.find((x) => x.id === a.body.id), undefined);
});

test('подписка на завтра: если доставку завтрашнего дня уже отвезли, первый день едет сегодня вечером', async () => {
  const time = require('../server/time');
  time.setTestNow('2027-02-02T05:00:00Z'); // вторник 2 февраля 2027, 10:00 по Ташкенту
  // прежний график «через день, сразу на 2 дня» — при нём первый день бывает уже отвезён
  const keepCfg = (db.get("SELECT value FROM settings WHERE key = 'cfg'") || {}).value;
  const dom0 = require('../server/domain');
  db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    JSON.stringify({ ...dom0.cfg(), dlvPast: [], delivery: [{ eve: 1, days: [2, 3] }, { eve: 3, days: [4, 5] }, { eve: 5, days: [6] }, { eve: 6, days: [1] }] }), time.nowIso());
  // через два месяца сеансы истекли — входим заново
  assert.equal((await owner('POST', '/api/auth/login', { phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  assert.equal((await cook('POST', '/api/auth/login', { phone: '+998 93 111 22 33', password: 'cookpass99' })).status, 200);
  try {
    const c = await owner('POST', '/api/clients', { first_name: 'Севара', last_name: 'Назарова', phone: '+998 90 222 33 44' });
    // среду по графику везут в понедельник вечером — он прошёл, поэтому среда едет сегодня, во вторник
    const s = await owner('POST', '/api/subs', { client_id: c.body.id, plan: 'lite', days: 6, start: '2027-02-03', price: 436500, pay: 'later' });
    assert.equal(s.status, 200); assert.equal(s.body.first_eve, '2027-02-02');
    const sub = (await owner('GET', '/api/state')).body.subs.find((x) => x.id === s.body.id);
    assert.equal(sub.fe, '2027-02-02');
    assert.equal((await cook('GET', '/api/state')).body.subs.find((x) => x.id === s.body.id).fe, '2027-02-02');
    const tue = await owner('POST', '/api/deliveries', { date: '2027-02-02', kind: 'ev', ref_id: s.body.id, status: 'ok' });
    assert.deepEqual([tue.body.days, tue.body.meals], [1, 4]); // в сумке только среда
    const wed = await owner('POST', '/api/deliveries', { date: '2027-02-03', kind: 'ev', ref_id: s.body.id, status: 'ok' });
    assert.equal(wed.body.days, 2); // дальше — по графику: в среду вечером четверг и пятница
    const mon = await owner('POST', '/api/deliveries', { date: '2027-02-01', kind: 'ev', ref_id: s.body.id, status: 'ok' });
    assert.equal(mon.body.days, 0); // в понедельник этой подписке везти нечего
    // со четверга — по графику (среда вечером), переносить нечего; перенос первого дня пересчитывает первую доставку
    const t2 = await owner('POST', '/api/subs', { client_id: c.body.id, plan: 'bal', days: 6, start: '2027-02-04', price: 534000, pay: 'later' });
    assert.equal(t2.body.first_eve, null);
    assert.equal((await owner('PUT', `/api/subs/${s.body.id}`, { plan: 'lite', days: 6, start: '2027-02-04', price: 436500 })).status, 200);
    assert.equal((await owner('GET', '/api/state')).body.subs.find((x) => x.id === s.body.id).fe, null);
    // SMS о доставке сегодня вечером — тоже с учётом первой доставки
    await owner('PUT', `/api/subs/${s.body.id}`, { plan: 'lite', days: 6, start: '2027-02-03', price: 436500 });
    const dom = require('../server/domain');
    const st = (await owner('GET', '/api/state')).body;
    const due = dom.smsDue({ ...st.cfg, sms: { ...st.cfg.sms, on: true } }, '2027-02-02', 18).filter((j) => j.client && j.client.id === c.body.id && j.kind === 'delivery');
    assert.equal(due.length, 1); assert.match(due[0].text, /3 фев/);
  } finally {
    time.setTestNow(null);
    if (keepCfg) db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", keepCfg); else db.run("DELETE FROM settings WHERE key = 'cfg'");
  }
});

test('2.2.0: очистка после проверок — остаются расходы, сотрудники и настройки; копия до очистки; расходы за всё время', async () => {
  // данные для проверки: клиент с подпиской и оплатой, разовая доставка, расходы в разные месяцы
  const cl = await owner('POST', '/api/clients', { name: 'Тест Очистки', phone: '+998 90 555 44 33', district: 'Центр' });
  assert.equal(cl.status, 200);
  const cid = cl.body.id || (cl.body.client && cl.body.client.id);
  await owner('POST', '/api/subs', { client_id: cid, plan: 'bal', days: 6, start: '2027-03-01', paid: 'yes', pay_method: 'наличные' });
  const e1 = await owner('POST', '/api/expenses', { request_id: '7d2f2b1e-1c3a-4e5b-9a6f-0b1c2d3e4f51', date: '2026-11-03', cat: 'Продукты', amount: 150000, note: 'старый расход' });
  assert.equal(e1.status, 200);
  await owner('POST', '/api/expenses', { request_id: '7d2f2b1e-1c3a-4e5b-9a6f-0b1c2d3e4f52', date: '2027-01-10', cat: 'Упаковка', amount: 40000 });
  const st = (await owner('GET', '/api/state')).body;
  assert.ok(st.expAll && st.expAll.byMonth.length >= 2, 'итоги расходов по месяцам');
  assert.ok(st.expAll.first <= '2026-11-03', 'с первой записи, без ограничения по датам');
  assert.ok(st.expAll.byCat.some((x) => x.cat === 'Продукты'));
  const expBefore = db.get('SELECT count(*) AS n, sum(amount) AS s FROM expenses WHERE cancelled_at IS NULL');
  const staffBefore = db.get('SELECT count(*) AS n FROM staff').n;
  // только владелец; превью — числа
  assert.equal((await cook('GET', '/api/system/wipe')).status, 403);
  const pv = await owner('GET', '/api/system/wipe');
  assert.equal(pv.status, 200);
  assert.ok(pv.body.del.clients >= 1 && pv.body.del.subs >= 1);
  assert.equal(pv.body.keep.expenses, expBefore.n);
  // неверное подтверждение — ничего не удаляется
  assert.equal((await owner('POST', '/api/system/wipe', { confirm: pv.body.del.clients + 1 })).status, 400);
  assert.ok(db.get('SELECT count(*) AS n FROM clients').n >= 1);
  const r = await owner('POST', '/api/system/wipe', { confirm: pv.body.del.clients });
  assert.equal(r.status, 200);
  assert.match(r.body.backup, /^pp-prewipe-/);
  for (const t of ['clients', 'subs', 'orders', 'payments', 'deliveries', 'kitchen_marks', 'pool_days', 'sub_pauses', 'client_notes', 'reminders', 'weights', 'notices', 'sms_log', 'client_sessions']) {
    assert.equal(db.get(`SELECT count(*) AS n FROM ${t}`).n, 0, t);
  }
  const expAfter = db.get('SELECT count(*) AS n, sum(amount) AS s FROM expenses WHERE cancelled_at IS NULL');
  assert.deepEqual(expAfter, expBefore, 'расходы на месте');
  assert.equal(db.get('SELECT count(*) AS n FROM staff').n, staffBefore, 'сотрудники на месте');
  assert.equal((await owner('GET', '/api/state')).status, 200, 'владелец остаётся в программе');
  // копия до очистки — с клиентами, её можно скачать
  const sys = (await owner('GET', '/api/system')).body;
  assert.ok(sys.backups.some((b) => b.name === r.body.backup));
  assert.ok(db.get("SELECT 1 AS x FROM audit_log WHERE action = 'wipe_test_data'"));
});
