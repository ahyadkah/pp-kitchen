'use strict';
// Смена рациона по ходу подписки и баланс: с какого дня, деление подписки, доплата с баланса и пополнение онлайн, повторная смена,
// неоплаченная подписка, ещё не начавшаяся подписка, зачёт баланса при покупке, минус на балансе, поправка владельца.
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

test('оплаченная подписка, рацион дороже: доплата с баланса; не хватает — пополнение онлайн, после оплаты рацион меняется сам', async () => {
  const c = dom.cfg(), P = 993200;
  const { cid, sid } = await clientWithSub('Нигора', '+998 90 555 66 77', { plan: 'bal', price: P, pay: 'now', method: 'наличные' });
  await signIn(a1, '+998 90 555 66 77');
  const before0 = dom.eatDaysOf(subOf(sid), c);
  const o = (await a1('GET', `/api/my/change?sub_id=${sid}`)).body;
  assert.equal(o.ok, true);
  assert.equal(o.pay, 'paid');
  assert.equal(o.credit, 0);
  assert.ok(o.from > time.today());
  assert.ok(!o.list.some((x) => x.k === 'bal'));
  const mx = o.list.find((x) => x.k === 'max');
  assert.ok(mx.diff > 0);
  // ожидаемые деньги: стоимость оставшихся дней × цена Max / цена Balance на тот же срок
  const oldRem = r1000(P * o.left / 12), newRem = r1000(oldRem * (cabinet.priceOf(c, 'max', 12, false) / cabinet.priceOf(c, 'bal', 12, false)));
  assert.equal(mx.diff % 1000, 0);
  assert.equal(mx.diff, newRem - oldRem);
  // на балансе пусто: без способа пополнения нельзя; курьеру — нельзя, только онлайн
  assert.equal((await a1('POST', '/api/my/change', { sub_id: sid, plan: 'max' })).status, 400);
  const rc = await a1('POST', '/api/my/change', { sub_id: sid, plan: 'max', provider: 'cash' });
  assert.equal(rc.status, 400); assert.match(rc.body.error.message, /онлайн/);
  assert.equal(subOf(sid).plan, 'bal');
  // часть есть на балансе (владелец пополнил) — пополнить нужно только на нехватку
  assert.equal((await owner('POST', `/api/clients/${cid}/balance`, { amount: 50000, note: 'Предоплата' })).status, 200);
  process.env.PP_PAYME_ID = 'test-merchant'; process.env.PP_PAYME_KEY = 'test-key';
  try {
    assert.deepEqual((await a1('GET', `/api/my/change?sub_id=${sid}`)).body.providers.map((x) => x.id), ['payme']);
    const r = await a1('POST', '/api/my/change', { sub_id: sid, plan: 'max', provider: 'payme' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.url && r.body.no);
    const co = db.get('SELECT * FROM checkouts WHERE no = ?', r.body.no);
    assert.equal(co.kind, 'change'); assert.equal(co.amount, mx.diff - 50000); assert.equal(co.from_sub, sid); assert.equal(co.plan, 'max');
    assert.equal(subOf(sid).plan, 'bal'); // пока не оплачено — ничего не меняем
    // платёжная система подтвердила: деньги на баланс, с баланса — доплата, рацион сменился
    const f = cabinet.fulfill(co, 'payme');
    assert.equal(f.change, true);
    const s1 = subOf(sid), s2 = subOf(f.sub_id);
    assert.equal(s1.next_id, s2.id); assert.equal(s2.prev_id, s1.id);
    assert.equal(s2.plan, 'max'); assert.equal(s2.start, o.from); assert.equal(s2.days, o.left);
    assert.equal(s1.days + s2.days, 12);
    // дни питания те же, сумки не делятся: до смены — Balance, с неё — Max
    const d1 = dom.eatDaysOf(s1, c), d2 = dom.eatDaysOf(s2, c);
    assert.deepEqual([...d1, ...d2], before0);
    assert.ok(d1.every((d) => d < o.from) && d2.every((d) => d >= o.from));
    assert.notEqual(dom.eveOfSub(s1, d1[d1.length - 1], c), dom.eveOfSub(s2, d2[0], c));
    // деньги: прежняя оплата не тронута; новая подписка оплачена — прежней и балансом; курьеру ничего
    assert.equal(s1.price, P); assert.equal(s1.paid, 1);
    assert.equal(s2.price, 0); assert.equal(s2.collect, 0); assert.equal(s2.carry, newRem); assert.equal(s2.pay_method, 'баланс');
    assert.equal(value(s1) + value(s2), P + mx.diff);
    assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', cid).credit, 0);
    assert.equal(db.all("SELECT * FROM payments WHERE ref_id = ? AND cancelled_at IS NULL", sid).length, 1);
    assert.equal(db.get("SELECT amount FROM payments WHERE kind = 'other' AND ref_id = ?", cid).amount, mx.diff - 50000);
    assert.deepEqual(db.all('SELECT kind, amount FROM balance_ops WHERE client_id = ? ORDER BY created_at, rowid', cid).map((x) => [x.kind, x.amount]),
      [['owner', 50000], ['topup', mx.diff - 50000], ['change', -mx.diff]]);
    assert.equal(db.get('SELECT status FROM checkouts WHERE id = ?', co.id).status, 'paid');
    assert.equal(cabinet.fulfill(co, 'payme').already, true); // повторное подтверждение — без второй смены
  } finally { delete process.env.PP_PAYME_ID; delete process.env.PP_PAYME_KEY; }
  const s2 = subOf(subOf(sid).next_id);
  // клиенту — новость, владельцу — заметка в карточке
  assert.match(db.get("SELECT body FROM notices WHERE client_id = ? AND kind = 'change'", cid).body, /С баланса/);
  assert.match(db.get("SELECT text FROM client_notes WHERE client_id = ? AND text LIKE 'Смена%' ORDER BY created_at DESC", cid).text, /«Ritmo Balance» → «Ritmo Max»/);
  // в кабинете — одна подписка со сменой, продолжение оплачено; баланс и история
  const me = (await a1('GET', '/api/my')).body;
  assert.equal(me.subs.find((x) => x.id === sid).next_id, s2.id);
  assert.equal(me.subs.find((x) => x.id === s2.id).pay, 'paid');
  assert.equal(me.balance.credit, 0); assert.equal(me.balance.ops.length, 3);
  // рацион дешевле — разница на баланс, меняется продолжение (ещё не началось)
  const r2 = await a1('POST', '/api/my/change', { sub_id: sid, plan: 'lite' });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  assert.equal(r2.body.sub_id, s2.id); // та же подписка, рацион поменялся в ней самой
  const s2b = subOf(s2.id);
  assert.equal(s2b.plan, 'lite');
  assert.ok(r2.body.credit > 0);
  assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', cid).credit, r2.body.credit);
  assert.equal(value(s2b), value(s2) - r2.body.credit);
  // и обратно дороже: на балансе хватает — смена сразу, без оплаты
  const o3 = (await a1('GET', `/api/my/change?sub_id=${sid}`)).body, d3 = o3.list.find((x) => x.k === 'bal').diff;
  assert.ok(d3 > 0 && d3 <= r2.body.credit);
  const r3 = await a1('POST', '/api/my/change', { sub_id: sid, plan: 'bal' });
  assert.equal(r3.status, 200, JSON.stringify(r3.body));
  assert.equal(r3.body.done, true); assert.equal(r3.body.extra, d3);
  assert.equal(r3.body.balance, r2.body.credit - d3);
  assert.equal(value(subOf(s2.id)), value(s2b) + d3);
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
  const list = Math.round(99000 * 12 * 0.93 / 100) * 100;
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
  assert.equal(q.k, 0); assert.ok(q.diff > 0);
  // на балансе пусто — сменить нельзя (сначала пополнение)
  assert.throws(() => db.tx(() => change.apply(s, 'max', c)), (e) => e.status === 409);
  assert.equal(subOf(sid).plan, 'bal');
  db.tx(() => require('../server/balance').add(id, 1000000, 'owner', 'тест'));
  const r = db.tx(() => change.apply(s, 'max', c));
  const s2 = subOf(sid);
  assert.equal(r.sub_id, sid); assert.equal(s2.plan, 'max'); assert.equal(s2.days, 12);
  // оплата прежняя, доплата с баланса — в стоимости подписки (carry); курьеру ничего
  assert.equal(s2.paid, 1); assert.equal(s2.collect, 0); assert.equal(s2.price, P); assert.equal(s2.carry, q.diff);
  assert.equal(change.payOf(s2), 'paid');
  assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', id).credit, 1000000 - q.diff);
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

test('баланс: поправка владельца, минус — сначала пополнить, пополнение онлайн, возврат, подписка целиком с баланса', async () => {
  const a4 = agent();
  const id = (await owner('POST', '/api/clients', { first_name: 'Шахзод', phone: '+998 95 333 44 55', addr: 'ул. Ленина, 7' })).body.id;
  await signIn(a4, '+998 95 333 44 55');
  // только владелец, не ноль
  assert.equal((await owner('POST', `/api/clients/${id}/balance`, { amount: 0 })).status, 400);
  const m = await owner('POST', `/api/clients/${id}/balance`, { amount: -30000, note: 'Долг за прошлый месяц' });
  assert.equal(m.status, 200, JSON.stringify(m.body)); assert.equal(m.body.credit, -30000);
  assert.ok(db.get("SELECT 1 FROM notices WHERE client_id = ? AND kind = 'balance'", id));
  assert.match(db.get('SELECT text FROM client_notes WHERE client_id = ? ORDER BY created_at DESC', id).text, /Баланс −30 000 сум/);
  assert.equal((await owner('GET', '/api/state')).body.clients.find((x) => x.id === id).credit, -30000);
  // в минусе — купить нельзя, пока не пополнит
  const b = await a4('POST', '/api/my/buy', { plan: 'bal', days: 12, start: '2027-03-01', provider: 'payme' });
  assert.equal(b.status, 400); assert.match(b.body.error.message, /пополните баланс/);
  // пополнение: только онлайн, от 1 000 сум
  assert.equal((await a4('POST', '/api/my/balance/topup', { amount: 100000, provider: 'cash' })).status, 400);
  process.env.PP_PAYME_ID = 'test-merchant'; process.env.PP_PAYME_KEY = 'test-key';
  try {
    assert.equal((await a4('POST', '/api/my/balance/topup', { amount: 500, provider: 'payme' })).status, 400);
    const t = await a4('POST', '/api/my/balance/topup', { amount: 100000, provider: 'payme' });
    assert.equal(t.status, 200, JSON.stringify(t.body)); assert.ok(t.body.url);
    const co = db.get('SELECT * FROM checkouts WHERE no = ?', t.body.no);
    assert.equal(co.kind, 'topup'); assert.equal(co.amount, 100000);
    assert.equal(cabinet.fulfill(co, 'payme').credit, 70000);
    const p = db.get("SELECT * FROM payments WHERE kind = 'other' AND ref_id = ?", id);
    assert.equal(p.amount, 100000); assert.equal(p.method, 'Payme');
    const me = (await a4('GET', '/api/my')).body;
    assert.equal(me.balance.credit, 70000);
    assert.deepEqual(me.balance.ops.map((x) => x.kind), ['topup', 'owner']);
    assert.deepEqual(me.balance.providers.map((x) => x.id), ['payme']);
    // Payme вернул деньги — снимаем с баланса
    cabinet.refund(db.get('SELECT * FROM checkouts WHERE id = ?', co.id), 'Возврат через Payme');
    assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', id).credit, -30000);
    assert.ok(db.get('SELECT cancelled_at FROM payments WHERE id = ?', p.id).cancelled_at);
  } finally { delete process.env.PP_PAYME_ID; delete process.env.PP_PAYME_KEY; }
  // баланса хватает на всю подписку — оформляем без оплаты
  assert.equal((await owner('POST', `/api/clients/${id}/balance`, { amount: 2000000 })).status, 200);
  const list = cabinet.priceOf(dom.cfg(), 'bal', 12, false);
  const f = await a4('POST', '/api/my/buy', { plan: 'bal', days: 12, start: '2027-03-01' });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  const ns = subOf(f.body.sub_id);
  assert.equal(ns.price, 0); assert.equal(ns.carry, list); assert.equal(ns.pay_method, 'баланс'); assert.equal(ns.collect, 0);
  assert.equal(db.get('SELECT credit FROM clients WHERE id = ?', id).credit, 1970000 - list);
  assert.equal(require('../server/change').payOf(ns), 'paid');
});

test('оплата подписки с баланса: владелец (полностью и частично), при оформлении и сам клиент в кабинете', async () => {
  const a5 = agent();
  const id = (await owner('POST', '/api/clients', { first_name: 'Сардор', phone: '+998 99 444 55 66', addr: 'ул. Мустакиллик, 3' })).body.id;
  const credit = () => db.get('SELECT credit FROM clients WHERE id = ?', id).credit;
  // долг 300 000, на балансе нет денег — нельзя
  const s1 = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 3, start: '2027-02-10', price: 300000, pay: 'later' })).body.id;
  assert.equal((await owner('POST', `/api/subs/${s1}/pay-balance`)).status, 400);
  // на балансе 500 000 — оплачиваем полностью: цена → «оплачено заранее», в «Деньги» не пишется
  await owner('POST', `/api/clients/${id}/balance`, { amount: 500000, note: 'Перевод' });
  const r1 = await owner('POST', `/api/subs/${s1}/pay-balance`);
  assert.equal(r1.status, 200, JSON.stringify(r1.body)); assert.deepEqual([r1.body.take, r1.body.left, r1.body.credit], [300000, 0, 200000]);
  let s = subOf(s1);
  assert.deepEqual([s.price, s.carry, s.collect, s.pay_method], [0, 300000, 0, 'баланс']);
  assert.equal(change.payOf(s), 'paid');
  assert.equal(db.all('SELECT * FROM payments WHERE ref_id = ? AND cancelled_at IS NULL', s1).length, 0);
  assert.equal((await owner('POST', `/api/subs/${s1}/pay-balance`)).status, 400); // уже оплачена
  assert.ok(db.get("SELECT 1 FROM notices WHERE client_id = ? AND title = 'Оплачено с баланса'", id));
  // курьеру 350 000, на балансе 200 000 — частично: курьеру остаётся 150 000
  const s2 = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 4, start: '2027-02-15', price: 350000, pay: 'courier' })).body.id;
  const r2 = await owner('POST', `/api/subs/${s2}/pay-balance`);
  assert.deepEqual([r2.body.take, r2.body.left, r2.body.credit], [200000, 150000, 0]);
  s = subOf(s2);
  assert.deepEqual([s.price, s.carry, s.collect, s.paid], [150000, 200000, 150000, 0]);
  // остаток — обычной оплатой: в «Деньги» только остаток
  assert.equal((await owner('POST', `/api/subs/${s2}/pay`, { paid: true, method: 'Click' })).status, 200);
  assert.deepEqual(db.all('SELECT amount FROM payments WHERE ref_id = ? AND cancelled_at IS NULL', s2).map((x) => x.amount), [150000]);
  // при оформлении: «С баланса», не хватает — остаток в долг
  await owner('POST', `/api/clients/${id}/balance`, { amount: 100000 });
  const c3 = await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 2, start: '2027-03-01', price: 180000, pay: 'balance' });
  assert.equal(c3.status, 200, JSON.stringify(c3.body)); assert.deepEqual([c3.body.take, c3.body.left], [100000, 80000]);
  s = subOf(c3.body.id);
  assert.deepEqual([s.price, s.carry, s.paid], [80000, 100000, 0]);
  assert.equal(credit(), 0);
  // сам клиент в кабинете: деньги на балансе — оплачивает свой долг; чужую подписку — нельзя
  await owner('POST', `/api/clients/${id}/balance`, { amount: 90000 });
  await signIn(a5, '+998 99 444 55 66');
  const me = (await a5('GET', '/api/my')).body;
  assert.equal(me.subs.find((x) => x.id === c3.body.id).pay, 'debt');
  assert.equal((await a5('POST', '/api/my/sub/pay-balance', { sub_id: s1 })).status, 400); // уже оплачена
  const other = db.get('SELECT id FROM subs WHERE client_id <> ? LIMIT 1', id).id;
  assert.equal((await a5('POST', '/api/my/sub/pay-balance', { sub_id: other })).status, 404);
  const r4 = await a5('POST', '/api/my/sub/pay-balance', { sub_id: c3.body.id });
  assert.equal(r4.status, 200, JSON.stringify(r4.body)); assert.deepEqual([r4.body.take, r4.body.left, r4.body.credit], [80000, 0, 10000]);
  s = subOf(c3.body.id);
  assert.deepEqual([s.price, s.carry, s.pay_method], [0, 180000, 'баланс']);
  assert.equal((await a5('GET', '/api/my')).body.subs.find((x) => x.id === c3.body.id).pay, 'paid');
  assert.deepEqual(db.all("SELECT amount FROM balance_ops WHERE client_id = ? AND kind = 'buy' ORDER BY created_at, rowid", id).map((x) => x.amount), [-300000, -200000, -100000, -80000]);
});

