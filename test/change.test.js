'use strict';
// Смена рациона по ходу подписки: с какого дня, деление подписки, деньги (доплата курьеру, онлайн, баланс), повторная смена,
// неоплаченная подписка, ещё не начавшаяся подписка, зачёт баланса при покупке.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_PAYME_ID', 'PP_PAYME_KEY', 'PP_CLICK_SERVICE_ID', 'PP_CLICK_MERCHANT_ID', 'PP_CLICK_SECRET', 'PP_CANONICAL_HOST']) delete process.env[k];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-chg-'));
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const dom = require('../server/domain');
const change = require('../server/change');
const cabinet = require('../server/cabinet');
let server; let base;

function agent() {
  const jar = {};
  return async (method, url, body) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-PP-CSRF': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const m = c.match(/^(pp_sid|rt_my)=([^;]*)/); if (m) jar[m[1]] = m[2]; }
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; }
    return { status: r.status, body: j };
  };
}
const lastCode = (phone) => { const r = db.get("SELECT text FROM sms_log WHERE kind = 'code' AND phone = ? ORDER BY created_at DESC LIMIT 1", phone); return r && (r.text.match(/(\d{6})/) || [])[1]; };
async function signIn(a, phone) {
  const n = '998' + phone.replace(/\D/g, '').slice(-9);
  db.run('DELETE FROM client_codes WHERE phone = ?', n);
  assert.equal((await a('POST', '/api/my/code', { phone })).status, 200);
  assert.equal((await a('POST', '/api/my/login', { phone, code: lastCode(n) })).status, 200);
}
const subOf = (id) => db.get('SELECT * FROM subs WHERE id = ?', id);
const value = (s) => s.price + s.carry;
const r1000 = (n) => Math.round(n / 1000) * 1000;

