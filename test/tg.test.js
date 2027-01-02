'use strict';
// 2.7.0: итоги дня в Telegram — расчёт сводки, подключение чата ссылкой, /today и /stop, отправка вечером по расписанию.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_CANONICAL_HOST', 'PP_TG_TOKEN', 'PP_TG_URL']) delete process.env[k];
const TOKEN = '123456:TEST_token_abcdefghijklmnop';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-tg-'));
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const digest = require('../server/digest');
const tg = require('../server/tg');
let server; let base; let fake;

// поддельный Telegram Bot API: getMe, getUpdates из очереди, sendMessage — в журнал
const updates = [], sent = [];
let nextId = 100;
const push = (chat, text, extra = {}) => updates.push({ update_id: nextId++, message: { chat: { id: chat, type: 'private', first_name: 'Ахяд', ...extra.chat }, from: { language_code: extra.lc || 'ru' }, text } });
const to = (chat) => sent.filter((m) => String(m.chat_id) === String(chat));

function agent() {
  const jar = {};
  return async (method, url, body) => {
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-PP-CSRF': '1', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const m = c.match(/^(pp_sid|rt_my)=([^;]*)/); if (m) jar[m[1]] = m[2]; }
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { j = t; }
    return { status: r.status, body: j };
  };
}

before(async () => {
  fake = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const m = req.url.match(/^\/bot([^/]+)\/(\w+)$/), p = b ? JSON.parse(b) : {};
      const out = (x) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
      if (!m || m[1] !== TOKEN) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' })); return; }
      if (m[2] === 'getMe') return out({ ok: true, result: { id: 1, is_bot: true, username: 'ritmo_test_bot' } });
      if (m[2] === 'getUpdates') return out({ ok: true, result: updates.filter((u) => u.update_id >= (p.offset || 0)) });
      if (m[2] === 'sendMessage') { sent.push(p); return out({ ok: true, result: { message_id: sent.length } }); }
      out({ ok: false, error_code: 404, description: 'Not Found' });
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.PP_TG_URL = `http://127.0.0.1:${fake.address().port}`;
  time.setTestNow('2027-02-01T05:00:00Z'); // понедельник, 10:00 по Ташкенту
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fake.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); delete process.env.PP_TG_TOKEN; delete process.env.PP_TG_URL; });

const owner = agent();
let s1, s2;

test('сводка дня: деньги, доставка, клиенты и завтра — цифры, без имён клиентов', async () => {
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  const c1 = (await owner('POST', '/api/clients', { first_name: 'Нигора', last_name: 'Каримова', phone: '+998 90 555 66 77', addr: 'ул. Навои, 1', excl: 'без лука' })).body.id;
  const c2 = (await owner('POST', '/api/clients', { first_name: 'Дильноза', last_name: 'Юсупова', phone: '+998 90 555 66 78', addr: 'ул. Бабура, 2' })).body.id;
  s1 = (await owner('POST', '/api/subs', { client_id: c1, plan: 'bal', days: 12, start: '2027-02-02', price: 990000, pay: 'now', method: 'наличные' })).body.id;
  s2 = (await owner('POST', '/api/subs', { client_id: c2, plan: 'mini', days: 2, start: '2027-02-02', trial: true, price: 150000 })).body.id;
  assert.ok(s1 && s2);
  assert.equal((await owner('POST', '/api/expenses', { request_id: '7a1d7a3e-2222-4c2b-9a77-1234567890ab', date: '2027-02-01', cat: 'Продукты', amount: 300000, note: '' })).status, 200);
  // курьер вечером отвёз первую подписку, вторую ещё не отметил
  db.run("INSERT INTO deliveries(date, kind, ref_id, status, note, cash, cash_accepted, updated_at) VALUES ('2027-02-01', 'ev', ?, 'ok', '', 0, 0, ?)", s1, time.nowIso());

  const x = digest.build('2027-02-01');
  assert.equal(x.money.pay, 990000);
  assert.deepEqual(x.money.byMethod, [['наличные', 990000]]);
  assert.equal(x.money.exp, 300000);
  assert.ok(x.money.plan > 0, 'план на февраль 2027 есть');
  assert.deepEqual(x.dlv, { n: 2, ok: 1, fail: 0, none: 1 });
  assert.equal(x.cl.fresh, 2);
  assert.deepEqual(x.cl.made, { new: 1, afterTrial: 0, renew: 0, trial: 1, change: 0 });
  assert.equal(x.cl.debtN, 1); assert.equal(x.cl.debt, 150000);
  assert.equal(x.tmr.D, '2027-02-02'); assert.equal(x.tmr.eat, 2);
  assert.equal(x.tmr.addr, 2, 'завтра вечером везём обоим');
  assert.equal(x.tmr.excl, 1, 'у Нигоры исключение «без лука»');

  const ru = digest.text(x, 'ru');
  for (const s of ['Ritmo · итоги дня', 'пн, 1 февраля', 'Оплаты за день: 990 000 сум', 'Наличные 990 000', 'Расходы за день: 300 000 сум', 'Продукты 300 000',
    'Доставлено: 1 из 2', 'Не отмечено: 1', 'Новые клиенты: 2', 'Оформлено подписок: 2', 'Новые: 1 · пробные: 1', 'Ждут оплату: 1 на 150 000 сум',
    'Рационы на 2 февраля: 2', 'Ritmo Start 1 · Ritmo Balance 1', 'Исключения и замены: 1', 'https://ritmo-app.uz/staff']) assert.ok(ru.includes(s), `нет «${s}» в\n${ru}`);
  for (const n of ['Нигора', 'Дильноза', 'Каримова']) assert.ok(!ru.includes(n), 'имён клиентов в сводке нет');
  const uz = digest.text(x, 'uz'), en = digest.text(x, 'en');
  assert.ok(!/[А-Яа-яЁё]/.test(uz), 'по-узбекски без кириллицы:\n' + uz);
  assert.ok(!/[А-Яа-яЁё]/.test(en), 'по-английски без кириллицы:\n' + en);
  assert.ok(en.includes('Payments today: 990,000 UZS') && en.includes('Cash 990,000'), en);
  assert.ok(uz.includes('Kunlik to‘lovlar: 990 000 so‘m') && uz.includes('1-fevral'), uz);
  assert.ok(/[а-яё]/i.test(digest.text(x, 'uzc')), 'узбекская кириллица');
});