test('питание и в воскресенье: дни подряд, еда на воскресенье — в субботу вечером, блюда из другой недели меню', async () => {
  const c = dom.cfg(), site = require('../server/site');
  const id = (await owner('POST', '/api/clients', { first_name: 'Мадина', phone: '+998 90 777 88 99', addr: 'ул. Гулистон, 9' })).body.id;
  // понедельник 8 февраля 2027; 12 дней: без воскресений — до субботы 20-го, с воскресеньями — до пятницы 19-го
  const a = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 12, start: '2027-02-08', price: 1000000, pay: 'later' })).body.id;
  const b = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 12, start: '2027-02-08', price: 1000000, pay: 'later', sun: true })).body.id;
  const da = dom.eatDaysOf(subOf(a), c), db2 = dom.eatDaysOf(subOf(b), c);
  assert.ok(!da.includes('2027-02-14')); assert.equal(da[11], '2027-02-20');
  assert.ok(db2.includes('2027-02-14')); assert.equal(db2[11], '2027-02-19');
  assert.equal(subOf(b).sun, 1);
  // воскресенье везём в субботу вечером вместе с понедельником
  assert.equal(dom.schedEveOf('2027-02-14', c), '2027-02-13');
  assert.equal(dom.eveOfSub(subOf(b), '2027-02-14', c), '2027-02-13');
  assert.deepEqual(dom.bagOf(subOf(b), '2027-02-13', c), { days: 2, meals: 10 });
  assert.deepEqual(dom.bagOf(subOf(a), '2027-02-13', c), { days: 1, meals: 5 });
  // блюда воскресенья — из другой недели меню: день на 7 дальше, чем у понедельника
  assert.equal(site.menuIdx('2027-02-14', c), (site.menuIdx('2027-02-15', c) + 7) % 14);
  // в программе и кухне подписка видна с воскресеньями
  assert.equal((await owner('GET', '/api/state')).body.subs.find((x) => x.id === b).sun, true);
  // у начавшейся подписки воскресенья не меняются; до начала — можно
  const pastSub = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 6, start: '2027-02-01', price: 500000, pay: 'later' })).body.id;
  const u1 = await owner('PUT', `/api/subs/${pastSub}`, { plan: 'bal', days: 6, start: '2027-02-01', price: 500000, sun: true });
  assert.equal(u1.status, 400); assert.match(u1.body.error.message, /до первого дня/);
  assert.equal((await owner('PUT', `/api/subs/${a}`, { plan: 'bal', days: 12, start: '2027-02-08', price: 1000000, sun: true })).status, 200);
  assert.equal(subOf(a).sun, 1);
  assert.equal((await owner('PUT', `/api/subs/${a}`, { plan: 'bal', days: 12, start: '2027-02-08', price: 1000000 })).status, 200); // поле не прислали — как было
  assert.equal(subOf(a).sun, 1);
  // кабинет: клиент выбирает «и в воскресенье» при покупке; смена рациона сохраняет выбор
  const a6 = agent();
  await signIn(a6, '+998 90 777 88 99');
  const shop = (await a6('GET', '/api/my')).body.shop;
  assert.equal(shop.sun, true); // продление — как в последней подписке (с воскресеньями)
  await owner('POST', `/api/clients/${id}/balance`, { amount: 5000000 });
  const r = await a6('POST', '/api/my/buy', { plan: 'max', days: 12, start: '2027-03-01', sun: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const s3 = subOf(r.body.sub_id);
  assert.equal(s3.sun, 1);
  assert.ok(dom.eatDaysOf(s3, c).includes('2027-03-07'));
  assert.equal((await a6('GET', '/api/my')).body.subs.find((x) => x.id === s3.id).sun, true);
  assert.equal((await a6('GET', '/api/my')).body.shop.sun, true); // продление — как в прошлой подписке
  const s0 = db.get('SELECT * FROM subs WHERE id = ?', b), ch = change.changeable(s0, c);
  assert.ok(ch);
  db.tx(() => change.apply(s0, 'max', c));
  const nx = subOf(subOf(b).next_id || b);
  assert.equal(nx.sun, 1);
});