before(async () => {
  time.setTestNow('2027-02-03T05:00:00Z'); // среда, 10:00 по Ташкенту — до часа отсечки
  app.init({ dbFile: path.join(dir, 'pp.db'), log: (m) => { if (process.env.DBG) console.error('LOG', m); } });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

const owner = agent(), a1 = agent(), a2 = agent(), a3 = agent();
async function clientWithSub(name, phone, sub) {
  const id = (await owner('POST', '/api/clients', { first_name: name, phone, addr: 'ул. Навои, 1' })).body.id;
  const r = await owner('POST', '/api/subs', { client_id: id, days: 12, start: '2027-02-01', ...sub });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { cid: id, sid: r.body.id };
}

test('подготовка', async () => {
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
});

test('оплаченная подписка, рацион дороже: делим подписку, доплата курьеру; повторно — после доплаты', async () => {
  const c = dom.cfg(), P = 993200;
  const { cid, sid } = await clientWithSub('Нигора', '+998 90 555 66 77', { plan: 'bal', price: P, pay: 'now', method: 'наличные' });
  await signIn(a1, '+998 90 555 66 77');
  const before0 = dom.eatDaysOf(subOf(sid), c);
  const o = (await a1('GET', `/api/my/change?sub_id=${sid}`)).body;
  assert.equal(o.ok, true);
  assert.equal(o.pay, 'paid');
  assert.ok(o.from > time.today());
  assert.ok(!o.list.some((x) => x.k === 'bal'));
  const mx = o.list.find((x) => x.k === 'max');
  assert.ok(mx.diff > 0);
  // ожидаемые деньги: стоимость оставшихся дней × цена Max / цена Balance на тот же срок
  const oldRem = r1000(P * o.left / 12), newRem = r1000(oldRem * (cabinet.priceOf(c, 'max', 12, false) / cabinet.priceOf(c, 'bal', 12, false)));
  assert.equal(mx.diff % 1000, 0);
  assert.equal(mx.diff, newRem - oldRem);
  // без способа доплаты — нельзя
  assert.equal((await a1('POST', '/api/my/change', { sub_id: sid, plan: 'max' })).status, 400);
  const r = await a1('POST', '/api/my/change', { sub_id: sid, plan: 'max', provider: 'cash' }); // доплата курьеру — даже если в кабинете оплата курьеру выключена
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.extra, mx.diff);
  assert.equal(r.body.courier, true);
  const s1 = subOf(sid), s2 = subOf(r.body.sub_id);
  assert.equal(s1.next_id, s2.id); assert.equal(s2.prev_id, s1.id);
  assert.equal(s2.plan, 'max'); assert.equal(s2.start, o.from); assert.equal(s2.days, o.left);
  assert.equal(s1.days + s2.days, 12);
  // дни питания те же, сумки не делятся: до смены — Balance, с неё — Max
  const d1 = dom.eatDaysOf(s1, c), d2 = dom.eatDaysOf(s2, c);
  assert.deepEqual([...d1, ...d2], before0);
  assert.ok(d1.every((d) => d < o.from) && d2.every((d) => d >= o.from));
  assert.notEqual(dom.eveOfSub(s1, d1[d1.length - 1], c), dom.eveOfSub(s2, d2[0], c));
  // деньги: прежняя оплата не тронута, доплата — курьеру; стоимость обеих = прежняя + доплата
  assert.equal(s1.price, P); assert.equal(s1.paid, 1);
  assert.equal(db.all("SELECT * FROM payments WHERE ref_id = ? AND cancelled_at IS NULL", sid).length, 1);
  assert.equal(s2.price, mx.diff); assert.equal(s2.collect, mx.diff); assert.equal(s2.paid, 0);
  assert.equal(value(s1) + value(s2), P + mx.diff);
  // клиенту — новость, владельцу — заметка в карточке
  assert.ok(db.get("SELECT 1 FROM notices WHERE client_id = ? AND kind = 'change'", cid));
  assert.match(db.get('SELECT text FROM client_notes WHERE client_id = ? ORDER BY created_at DESC', cid).text, /«Ritmo Balance» → «Ritmo Max»/);
  // в кабинете — одна подписка со сменой; повторно менять, пока доплата не получена, нельзя
  const me = (await a1('GET', '/api/my')).body;
  assert.equal(me.subs.find((x) => x.id === sid).next_id, s2.id);
  assert.equal(me.subs.find((x) => x.id === s2.id).pay, 'courier');
  assert.equal((await a1('POST', '/api/my/change', { sub_id: sid, plan: 'lite' })).status, 400);
  assert.equal((await a1('GET', `/api/my/change?sub_id=${sid}`)).body.reason, 'partial');
  // доплату приняли — теперь можно; рацион дешевле — разница на баланс, меняется продолжение (ещё не началось)
  db.run('UPDATE subs SET paid = 1, collect = 0 WHERE id = ?', s2.id);
  const r2 = await a1('POST', '/api/my/change', { sub_id: sid, plan: 'lite' });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal(r2.body.sub_id, s2.id); // та же подписка, рацион поменялся в ней самой
  const s2b = subOf(s2.id);
  assert.equal(s2b.plan, 'lite');
  assert.ok(r2.body.credit > 0);
  assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', cid).credit, r2.body.credit);
  assert.equal(value(s2b), value(s2) - r2.body.credit);
});

test('рацион дешевле — разница на баланс; баланс зачитывается при покупке в кабинете', async () => {
  const P = 1395000;
  const { cid, sid } = await clientWithSub('Азиз', '+998 97 700 11 22', { plan: 'max', price: P, pay: 'now', method: 'Payme' });
  await signIn(a2, '+998 97 700 11 22');
  const r = await a2('POST', '/api/my/change', { sub_id: sid, plan: 'lite' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.credit > 0); assert.equal(r.body.extra, 0);
  const s2 = subOf(r.body.sub_id);
  assert.equal(s2.price, 0); assert.equal(s2.collect, 0);
  assert.equal(s2.carry + r.body.credit, r1000(P * s2.days / 12));
  const credit = db.get('SELECT credit FROM clients WHERE id = ?', cid).credit;
  assert.equal(credit, r.body.credit);
  // покупка в кабинете: оплата курьеру, к оплате — цена минус баланс
  const st = (await owner('GET', '/api/state')).body;
  assert.equal((await owner('PUT', '/api/settings', { ...st.cfg, cabinet: { ...st.cfg.cabinet, cash: true } })).status, 200);
  const shop = (await a2('GET', '/api/my')).body.shop;
  assert.equal(shop.credit, credit);
  const b = await a2('POST', '/api/my/buy', { plan: 'bal', days: 12, start: '2027-03-01', provider: 'cash' });
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const list = Math.round(89000 * 12 * 0.93 / 100) * 100;
  assert.equal(b.body.credit, credit); assert.equal(b.body.due, list - credit);
  const ns = subOf(b.body.sub_id);
  assert.equal(ns.price, list - credit); assert.equal(ns.collect, list - credit);
  assert.match(ns.note, /Зачтено с баланса/);
  assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', cid).credit, 0);
});

test('неоплаченная подписка: пересчёт суммы к оплате, без баланса и доплат', async () => {
  const P = 993200;
  const { sid } = await clientWithSub('Дилноза', '+998 93 123 45 67', { plan: 'bal', price: P, pay: 'courier' });
  await signIn(a3, '+998 93 123 45 67');
  assert.equal(subOf(sid).collect, P);
  const o = (await a3('GET', `/api/my/change?sub_id=${sid}`)).body;
  assert.equal(o.pay, 'courier');
  const r = await a3('POST', '/api/my/change', { sub_id: sid, plan: 'max' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.extra, 0); assert.equal(r.body.credit, 0);
  const s1 = subOf(sid), s2 = subOf(r.body.sub_id), oldRem = r1000(P * o.left / 12);
  assert.equal(s1.price, P - oldRem); assert.equal(s1.collect, P - oldRem);
  assert.equal(s2.price, o.list.find((x) => x.k === 'max').newRem); assert.equal(s2.collect, s2.price); assert.equal(s2.carry, 0);
});

test('подписка ещё не началась — рацион меняется в ней самой; поздно и пробные — нельзя', async () => {
  const c = dom.cfg(), P = 993200;
  const id = (await owner('POST', '/api/clients', { first_name: 'Камола', phone: '+998 91 222 33 44', addr: 'ул. Бабура, 5' })).body.id;
  const sid = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 12, start: '2027-02-15', price: P, pay: 'now', method: 'наличные' })).body.id;
  const s = subOf(sid);
  const q = change.quote(s, 'max', c);
  assert.equal(q.k, 0);
  const r = change.apply(s, 'max', c, { courier: true });
  const s2 = subOf(sid);
  assert.equal(r.sub_id, sid); assert.equal(s2.plan, 'max'); assert.equal(s2.days, 12);
  // оплаченная подписка + доплата курьеру: курьер видит сумму, владелец принимает — оплата добавляется, прежняя остаётся
  assert.equal(s2.paid, 1); assert.equal(s2.collect, q.diff); assert.equal(s2.price, P + q.diff);
  assert.equal(change.payOf(s2), 'partial');
  // курьер привёз и взял доплату, владелец принял в кассу: прежняя оплата осталась, доплата добавилась
  const E1 = dom.eveOfSub(s2, dom.eatDaysOf(s2, c)[0], c);
  assert.equal((await owner('POST', '/api/deliveries', { date: E1, kind: 'ev', ref_id: sid, status: 'ok', cash: q.diff })).status, 200);
  assert.equal((await owner('POST', '/api/deliveries/accept-cash', { date: E1, ref_id: sid })).status, 200);
  const pays = db.all('SELECT amount FROM payments WHERE ref_id = ? AND cancelled_at IS NULL ORDER BY amount', sid).map((x) => x.amount);
  assert.deepEqual(pays, [q.diff, P].sort((x, y) => x - y));
  assert.equal(subOf(sid).collect, 0); assert.equal(subOf(sid).paid, 1);
  db.run("DELETE FROM deliveries WHERE ref_id = ?", sid);
  // поздно: после отсечки ближайшая доставка уже готовится
  const t2 = dom.eatDaysOf(s2, c)[0], E = dom.eveOfSub(s2, t2, c);
  time.setTestNow(E + 'T12:00:00Z'); // 17:00 в вечер первой доставки
  const ch = change.changeable(subOf(sid), c);
  assert.ok(!ch || ch.D > t2);
  time.setTestNow('2027-02-03T05:00:00Z');
  // пробные дни не меняются
  const tid = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 2, trial: true, start: '2027-03-15', price: 160000, pay: 'now', method: 'наличные' })).body.id;
  assert.equal(change.changeable(subOf(tid), c), null);
});