test('без ключа бота — блок в настройках подсказывает, как подключить', async () => {
  const r = await owner('GET', '/api/tg');
  assert.equal(r.status, 200);
  assert.equal(r.body.on, false);
  assert.equal((await owner('POST', '/api/tg/link', { lang: 'ru' })).status, 409);
  assert.equal(await tg.tick(), 0);
  assert.equal((await agent()('GET', '/api/tg')).status, 401, 'без входа — нельзя');
});

let code;
test('подключение: ссылка из настроек → «Старт» в Telegram → чат в списке; чужой код не подходит', async () => {
  process.env.PP_TG_TOKEN = TOKEN;
  let r = await owner('GET', '/api/tg');
  assert.equal(r.body.on, true); assert.equal(r.body.bot, 'ritmo_test_bot'); assert.equal(r.body.at, '22:30');
  assert.ok(!JSON.stringify(r.body).includes(TOKEN), 'ключ бота не уходит в браузер');
  r = await owner('POST', '/api/tg/link', { lang: 'ru' });
  assert.equal(r.status, 200);
  code = new URL(r.body.url).searchParams.get('start');
  assert.match(r.body.url, /^https:\/\/t\.me\/ritmo_test_bot\?start=[\w-]{16}$/);
  assert.match(r.body.group, /startgroup=/);
  push(777, '/start WRONGCODE1234567');
  push(555, '/start ' + code);
  r = await owner('POST', '/api/tg/check');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.chats.map((c) => [c.id, c.title, c.lang]), [['555', 'Ахяд', 'ru']]);
  assert.equal(r.body.pending, false);
  assert.match(to(555)[0].text, /^Готово! Каждый вечер в 22:30 сюда будут приходить итоги дня Ritmo\.$/);
  assert.match(to(777)[0].text, /Ссылка устарела/);
  // тот же код второй раз не подключает
  push(888, '/start ' + code);
  r = await owner('POST', '/api/tg/check');
  assert.equal(r.body.chats.length, 1);
});

test('/today присылает итоги сейчас; в 22:30 — вечерняя сводка один раз в день', async () => {
  push(555, '/today');
  await owner('POST', '/api/tg/check');
  const m = to(555).pop();
  assert.equal(m.parse_mode, 'HTML');
  assert.match(m.text, /<b>Ritmo · итоги дня<\/b>/);
  time.setTestNow('2027-02-01T17:29:00Z'); // 22:29
  const n0 = to(555).length;
  assert.equal(await tg.tick(), 0);
  time.setTestNow('2027-02-01T17:31:00Z'); // 22:31
  assert.equal(await tg.tick(), 1);
  assert.equal(await tg.tick(), 0, 'второй раз за день не шлём');
  assert.equal(to(555).length, n0 + 1);
  assert.equal(db.getMeta('tg_last'), '2027-02-01');
});

test('время сводки, «Прислать сейчас» и отключение', async () => {
  await owner('POST', '/api/auth/login', { phone: '+998 90 111 22 33', password: 'password1' });
  assert.equal((await owner('POST', '/api/tg/at', { at: '21:15' })).status, 400);
  assert.equal((await owner('POST', '/api/tg/at', { at: '21:00' })).status, 200);
  assert.equal((await owner('GET', '/api/tg')).body.at, '21:00');
  let r = await owner('POST', '/api/tg/send');
  assert.equal(r.status, 200); assert.deepEqual(r.body, { sent: 1, failed: [] });
  // узбекский чат: сводка по-узбекски
  r = await owner('POST', '/api/tg/link', { lang: 'uz' });
  push(-100123, '/start@ritmo_test_bot ' + new URL(r.body.url).searchParams.get('start'), { chat: { type: 'group', title: 'Ritmo команда' } });
  r = await owner('POST', '/api/tg/check');
  assert.deepEqual(r.body.chats.map((c) => [c.title, c.kind, c.lang]), [['Ахяд', 'private', 'ru'], ['Ritmo команда', 'group', 'uz']]);
  assert.match(to(-100123)[0].text, /^Tayyor! Har kuni kechqurun soat 21:00 da/);
  await owner('POST', '/api/tg/send');
  assert.ok(!/[А-Яа-яЁё]/.test(to(-100123).pop().text));
  // /stop в чате и «Отключить» в настройках
  push(555, '/stop');
  r = await owner('POST', '/api/tg/check');
  assert.equal(r.body.chats.length, 1);
  assert.match(to(555).pop().text, /Сводка отключена/);
  assert.equal((await owner('POST', '/api/tg/remove', { id: '-100123' })).status, 200);
  assert.equal((await owner('GET', '/api/tg')).body.chats.length, 0);
  assert.equal((await owner('POST', '/api/tg/send')).status, 409);
});
