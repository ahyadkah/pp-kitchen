'use strict';
// Сайт ritmo-food.uz: страница на трёх языках из живых данных программы, подбор рациона, адреса и переадресации.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_PAYME_ID', 'PP_PAYME_KEY', 'PP_CLICK_SERVICE_ID', 'PP_CLICK_MERCHANT_ID', 'PP_CLICK_SECRET', 'PP_CANONICAL_HOST']) delete process.env[k];
process.env.PP_SITE_HOST = 'ritmo-food.uz';
process.env.PP_SITE_APP = 'https://app.test';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-site-'));
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
let server; let port;

/** Запрос с нужным заголовком Host (fetch его не меняет). */
function get(url, host = 'ritmo-food.uz', method = 'GET') {
  return new Promise((ok, fail) => {
    const r = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host } }, (res) => {
      const ch = []; res.on('data', (c) => ch.push(c)); res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(ch).toString('utf8') }));
    });
    r.on('error', fail); r.end();
  });
}
/** Видимый текст и подписи картинок — для проверки перевода. */
const texts = (html) => {
  const s = html.replace(/<script[\s\S]*?<\/script>/g, '');
  return [...s.matchAll(/>([^<]+)</g), ...s.matchAll(/\b(?:alt|aria-label|content)="([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);
};

before(async () => {
  time.setTestNow('2027-02-03T05:00:00Z'); // среда, 10:00 по Ташкенту
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

test('главная страница по-русски: рационы, цены, кнопки в кабинет, выбор языка, вопросы', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  assert.match(r.body, /<html lang="ru"/);
  assert.match(r.body, /<h1 id="h1">Правильное питание с доставкой в Намангане<\/h1>/);
  for (const n of ['Ritmo Start', 'Ritmo Balance', 'Ritmo Ultra']) assert.ok(r.body.includes(n), n);
  for (const n of ['Ritmo Duo', 'Ritmo Morning', 'Не на весь день']) assert.ok(!r.body.includes(n), `${n} снят с продажи`);
  assert.ok(r.body.includes('<b>69 000</b>'), 'самая низкая цена дня — в списке рационов (2.1.2: на первом экране цены нет)');
  assert.ok(r.body.includes('href="https://app.test/?plan=bal&lang=ru"'), 'заказ рациона ведёт в кабинет с выбранным рационом');
  assert.ok(r.body.includes('href="https://app.test/?lang=ru"'), 'вход в кабинет');
  assert.ok(r.body.includes('href="https://app.test/?buy=1&amp;lang=ru"') || r.body.includes('href="https://app.test/?buy=1&lang=ru"'), 'заказ без рациона открывает «Купить»');
  // 1.59.0: первый экран во весь экран — заказ в кабинете; меню на неделю убрано; язык — списком; вопросы раскрываются
  assert.match(r.body, /<a class="btn lime lg" href="https:\/\/app\.test\/\?buy=1&(amp;)?lang=ru">Заказать в личном кабинете/);
  assert.ok(r.body.includes('Вход по номеру телефона и коду из SMS, без пароля.'), 'как войти — в разделе о кабинете');
  assert.match(r.body, /<a class="btn pri sm cab-btn" href="https:\/\/app\.test\/\?lang=ru">.*Личный кабинет/);
  assert.ok(!r.body.includes('id="menu"') && !r.body.includes('Меню на неделю'), 'меню на неделю убрано');
  assert.match(r.body, /<details class="lpick"><summary class="lsel" aria-label="Язык: Русский">/);
  for (const l of ['/uz', '/en']) assert.ok(r.body.includes(`<a class="lm-o" href="${l}"`), l);
  assert.equal((r.body.match(/<details class="qa">/g) || []).length, 7, 'каждый вопрос раскрывается');
  assert.ok(!/class="small mute">Телефон/.test(r.body), 'в «Как это работает» без телефона');
  // на телефоне рационы, шаги и блюда дня листаются вбок, под каждой лентой — точки по числу карточек
  for (const [cls, n] of [['plist car', 7], ['steps car', 4], ['gal car', 5]]) {
    const m = r.body.match(new RegExp(`class="${cls}">([\\s\\S]*?)</(?:ul|ol|div)><div class="dots" aria-hidden="true">((?:<i[^>]*></i>)+)</div>`));
    assert.ok(m, cls);
    assert.equal((m[2].match(/<i/g) || []).length, n, `${cls}: точек`);
  }
  assert.equal((r.body.match(/<div class="gal car">(?:<article class="dish">[\s\S]*?<\/article>){5}<\/div>/g) || []).length, 1, 'лента блюд дня (2.1.0, вместо фото)');
  // 1.65.0: подбор по шагам (без скрипта форма целиком) и «Рацион на день» — рисунок Hairline
  for (const n of [1, 2, 3]) assert.match(r.body, new RegExp(`data-step="${n}"`), `шаг ${n}`);
  assert.match(r.body, /<div class="wiz-top wide" hidden>/);
  assert.ok(!/name="meals" value="[^"]*"[^>]*type="radio"/.test(r.body), 'выбора «Что привозить» больше нет');
  const steps = JSON.parse(r.body.match(/data-steps="([^"]+)"/)[1].replace(/&quot;/g, '"'));
  assert.deepEqual(steps, ['Шаг 1 из 3', 'Шаг 2 из 3', 'Шаг 3 из 3']);
  // 2.0.1: рисунок «Рацион на день» (поднос) убран
  assert.ok(!r.body.includes('data-tray') && !/hairline\.js|tray\.js|ratsion\.js/.test(r.body), 'рисунка подноса нет');
  for (const f of ['hairline.js', 'tray.js', 'ratsion.js']) assert.equal((await get(`/site/${f}`)).status, 404, f);
  // онлайн-оплаты нет — честно пишем, что оформляем по телефону
  assert.ok(r.body.includes('Онлайн-оплата скоро появится'));
  assert.match(r.body, /rel="alternate" hreflang="uz" href="http:\/\/ritmo-food\.uz\/uz"/);
  assert.equal(r.headers['cache-control'], 'no-cache');
});

test('узбекская и английская версии переведены целиком, включая приёмы пищи', async () => {
  for (const [l, h1, dish] of [['uz', 'Namanganda to‘g‘ri ovqat yetkazib berish', 'nonushta, tamaddi, tushlik'], ['en', 'Healthy meal delivery in Namangan', 'breakfast, snack, lunch']]) {
    const r = await get('/' + l);
    assert.equal(r.status, 200);
    assert.match(r.body, new RegExp(`<html lang="${l}"`));
    assert.ok(r.body.includes(h1), h1);
    assert.ok(r.body.includes(dish), dish);
    const ru = texts(r.body).filter((t) => /[А-Яа-яЁё]/.test(t) && t !== 'Русский'); // название языка в списке — по-русски
    assert.deepEqual(ru, [], `${l}: остался русский текст`);
    assert.ok(r.body.includes(`href="https://app.test/?plan=bal&lang=${l}"`));
  }
  assert.ok((await get('/en')).body.includes('<b>69,000</b>'));
  assert.ok((await get('/en')).body.includes('<b>99,000</b>'), 'цены в списке — по-английски');
  assert.ok((await get('/uz')).body.includes('<b>69 000</b>'));
});

test('цены и калории — из настроек программы', async () => {
  const c = JSON.parse((db.get("SELECT value FROM settings WHERE key = 'cfg'") || { value: '{}' }).value);
  db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ ...c, prices: { ...(c.prices || {}), bal: 91000, mini: 0 } }), time.nowIso());
  const r = await get('/');
  assert.ok(r.body.includes('<b>91 000</b>'), 'новая цена Balance');
  assert.ok(!r.body.includes('Ritmo Start'), 'рацион без цены не продаём');
  assert.ok(r.body.includes('<b>79 000</b>'), 'самая низкая цена — теперь у Lite');
  db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", JSON.stringify(c));
});

