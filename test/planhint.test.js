'use strict';
// Рацион под новый вес: похудел — рацион полегче, набрал — посытнее, «держать вес» — по тренду; запас 100 ккал,
// направление по цели, «Не сейчас», одна запись в «Новостях», push от менеджера, смена рациона убирает совет, переводы.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_PAYME_ID', 'PP_PAYME_KEY', 'PP_CLICK_SERVICE_ID', 'PP_CLICK_MERCHANT_ID', 'PP_CLICK_SECRET', 'PP_CANONICAL_HOST', 'PP_SITE_HOST']) delete process.env[k];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-hint-'));
const I = require('../public/i18n.js');
require('../public/i18n/uz.js'); require('../public/i18n/en.js');
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const dom = require('../server/domain');
const hint = require('../server/planhint');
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
const lastCode = (p) => { const r = db.get("SELECT text FROM sms_log WHERE kind = 'code' AND phone = ? ORDER BY created_at DESC LIMIT 1", p); return r && (r.text.match(/(\d{6})/) || [])[1]; };
async function signIn(a, phone) {
  const n = '998' + phone.replace(/\D/g, '').slice(-9);
  db.run('DELETE FROM client_codes WHERE phone = ?', n);
  assert.equal((await a('POST', '/api/my/code', { phone })).status, 200);
  assert.equal((await a('POST', '/api/my/login', { phone, code: lastCode(n) })).status, 200);
}