test('кухня работает и в воскресенье: подписка «без воскресеньев» их пропускает, «с воскресеньями» — нет; старая форма — как кухня', async () => {
  const c0 = dom.cfg();
  const keep = (db.get("SELECT value FROM settings WHERE key = 'cfg'") || {}).value;
  const c = { ...c0, workdays: [0, 1, 2, 3, 4, 5, 6], delivery: [{ eve: 1, days: [2, 3] }, { eve: 3, days: [4, 5] }, { eve: 5, days: [6] }, { eve: 6, days: [0, 1] }] };
  db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(c), time.nowIso());
  try {
    const id = (await owner('POST', '/api/clients', { first_name: 'Зарина', phone: '+998 93 111 22 33', addr: 'ул. Навои, 2' })).body.id;
    const no = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 8, start: '2027-02-08', price: 800000, pay: 'later', sun: false })).body.id;
    const yes = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 8, start: '2027-02-08', price: 800000, pay: 'later', sun: true })).body.id;
    const old = (await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 8, start: '2027-02-08', price: 800000, pay: 'later' })).body.id;
    const cc = dom.cfg();
    assert.deepEqual(dom.eatDaysOf(subOf(no), cc).slice(-3), ['2027-02-13', '2027-02-15', '2027-02-16']);
    assert.deepEqual(dom.eatDaysOf(subOf(yes), cc).slice(-3), ['2027-02-13', '2027-02-14', '2027-02-15']);
    assert.equal(subOf(old).sun, 1); // форма без вопроса — как работает кухня
    // меню и доставка воскресенья — по графику (суббота везёт воскресенье и понедельник)
    assert.equal(dom.schedEveOf('2027-02-14', cc), '2027-02-13');
    assert.deepEqual(dom.bagOf(subOf(yes), '2027-02-13', cc), { days: 2, meals: 10 });
    assert.deepEqual(dom.bagOf(subOf(no), '2027-02-13', cc), { days: 1, meals: 5 });
    // кабинет: по умолчанию — с воскресеньями; без них воскресенье первым днём выбрать нельзя
    const a7 = agent(); await signIn(a7, '+998 93 111 22 33');
    await owner('POST', `/api/clients/${id}/balance`, { amount: 9000000 });
    const r1 = await a7('POST', '/api/my/buy', { plan: 'bal', days: 6, start: '2027-03-07', sun: false });
    assert.equal(r1.status, 400); assert.match(r1.body.error.message, /без воскресений/);
    assert.equal((await a7('POST', '/api/my/buy', { plan: 'bal', days: 6, start: '2027-03-07', sun: true })).status, 200);
  } finally { db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", keep || '{}'); }
});