test('заказ по звонку: кнопка, телефон в шапке, подвал с соцсетями из настроек', async () => {
  const c = JSON.parse((db.get("SELECT value FROM settings WHERE key = 'cfg'") || { value: '{}' }).value);
  const put = (x) => db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ ...c, ...x }), time.nowIso());
  put({ sms: { ...(c.sms || {}), phone: '+998 87 250 88 88' } });
  let r = await get('/');
  // 2.1.2: на первом экране вместо цены — «Заказать по звонку» рядом с заказом в кабинете
  const hero = r.body.slice(r.body.indexOf('<section class="hero"'), r.body.indexOf('id="plans"'));
  assert.ok(hero.includes('<a class="btn ghost-l lg" href="tel:+998872508888" title="+998 87 250 88 88">'), 'кнопка «Заказать по звонку» на первом экране');
  assert.ok(!hero.includes('class="price"'), 'цены на первом экране нет');
  assert.ok(r.body.includes('Заказать по звонку'), 'в подвале');
  assert.match(r.body, /<a class="hcall" href="tel:\+998872508888"/, 'телефон в шапке');
  assert.match(r.body, /<section class="band deep call" id="contacts"/, 'блок «Заказ по телефону»');
  assert.match(r.body, /<footer class="foot"/);
  assert.ok(r.body.includes('href="https://t.me/+998872508888"'), 'без канала Telegram пишет на номер');
  assert.ok(!r.body.includes('instagram.com'), 'Instagram не задан — не показываем');
  put({ sms: { ...(c.sms || {}), phone: '+998 87 250 88 88' }, social: { instagram: 'ritmo_uz', telegram: 'ritmo_uz' } });
  r = await get('/');
  assert.ok(r.body.includes('href="https://instagram.com/ritmo_uz"'));
  assert.ok(r.body.includes('href="https://t.me/ritmo_uz"'), 'Telegram-канал');
  assert.ok(r.body.includes('Telegram-канал @ritmo_uz'));
  assert.match(r.body, /<a class="btn ghost-l lg" href="https:\/\/t\.me\/\+998872508888"[^>]*>.*Написать в Telegram/, '«Написать в Telegram» — чат с номером, а не канал');
  for (const [l, t] of [['uz', 'Qo‘ng‘iroq orqali buyurtma'], ['en', 'Telegram channel @ritmo_uz']]) assert.ok((await get('/' + l)).body.includes(t), l);
  // миграция 025: @ritmo_uz, если владелец не вписал свои; свои не трогает
  const mig = fs.readFileSync(path.join(__dirname, '..', 'server', 'migrations', '025_social_ritmo_uz.sql'), 'utf8');
  const soc = () => JSON.parse(db.get("SELECT value FROM settings WHERE key = 'cfg'").value).social;
  put({}); db.exec(mig); assert.deepEqual(soc(), { instagram: 'ritmo_uz', telegram: 'ritmo_uz' });
  put({ social: { instagram: '', telegram: 'other_chan' } }); db.exec(mig); assert.deepEqual(soc(), { instagram: 'ritmo_uz', telegram: 'other_chan' });
  db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", JSON.stringify(c));
});

