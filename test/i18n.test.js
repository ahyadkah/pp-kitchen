'use strict';
// Переводы: словари, перевод фраз с числами и датами, узбекская кириллица, SMS, push и код входа на языке клиента.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_CANONICAL_HOST']) delete process.env[k];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-i18n-'));
const I = require('../public/i18n.js');
require('../public/i18n/uz.js'); require('../public/i18n/en.js');
const i18n = require('../server/i18n');
const build = require('../tools/i18n-build');
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const dom = require('../server/domain');
let server; let base;

before(async () => {
  time.setTestNow('2027-02-01T05:00:00Z');
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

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

test('словари собраны из i18n/*.txt без ошибок и совпадают с файлами в public/i18n', () => {
  const { out, problems } = build.read();
  assert.deepEqual(problems, []);
  for (const l of ['uz', 'en']) assert.equal(fs.readFileSync(build.FILE(l), 'utf8'), build.render(out, l), `public/i18n/${l}.js устарел — запустите node tools/i18n-build.js`);
  // ключ — уже в «нормальном» виде: числа, даты, дни недели и «названия» заменены на {1}, {2}…
  const bad = Object.keys(out.uz).filter((k) => I.normalize(k.replace(/\{\d+\}/g, '')).vals.length);
  assert.deepEqual(bad, []);
});

test('перевод фраз с числами, датами и днями недели', () => {
  assert.equal(I.tr('Доставлено 5 из 12 дней', 'uz'), '12 kundan 5 kuni yetkazildi');
  assert.equal(I.tr('Доставлено 5 из 12 дней', 'en'), 'Delivered 5 of 12 days');
  assert.equal(I.tr('Доставлено 5 из 12 дней', 'uzc'), '12 кундан 5 куни етказилди');
  assert.equal(I.tr('вт, 15 декабря', 'en'), 'Tue, 15 December');
  assert.equal(I.tr('вт, 15 декабря', 'uz'), 'Se, 15-dekabr');
  assert.equal(I.tr('вт, 15 декабря', 'uzc'), 'Се, 15-декабр');
  assert.equal(I.tr('1 640 сум', 'en'), '1,640 UZS');
  // английское число: «a|b»
  assert.equal(I.tr('Осталось доставить 1 день', 'en'), '1 day left to deliver');
  assert.equal(I.tr('Осталось доставить 3 дня', 'en'), '3 days left to deliver');
  // фраза из частей: каждая часть переводится отдельно
  assert.equal(I.tr('Ritmda Lite · Оплачено', 'en'), 'Ritmda Lite · Paid');
  // «название» в кавычках переводится внутри
  assert.equal(I.tr('Выбрать «Ritmda Lite»', 'en'), 'Choose “Ritmda Lite”');
  // русский и фразы без перевода не меняются
  assert.equal(I.tr('Доставлено 5 из 12 дней', 'ru'), 'Доставлено 5 из 12 дней');
  assert.equal(I.tr('Совсем новая фраза', 'uz'), 'Совсем новая фраза');
  assert.equal(I.tr('NBSP не мешает', 'en'), 'NBSP не мешает');
});

test('телефоны, названия рационов, списки продуктов и знаки по краям', () => {
  // телефон не превращается в число «90,111»
  assert.equal(I.tr('Телефон: +998 90 111 22 33', 'en'), 'Phone: +998 90 111 22 33');
  // название рациона — как есть, остальное переводится
  assert.equal(I.tr('Поддержание · Ritmda Balance, 24 дней', 'en'), 'Maintenance · Ritmda Balance, 24 days');
  assert.equal(I.tr('Ritmda Start, день', 'uz'), 'Ritmda Start, kuniga');
  // список продуктов с граммами переводится, а название блюда через запятую — нет (не смешиваем языки)
  assert.equal(I.tr('гречка 60, куриное филе 120', 'uz'), 'grechka 60, tovuq filesi 120');
  assert.equal(I.tr('Яблоко, тыквенные семечки', 'uz'), 'Яблоко, тыквенные семечки');
  // названия блюд из меню — в словаре целиком (i18n/dishes.txt)
  assert.equal(I.tr('Яблоко, грецкий орех', 'uz'), 'Olma, yong‘oq');
  assert.equal(I.tr('ПП-плов с курицей и нутом, ачичук', 'en'), 'Light plov with chicken and chickpeas, achichuk salad');
  // «· Похудение», «Обед:», «(без)» — знаки по краям не мешают
  assert.equal(I.tr('· Похудение', 'en'), '· Weight loss');
  assert.equal(I.tr('Обед:', 'uz'), 'Tushlik:');
  // длинный текст переводится по предложениям, если целиком его нет в словаре
  assert.equal(I.tr('Сохранить настройки. Фасуйте по весу из техкарт.', 'en'), 'Save settings. Pack by the weights in the recipe cards.');
  // узбекская кириллица: дни недели тоже кириллицей
  assert.equal(I.tr('вт, 15 декабря', 'uzc'), 'Се, 15-декабр');
});

test('узбекская кириллица из латиницы', () => {
  assert.equal(I.toCyr('O‘zbekcha'), 'Ўзбекча');
  assert.equal(I.toCyr('yetkazildi'), 'етказилди');
  assert.equal(I.toCyr('choy'), 'чой');
  assert.equal(I.toCyr('Ritmda Balance · 6 kun'), 'Ritmda Balance · 6 кун');
  assert.equal(I.toCyr('G‘alaba, shanba'), 'Ғалаба, шанба');
});

test('SMS по умолчанию на каждом языке укладываются в 2 SMS с самыми длинными подстановками', () => {
  for (const k of ['delivery', 'renew', 'welcome']) {
    for (const l of ['uz', 'uzc', 'en']) {
      const r = dom.smsCheckLang(dom.SMS_TX[k][l === 'uzc' ? 'uz' : l], '+998 90 123 45 67', l);
      assert.ok(r.len <= r.max, `${k} ${l}: ${r.len} > ${r.max}`);
    }
  }
});

test('SMS клиенту на его языке: имя латиницей, даты переведены, апострофы — простые', () => {
  const S = dom.smsCfg ? dom.smsCfg({}) : null;
  const sms = S || { delivery: { text: 'Здравствуйте, {имя}!', tx: { uz: '', en: '' } } };
  const v = { имя: 'Нигора', дни: '1 и 2 дек', телефон: '90 111 22 33' };
  const uz = dom.smsText(sms, 'delivery', 'uz', v), uzc = dom.smsText(sms, 'delivery', 'uzc', v), en = dom.smsText(sms, 'delivery', 'en', v);
  assert.match(uz, /^Assalomu alaykum, Nigora! .*1 va 2-dek/);
  assert.doesNotMatch(uz, /[^\x00-\x7F]/, 'латиница без особых знаков — до 306 знаков в 2 SMS');
  assert.match(uzc, /^Ассалому алайкум, Нигора! .*1 ва 2-дек/);
  assert.match(en, /^Hello, Nigora! .*1 and 2 Dec/);
  assert.equal(dom.smsText(sms, 'delivery', 'ru', v), dom.smsText(sms, 'delivery', '', v));
  assert.equal(dom.toLat('Ёқубжон Шерзодов'), 'Yoqubjon Sherzodov');
});

test('код входа приходит на выбранном языке, язык сохраняется у клиента и влияет на push', async () => {
  const owner = agent(), a = agent();
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  const c = await owner('POST', '/api/clients', { first_name: 'Нигора', phone: '+998 90 555 66 77', addr: 'ул. Навои, 12' });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal((await a('POST', '/api/my/code', { phone: '90 555 66 77', lang: 'en' })).status, 200);
  const log = db.get("SELECT text FROM sms_log WHERE kind = 'code' ORDER BY created_at DESC LIMIT 1").text;
  assert.match(log, /^Ritmda: your sign-in code is \d{6}\. Do not share it with anyone\.$/);
  const code = log.match(/(\d{6})/)[1];
  assert.equal((await a('POST', '/api/my/login', { phone: '90 555 66 77', code, lang: 'uz' })).status, 200);
  const id = c.body.id || (c.body.client && c.body.client.id);
  assert.equal(db.get('SELECT lang FROM clients WHERE id = ?', id).lang, 'uz');
  assert.equal((await a('POST', '/api/my/lang', { lang: 'uzc' })).status, 200);
  assert.equal(db.get('SELECT lang FROM clients WHERE id = ?', id).lang, 'uzc');
  assert.equal((await a('POST', '/api/my/lang', { lang: 'xx' })).status, 400);
  // владелец видит язык и может сменить его в карточке; без поля lang язык не сбрасывается
  const cl = (await owner('GET', '/api/state')).body.clients.find((x) => x.id === id);
  assert.equal(cl.lang, 'uzc');
  assert.equal((await owner('PUT', `/api/clients/${id}`, { first_name: 'Нигора', phone: '+998 90 555 66 77', addr: 'ул. Навои, 12' })).status, 200);
  assert.equal(db.get('SELECT lang FROM clients WHERE id = ?', id).lang, 'uzc');
  assert.equal((await owner('PUT', `/api/clients/${id}`, { first_name: 'Нигора', phone: '+998 90 555 66 77', addr: 'ул. Навои, 12', lang: 'ru' })).status, 200);
  assert.equal(db.get('SELECT lang FROM clients WHERE id = ?', id).lang, '');
  // заголовки уведомлений переводятся тем же словарём
  assert.equal(i18n.tr('Питание доставлено', 'en'), 'Meals delivered');
  assert.equal(i18n.tr('Привезли «Ritmda Lite» на 2 фев', 'uz'), '2-fev uchun «Ritmda Lite» olib kelindi');
});

test('язык программы сотрудника сохраняется и приходит в /api/me', async () => {
  const owner = agent();
  assert.equal((await owner('POST', '/api/auth/login', { phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  assert.equal((await owner('GET', '/api/me')).body.staff.lang, '');
  assert.equal((await owner('PUT', '/api/me/lang', { lang: 'uzc' })).status, 200);
  assert.equal((await owner('GET', '/api/me')).body.staff.lang, 'uzc');
  assert.equal((await owner('PUT', '/api/me/lang', { lang: 'de' })).status, 400);
  assert.equal((await owner('PUT', '/api/me/lang', { lang: 'ru' })).status, 200);
  assert.equal((await owner('GET', '/api/me')).body.staff.lang, '');
  assert.equal((await agent()('PUT', '/api/me/lang', { lang: 'en' })).status, 401);
});

test('тексты SMS на узбекском и английском сохраняются в настройках и проверяются по длине', async () => {
  const owner = agent();
  assert.equal((await owner('POST', '/api/auth/login', { phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  const st = (await owner('GET', '/api/state')).body;
  const sms = JSON.parse(JSON.stringify(st.cfg.sms));
  sms.delivery.tx = { uz: 'Salom, {имя}! Bugun ovqat keladi. Ritmda', en: '' };
  let r = await owner('PUT', '/api/settings', { ...st.cfg, sms });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const S = dom.cfg().sms;
  assert.equal(S.delivery.tx.uz, 'Salom, {имя}! Bugun ovqat keladi. Ritmda');
  assert.equal(dom.smsText(S, 'delivery', 'uz', { имя: 'Азиз' }), 'Salom, Aziz! Bugun ovqat keladi. Ritmda');
  assert.match(dom.smsText(S, 'delivery', 'en', { имя: 'Азиз', дни: '2 фев', телефон: '1' }), /^Hello, Aziz!/);
  // длинный узбекский текст: латиницей помещается, а кириллицей — нет
  sms.delivery.tx = { uz: 'Assalomu alaykum, {имя}! ' + 'Bugun kechqurun ovqatingizni olib kelamiz. '.repeat(3), en: '' };
  r = await owner('PUT', '/api/settings', { ...st.cfg, sms });
  assert.equal(r.status, 400);
  assert.match(r.body.error.message || JSON.stringify(r.body), /кириллица/);
  // QR на наклейках: по умолчанию включён, выключается галочкой и не сбрасывается, если поле не прислали
  assert.equal(dom.cfg().label.qr, true);
  const st2 = (await owner('GET', '/api/state')).body;
  assert.equal((await owner('PUT', '/api/settings', { ...st2.cfg, label: { ...st2.cfg.label, qr: false } })).status, 200);
  assert.equal(dom.cfg().label.qr, false);
  const { qr: _q, ...noQr } = st2.cfg.label;
  assert.equal((await owner('PUT', '/api/settings', { ...st2.cfg, label: noQr })).status, 200);
  assert.equal(dom.cfg().label.qr, false);
  const info = (await owner('GET', '/api/sms')).body;
  assert.match(info.defaults.delivery.en, /^Hello, \{имя\}!/);
});

test('все блюда меню переведены на узбекский и английский (сайт показывает меню недели)', () => {
  const M = require('../server/menu.json');
  const miss = [];
  for (const [, dish] of [...M.days.flat(), ...M.backup]) for (const l of ['uz', 'en']) if (/[А-Яа-яЁё]/.test(I.tr(dish, l))) miss.push(`${l}: ${dish}`);
  assert.deepEqual(miss, [], 'добавьте перевод в i18n/dishes.txt');
});