test('смена графика доставки: что уже отвезли по прежнему, второй раз не везём; переход на «каждый вечер» — один раз', async () => {
  const keep = (db.get("SELECT value FROM settings WHERE key = 'cfg'") || {}).value;
  const OLD = [{ eve: 6, days: [0, 1] }, { eve: 1, days: [2, 3] }, { eve: 3, days: [4, 5] }, { eve: 5, days: [6] }];
  const put = (v) => db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(v), time.nowIso());
  put({ ...dom.cfg(), workdays: [0, 1, 2, 3, 4, 5, 6], delivery: OLD, dlvPast: [] });
  db.run("DELETE FROM settings WHERE key = 'dlv_daily'");
  try {
    const DAILY = [{ eve: 6, days: [0, 1] }, { eve: 1, days: [2] }, { eve: 2, days: [3] }, { eve: 3, days: [4] }, { eve: 4, days: [5] }, { eve: 5, days: [6] }];
    assert.deepEqual(dom.dailyRules([0, 1, 2, 3, 4, 5, 6]), DAILY);
    // вторник 2 февраля 2027: среду уже отвезли в понедельник — новый график с четверга
    assert.equal(dom.dailyOnce('2027-02-02'), '2027-02-04');
    assert.equal(dom.dailyOnce('2027-02-02'), false, 'второй раз не переводим');
    const c = dom.cfg();
    assert.deepEqual(c.delivery, DAILY);
    assert.deepEqual(c.dlvPast, [{ until: '2027-02-04', delivery: OLD }]);
    assert.equal(dom.schedEveOf('2027-02-03', c), '2027-02-01'); // среда — как и везли, в понедельник
    assert.equal(dom.schedEveOf('2027-02-04', c), '2027-02-03'); // четверг — накануне
    assert.equal(dom.schedEveOf('2027-02-05', c), '2027-02-04'); // пятница — уже не в среду, а в четверг
    assert.equal(dom.schedEveOf('2027-02-08', c), '2027-02-06'); // понедельник — в субботу: воскресным вечером не возим
    // подписка с понедельника: каждый день питания ровно в одной сумке, во вторник вечером везти нечего
    const id = (await owner('POST', '/api/clients', { first_name: 'Камола', phone: '+998 93 444 55 66', addr: 'ул. Бобур, 5' })).body.id;
    const s = subOf((await owner('POST', '/api/subs', { client_id: id, plan: 'bal', days: 6, start: '2027-02-01', price: 500000, pay: 'later' })).body.id);
    const bags = {};
    for (let E = '2027-01-29'; E <= '2027-02-07'; E = time.addDays(E, 1)) { const n = dom.bagOf(s, E, c).days; if (n) bags[E] = n; }
    assert.deepEqual(bags, { '2027-01-30': 1, '2027-02-01': 2, '2027-02-03': 1, '2027-02-04': 1, '2027-02-05': 1 });
    // снова поменяли во вторник 9-го: прежние границы сохраняются, новая — с первого ещё не отвезённого дня
    const nx = dom.dlvPastFor(c, { ...c, delivery: OLD }, '2027-02-09');
    assert.deepEqual(nx, [{ until: '2027-02-04', delivery: OLD }, { until: '2027-02-11', delivery: DAILY }]);
    const c2 = { ...c, delivery: OLD, dlvPast: nx };
    assert.deepEqual(['2027-02-03', '2027-02-10', '2027-02-11', '2027-02-12'].map((d) => dom.schedEveOf(d, c2)), ['2027-02-01', '2027-02-09', '2027-02-10', '2027-02-10']);
    assert.deepEqual(dom.dlvPastFor(c, { ...c, delivery: [...DAILY].reverse() }, '2027-02-09'), c.dlvPast, 'тот же график в другом порядке — не смена');
    // смена в «Настройках» сама ставит границу
    put({ ...dom.cfg(), delivery: OLD, dlvPast: [] });
    const st = (await owner('GET', '/api/state')).body.cfg;
    const r = await owner('PUT', '/api/settings', { ...st, delivery: DAILY });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c3 = (await owner('GET', '/api/state')).body.cfg, T = time.today();
    assert.equal(c3.dlvPast.length, 1); assert.deepEqual(c3.dlvPast[0].delivery, OLD);
    assert.ok(c3.dlvPast[0].until > T && c3.dlvPast[0].until <= time.addDays(T, 5), c3.dlvPast[0].until);
  } finally { db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", keep || '{}'); }
});