before(async () => {
  time.setTestNow('2027-02-03T05:00:00Z'); // среда, 10:00 по Ташкенту
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

const owner = agent();
/** Клиент с данными для расчёта, вес при покупке (запись задним числом) и подписка, которая начнётся через неделю. */
async function client(name, phone, body, plan, kg0) {
  const id = (await owner('POST', '/api/clients', { first_name: name, phone, addr: 'ул. Навои, 1' })).body.id;
  assert.equal((await owner('PUT', `/api/clients/${id}/body`, { ...body, weight_kg: String(kg0) })).status, 200);
  db.run("UPDATE weights SET date = '2027-01-25' WHERE client_id = ?", id); // взвешивание до покупки
  const s = await owner('POST', '/api/subs', { client_id: id, plan, days: 12, start: '2027-02-10', price: 1000000, pay: 'courier' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  db.run("UPDATE subs SET created_at = '2027-01-26T07:00:00.000Z' WHERE id = ?", s.body.id); // купили неделю назад
  return { id, sid: s.body.id };
}
const notes = (id) => db.all("SELECT * FROM notices WHERE client_id = ? AND kind = 'planhint'", id);
const MAN = { sex: 'm', age: 30, height_cm: 180, activity: 'mid', goal: 'lose' };

test('похудел: рацион перестал подходить только с запасом 100 ккал — тогда совет, одна запись в «Новостях», без push', async () => {
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  const { id, sid } = await client('Бахтиёр', '+998 90 700 00 01', MAN, 'mass', 100); // норма 2 460 — «Ultra» (2 500)
  assert.equal(dom.kcalNorm(db.get('SELECT * FROM clients WHERE id = ?', id)).best.k, 'mass');
  const a = agent(); await signIn(a, '+998 90 700 00 01');
  let r = await a('POST', '/api/my/weight', { kg: '95', date: '2027-02-01' }); // норма 2 390: «Ultra» на 110 выше — ещё в запасе
  assert.equal(r.status, 200); assert.equal(r.body.hint, null);
  r = await a('POST', '/api/my/weight', { kg: '91', date: '2027-02-03' }); // 2 340 — ушла на 110 ккал за границу
  const h = r.body.hint;
  assert.ok(h, 'совет есть');
  assert.equal(h.plan, 'mass'); assert.equal(h.rec, 'max'); assert.equal(h.sub_id, sid); assert.equal(h.target, 2340);
  assert.deepEqual(h.lines, ['Вы похудели на 9 кг — норма теперь около 2 340 ккал.', 'Вместо «Ritmo Ultra» подойдёт «Ritmo Max» (~2 250 ккал).']);
  const me = (await a('GET', '/api/my')).body;
  assert.equal(me.planHint.rec, 'max', 'в кабинете');
  assert.equal((await a('GET', '/api/my/fit')).body.planHint.rec, 'max', 'и в трекере');
  assert.equal(notes(id).length, 1);
  assert.match(notes(id)[0].body, /Сменить можно в кабинете: «Подписка» → «Сменить рацион»\.$/);
  assert.ok(!notes(id)[0].push, 'клиент записал вес сам — push не шлём');
  await a('POST', '/api/my/fit/body', { date: '2027-02-03', kg: '90,6' });
  assert.equal(notes(id).length, 1, 'тот же совет — второй записи нет');
  // «Не сейчас»: в кабинете пропадает, у сотрудников остаётся с пометкой
  assert.equal((await a('POST', '/api/my/plan-hint/skip', { sub_id: sid, k: 'max' })).status, 200);
  assert.equal((await a('GET', '/api/my')).body.planHint, null);
  assert.equal((await a('GET', '/api/my/fit')).body.planHint, null);
  const st = (await owner('GET', '/api/state')).body.planHints.find((x) => x.client_id === id);
  assert.ok(st && st.skipped, 'владелец видит, что клиент отложил');
  assert.equal((await a('POST', '/api/my/plan-hint/skip', { sub_id: '00000000-0000-0000-0000-000000000000', k: 'max' })).status, 404);
  // сменил рацион — совет исчезает и у сотрудников
  db.run('UPDATE clients SET plan_hint_skip = NULL WHERE id = ?', id);
  r = await a('POST', '/api/my/change', { sub_id: sid, plan: 'max' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await a('GET', '/api/my')).body.planHint, null);
  assert.ok(!(await owner('GET', '/api/state')).body.planHints.some((x) => x.client_id === id));
});

test('направление по цели: худеющему, который набрал, посытнее не советуем; набор массы — посытнее; рацион, взятый сознательно, не трогаем', async () => {
  const b = await client('Шерзод', '+998 90 700 00 02', MAN, 'max', 91); // норма 2 340 — «Max»
  db.run("INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES ('w-b1', ?, '2027-02-02', 104, 1, ?)", b.id, time.nowIso()); dom.syncWeight(b.id);
  assert.equal(dom.kcalNorm(db.get('SELECT * FROM clients WHERE id = ?', b.id)).best.k, 'mass', 'по формуле — посытнее');
  assert.equal(hint.check(b.id), null, 'но цель «похудеть» — не советуем');
  // набор массы: худой парень набрал 8 кг — норма выросла, нужен рацион посытнее
  const g = await client('Азиз', '+998 90 700 00 03', { sex: 'm', age: 25, height_cm: 170, activity: 'low', goal: 'gain' }, 'max', 54.4); // норма 2 290
  assert.equal(dom.kcalNorm(db.get('SELECT * FROM clients WHERE id = ?', g.id)).best.k, 'max');
  const og = agent(); await signIn(og, '+998 90 700 00 03');
  const r = await og('POST', '/api/my/weight', { kg: '62', date: '2027-02-02' }); // 2 410 — «Max» на 160 ниже нормы
  assert.equal(r.body.hint && r.body.hint.rec, 'mass');
  assert.equal(r.body.hint.lines[0], 'Вы набрали 7,6 кг — норма теперь около 2 410 ккал.');
  // при 91 кг взял «Ultra», хотя по норме «Max», похудел на 2 кг — не надоедаем: рацион не подходил и при выборе
  const d = await client('Улугбек', '+998 90 700 00 04', MAN, 'mass', 91);
  db.run("INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES ('w-d1', ?, '2027-02-02', 89, 1, ?)", d.id, time.nowIso()); dom.syncWeight(d.id);
  assert.ok(hint.gap(dom.kcalNorm(db.get('SELECT * FROM clients WHERE id = ?', d.id)).plans, 2320, 'lose', 2500) >= 100, 'хотя «Ultra» далеко от нормы');
  assert.equal(hint.check(d.id), null);
});

test('«держать вес»: по двум взвешиваниям +2 кг — полегче; вес записал менеджер — push и запись в «Новостях»', async () => {
  const k = await client('Мадина', '+998 90 700 00 05', { sex: 'f', age: 30, height_cm: 165, activity: 'low', goal: 'keep' }, 'bal2', 60); // норма 1 820 — «Standard»
  assert.equal(dom.kcalNorm(db.get('SELECT * FROM clients WHERE id = ?', k.id)).best.k, 'bal2');
  db.run("INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES ('w-k1', ?, '2027-02-01', 62.5, 1, ?)", k.id, time.nowIso()); dom.syncWeight(k.id);
  assert.equal(hint.check(k.id), null, 'одно взвешивание — может быть скачок');
  const r = await owner('POST', `/api/clients/${k.id}/checkin`, { weight_kg: '62,3', text: '' });
  assert.equal(r.status, 200);
  assert.equal(r.body.hint && r.body.hint.rec, 'bal', 'полегче: «Balance»');
  assert.equal(r.body.hint.lines[0], 'Вес вырос на 2,3 кг — для цели «Держать вес» рацион великоват.');
  await new Promise((res) => setTimeout(res, 50));
  const n = notes(k.id);
  assert.equal(n.length, 1); assert.equal(n[0].push, 'none', 'push пробовали отправить (телефонов с push нет)');
  // похудела на 2 кг — посытнее
  const k2 = await client('Дилноза', '+998 90 700 00 06', { sex: 'f', age: 30, height_cm: 165, activity: 'low', goal: 'keep' }, 'bal2', 60);
  for (const [i, kg] of [['1', 57.8], ['2', 57.9]]) db.run(`INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES ('w-m${i}', ?, '2027-02-0${i}', ?, 1, ?)`, k2.id, kg, time.nowIso());
  dom.syncWeight(k2.id);
  const h2 = hint.check(k2.id);
  assert.equal(h2 && h2.rec, 'sport');
  assert.equal(h2.lines[0], 'Вес снизился на 2,1 кг — для цели «Держать вес» рациона не хватает.');
});

test('пробные дни и Duo не трогаем; тексты совета переведены на узбекский и английский', async () => {
  const t = (await owner('POST', '/api/clients', { first_name: 'Тест', phone: '+998 90 700 00 07', addr: 'x' })).body.id;
  await owner('PUT', `/api/clients/${t}/body`, { ...MAN, weight_kg: '100' });
  db.run("UPDATE weights SET date = '2027-01-25' WHERE client_id = ?", t);
  await owner('POST', '/api/subs', { client_id: t, plan: 'mass', days: 2, start: '2027-02-10', price: 100000, trial: true });
  db.run("INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES ('w-t1', ?, '2027-02-02', 85, 1, ?)", t, time.nowIso()); dom.syncWeight(t);
  assert.equal(hint.check(t), null, 'пробные дни');
  await owner('POST', '/api/subs', { client_id: t, plan: 'ou', days: 12, start: '2027-02-15', price: 500000, pay: 'courier' });
  assert.equal(hint.check(t), null, 'Duo — не на весь день');
  const texts = [
    'Вы похудели на 9 кг — норма теперь около 2 340 ккал.', 'Вы набрали 8,5 кг — норма теперь около 2 520 ккал.',
    'Вес вырос на 2,3 кг — для цели «Держать вес» рацион великоват.', 'Вес снизился на 2,1 кг — для цели «Держать вес» рациона не хватает.',
    'Вес снизился на 2,4 кг, ИМТ ниже 18,5 — худеть дальше не советуем.', 'Вместо «Ritmo Ultra» подойдёт «Ritmo Max» (~2 250 ккал).',
    'Сменить можно в кабинете: «Подписка» → «Сменить рацион».', 'Рацион под новый вес', 'Не сейчас', 'Сменить на «Ritmo Max»',
    'Клиенту предложили «Ritmo Max» — по новому весу', 'Клиент ответил «Не сейчас»', 'Совет клиенту в кабинете',
  ];
  for (const s of texts) for (const l of ['uz', 'en']) {
    const out = I.tr(s, l);
    assert.ok(!/[а-яё]/i.test(out), `${l}: «${s}» → «${out}»`);
  }
  assert.equal(I.tr('Вы похудели на 9 кг — норма теперь около 2 340 ккал.', 'en'), 'You’ve lost 9 kg — your norm is now about 2,340 kcal.');
  // узбекская кириллица: переведённые слова в кавычках — кириллицей, названия рационов — как есть
  assert.equal(I.tr('Сменить можно в кабинете: «Подписка» → «Сменить рацион».', 'uzc'), 'Кабинетда алмаштириш мумкин: «Обуна» → «Ратсионни алмаштириш».');
  assert.equal(I.tr('Вместо «Ritmo Ultra» подойдёт «Ritmo Max» (~2 250 ккал).', 'uzc'), '«Ritmo Ultra» ўрнига «Ritmo Max» мос келади (~2 250 ккал).');
});