test('срок хранения: «72 часа», «48 часов» — и перевод находится', async () => {
  const c = JSON.parse((db.get("SELECT value FROM settings WHERE key = 'cfg'") || { value: '{}' }).value);
  assert.ok((await get('/')).body.includes('Срок — 48 часов с приготовления'));
  db.run("INSERT INTO settings(key, value, updated_at) VALUES ('cfg', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ ...c, label: { ...(c.label || {}), shelf: 72 } }), time.nowIso());
  assert.ok((await get('/')).body.includes('Срок — 72 часа с приготовления'));
  assert.ok((await get('/en')).body.includes('It keeps for 72 hours after cooking'));
  assert.ok((await get('/uz')).body.includes('tayyorlangandan keyin 72 soat'));
  db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", JSON.stringify(c));
});

test('подбор рациона: запрос со страницы и обычная отправка формы', async () => {
  const q = 'goal=lose&meals=full&sex=f&age=30&height_cm=165&weight_kg=70&activity=low';
  const r = await get('/api/site/pick?lang=en&' + q);
  assert.equal(r.status, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.ok, true);
  assert.ok(['mini', 'lite', 'bal'].includes(j.plan), j.plan);
  assert.ok(j.html.includes(`https://app.test/?plan=${j.plan}&amp;lang=en`) || j.html.includes(`https://app.test/?plan=${j.plan}&lang=en`));
  assert.ok(j.html.includes('Order meals'));
  assert.ok(!/[А-Яа-яЁё]/.test(j.html), 'ответ по-английски');
  // без тела — по цели; «Обед и ужин» убран: старая ссылка с meals=ou — рацион на весь день, как без него
  assert.equal(JSON.parse((await get('/api/site/pick?lang=ru&goal=keep&meals=ou')).body).plan, JSON.parse((await get('/api/site/pick?lang=ru&goal=keep&meals=full')).body).plan);
  assert.notEqual(JSON.parse((await get('/api/site/pick?lang=ru&goal=keep&meals=brk')).body).plan, 'brk');
  // неполные данные тела — понятная ошибка
  const bad = JSON.parse((await get('/api/site/pick?lang=ru&goal=lose&sex=f&age=30')).body);
  assert.equal(bad.ok, false);
  assert.match(bad.html, /укажите пол, возраст/);
  // без JavaScript форма отправляется на страницу — ответ уже в ней
  const page = await get('/?goal=gain&meals=full');
  assert.match(page.body, /Вам подходит/);
  assert.match(page.body, /<input type="radio" name="goal" value="gain" checked>/);
  // «Что привозить» убрано (1.65.0): рацион на весь день — скрытым полем; ответ уже есть — подбор открывается на последнем шаге
  assert.match(page.body, /<input type="hidden" name="meals" value="full">/);
  assert.equal((page.body.match(/name="meals"/g) || []).length, 1);
  assert.match(page.body, /data-start="2"/);
});

test('адреса сайта: www, кабинет, файлы, robots, sitemap, проверка здоровья', async () => {
  let r = await get('/uz?x=1', 'www.ritmo-food.uz');
  assert.equal(r.status, 301); assert.equal(r.headers.location, 'https://ritmo-food.uz/uz?x=1');
  r = await get('/my');
  assert.equal(r.status, 301); assert.equal(r.headers.location, 'https://app.test/', 'старая ссылка на кабинет — на главный адрес программы');
  assert.equal((await get('/my?plan=bal')).headers.location, 'https://app.test/?plan=bal');
  assert.equal((await get('/my/paid/7')).headers.location, 'https://app.test/paid/7');
  assert.equal((await get('/staff')).headers.location, 'https://app.test/staff');
  assert.equal((await get('/uz/')).headers.location, '/uz');
  assert.equal((await get('/index.html')).headers.location, '/');
  r = await get('/site/site.css');
  assert.equal(r.status, 200); assert.match(r.headers['content-type'], /text\/css/);
  assert.match(r.body, /url\(\/fonts\/golos-text-cyrillic-500-normal\.woff2\?v=[0-9a-f]{12}\)/, 'шрифты с хешем');
  assert.equal((await get('/site/nope')).status, 404, 'нет файла — 404, а не страница программы');
  assert.equal((await get('/app.js')).status, 404, 'программа сотрудников на сайте не открывается');
  assert.equal((await get('/tap.js')).status, 200, 'общий файл «нажатие с первого касания» сайту доступен');
  r = await get('/nope');
  assert.equal(r.status, 404); assert.match(r.body, /Страница не найдена/);
  assert.equal((await get('/', 'ritmo-food.uz', 'POST')).status, 405);
  r = await get('/robots.txt');
  assert.match(r.body, /Sitemap: http:\/\/ritmo-food\.uz\/sitemap\.xml/);
  r = await get('/sitemap.xml');
  assert.equal((r.body.match(/<url>/g) || []).length, 6, 'главная и политика конфиденциальности на трёх языках');
  assert.match(r.body, /<loc>http:\/\/ritmo-food\.uz\/uz\/privacy<\/loc>/);
  r = await get('/api/health');
  assert.equal(r.status, 200); assert.equal(JSON.parse(r.body).ok, true);
  // все картинки страницы есть, с хешем
  const page = (await get('/en')).body;
  const urls = [...new Set([...page.matchAll(/(\/site\/img\/[a-z0-9-]+\.webp)\?v=([0-9a-f]+)/g)].map((m) => m[1]))];
  assert.ok(urls.length >= 8, String(urls.length)); // 2.0.0: на первом экране вместо фото — «Ритм дня»
  assert.ok(!/\?v=0["\s,]/.test(page), 'нет ссылок на несуществующие файлы');
  for (const u of urls) assert.equal((await get(u)).status, 200, u);
  assert.ok(urls.includes('/site/img/cab-en-600.webp'), 'снимок кабинета на языке страницы');
});

test('поиск: данные о бренде, подтверждение владения, IndexNow, программа скрыта', async () => {
  const cfg = JSON.parse(db.get("SELECT value FROM settings WHERE key = 'cfg'").value);
  cfg.social = { instagram: 'ritmo_uz', telegram: 'ritmo_uz' };
  db.run("UPDATE settings SET value = ? WHERE key = 'cfg'", JSON.stringify(cfg));
  process.env.PP_GOOGLE_VERIFY = 'g-code-1'; process.env.PP_YANDEX_VERIFY = 'y-code-2';
  const page = (await get('/')).body;
  delete process.env.PP_GOOGLE_VERIFY; delete process.env.PP_YANDEX_VERIFY;
  const ld = JSON.parse(page.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  const by = Object.fromEntries(ld['@graph'].map((x) => [x['@type'], x]));
  assert.equal(by.WebSite.name, 'Ritmo');
  assert.ok(by.WebSite.alternateName.includes('Ритмо') && by.WebSite.alternateName.includes('ritmo-food.uz'));
  assert.deepEqual(by.Organization.sameAs, ['https://instagram.com/ritmo_uz', 'https://t.me/ritmo_uz']);
  assert.equal(by.Organization.logo.url, 'http://ritmo-food.uz/icon-512.png');
  assert.equal(by.FoodEstablishment.priceRange, '69000–159000 UZS');
  assert.match(page, /<meta name="google-site-verification" content="g-code-1">/);
  assert.match(page, /<meta name="yandex-verification" content="y-code-2">/);
  assert.match(page, /<link rel="icon" href="\/icon-192\.png\?v=[0-9a-f]+" type="image\/png" sizes="192x192">/);
  assert.ok(!/google-site-verification/.test((await get('/uz')).body), 'без кода — без тега');
  assert.equal((await get('/icon-512.png')).status, 200, 'логотип доступен поисковикам');
  // ключ IndexNow лежит файлом на сайте, пинг уходит с адресами трёх языков
  const site = require('../server/site');
  const key = site.indexNowKey();
  assert.match(key, /^[0-9a-f]{32}$/);
  let r = await get(`/${key}.txt`);
  assert.equal(r.status, 200); assert.equal(r.body, key);
  assert.equal(await site.indexNowPing('9.9.9'), null, 'не в боевом режиме — не пингуем');
  let sent;
  const st = await site.indexNowPing('9.9.9', () => {}, { force: true, fetchFn: async (u, o) => { sent = { u, body: JSON.parse(o.body) }; return { status: 202 }; } });
  assert.equal(st, 202);
  assert.equal(sent.u, 'https://api.indexnow.org/indexnow');
  assert.deepEqual(sent.body, { host: 'ritmo-food.uz', key, keyLocation: `https://ritmo-food.uz/${key}.txt`, urlList: ['https://ritmo-food.uz/', 'https://ritmo-food.uz/uz', 'https://ritmo-food.uz/en'] });
  assert.equal(JSON.parse(db.getMeta('indexnow')).v, '9.9.9');
  // программа сотрудников — noindex, кабинет — без; robots.txt на адресе программы
  r = await get('/staff', `127.0.0.1:${port}`);
  assert.match(r.body, /<meta name="robots" content="noindex, nofollow">/);
  assert.ok(!/noindex/.test((await get('/', `127.0.0.1:${port}`)).body), 'кабинет можно найти');
  r = await get('/robots.txt', `127.0.0.1:${port}`);
  assert.equal(r.status, 200); assert.match(r.body, /Disallow: \/api\//);
});

test('адрес программы сайт не трогает', async () => {
  const r = await get('/staff', `127.0.0.1:${port}`);
  assert.equal(r.status, 200);
  assert.match(r.body, /rt_lang_staff/, 'программа сотрудников');
  assert.equal((await get('/api/site/pick?goal=lose', `127.0.0.1:${port}`)).status, 404);
});

test('2.0.0 «Ритм»: первый экран — «Ритм дня» по рационам, блюда дня, тема программы и кабинета', async () => {
  const r = await get('/'), uz = await get('/uz');
  assert.match(r.body, /<p class="slogan">Еда в твоём ритме<\/p>/);
  const m = r.body.match(/data-rhythm="([^"]+)"/);
  assert.ok(m, 'карточка «Ритм дня»');
  const R = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  assert.ok(R.plans.length >= 5, 'все рационы в продаже');
  for (const p of R.plans) {
    assert.equal(p.m.length, 5); assert.equal(p.h.length, 5);
    assert.ok(p.h.every((h) => /^h([0-9]|1[0-9]|20)$/.test(h)), 'высота столбика — класс h0…h20');
    assert.equal(p.m[3] === '—', p.meals === 4, `${p.n}: у рационов на 4 приёма нет полдника`);
    assert.match(p.u, /^https:\/\/app\.test\/\?plan=/);
  }
  assert.match(r.body, /data-rh-range/, 'ползунок для телефона');
  // 2.1.0: первый экран проще — без цифр-фактов, строки о входе и второй кнопки
  assert.ok(!r.body.includes('class="facts"') && !r.body.includes('class="via"'), 'первый экран без лишнего');
  // «Сегодня в меню» на телефоне: пять блюд меню на сегодня с ккал и белками, жирами, углеводами
  const dishes = [...r.body.matchAll(/<article class="dish">/g)].length;
  assert.equal(dishes, 5, 'пять приёмов');
  assert.match(r.body, /<p class="dish-k"><b>\d[\d\s\u00a0]*<\/b> ккал<\/p>/);
  assert.match(r.body, /<li class="p">белки <b>\d+ г<\/b><\/li>/);
  assert.match(uz.body, /Bugungi menyu/);
  assert.match(uz.body, /Kun ritmi/); assert.match(uz.body, /data-rh="meals">\d mahal/);
  // тема: в программе и кабинете theme.js подключён в шапке страницы со своим ключом
  for (const [u, key] of [['/staff', 'rt_theme_staff'], ['/my', 'rt_theme']]) {
    const a = await get(u, 'localhost');
    assert.match(a.body, new RegExp(`<meta name="pp-theme-key" content="${key}">`), u);
    assert.match(a.body, /<script src="\/theme\.js\?v=[0-9a-f]{12}"><\/script>/, u);
  }
});

test('2.6.0: подбор на сайте — работа и быт и виды спорта из формы', async () => {
  // мужчина 35 лет, 180 см, 85 кг: обмен 1805; физический труд × 1,55 = 2797,75
  // футбол 2 × 90 мин на результат: (10 − 1) × 85 × 1,5 = 1147,5; силовые 3 × 60 мин: (3,5 − 1) × 85 = 212,5 → за неделю 2932,5, в день 418,9
  const q = 'goal=keep&meals=full&sex=m&age=35&height_cm=180&weight_kg=85&life=labor&sp=football&sp=gym&sp_n_football=2&sp_m_football=90&sp_t_football=1&sp_n_gym=3&sp_m_gym=60&sp_t_gym=0';
  const j = JSON.parse((await get('/api/site/pick?lang=ru&' + q)).body);
  assert.equal(j.ok, true, JSON.stringify(j));
  assert.match(j.html, /Обмен веществ 1\s805 ккал × 1,55 — физический труд: 2\s798 ккал/);
  assert.match(j.html, /\+419 ккал в день \(2\s933 ккал за неделю\)/);
  const en = JSON.parse((await get('/api/site/pick?lang=en&' + q)).body);
  assert.match(en.html, /Metabolism 1,805 kcal × 1\.55 — physical labour: 2,798 kcal/);
  // страница с ответами: блок «Активность» с отмеченными видами, кнопка подбора на последнем шаге
  const page = (await get('/?' + q)).body;
  assert.match(page, /name="life" value="labor" checked/);
  assert.match(page, /name="sp" value="football" checked/);
  assert.match(page, /name="sp" value="swim">/);
  assert.match(page, /<script src="\/activity\.js\?v=[0-9a-f]{12}" defer><\/script>/);
  assert.equal((await get('/activity.js')).status, 200);
  // без «работы и быта» — считаем сидячей; старая ссылка с activity=… — по уровню, как раньше
  const sit = JSON.parse((await get('/api/site/pick?lang=ru&goal=keep&meals=full&sex=m&age=35&height_cm=180&weight_kg=85')).body);
  assert.match(sit.html, /× 1,2 — сидячая работа/);
  const old = JSON.parse((await get('/api/site/pick?lang=ru&goal=keep&meals=full&sex=m&age=35&height_cm=180&weight_kg=85&activity=high')).body);
  assert.equal(old.ok, true);
  assert.doesNotMatch(old.html, /Обмен веществ/);
});
