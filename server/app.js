'use strict';
// HTTP-сервер Ritmo без внешних зависимостей: маршруты API, статика, безопасность (по образцу Ocean).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('./db');
const time = require('./time');
const { AppError, err } = require('./util');
const auth = require('./auth');
const dom = require('./domain');
const tg = require('./tg');
const system = require('./system');
const geo = require('./geo');
const cabinet = require('./cabinet');
const fit = require('./fit');
const site = require('./site');
const pay = require('./pay');
const notices = require('./notices');

const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const PUBLIC = path.join(__dirname, '..', 'public');
const MAX_BODY = 256 * 1024;

// ---------- Статика с хешами ----------
const assets = new Map();
let BUILD = '';
function mime(f) {
  return ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' })[path.extname(f)] || 'application/octet-stream';
}
let SPLASH = '';
function loadAssets() {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const h = crypto.createHash('sha256');
  for (const f of walk(PUBLIC).sort()) {
    const rel = '/' + path.relative(PUBLIC, f).split(path.sep).join('/');
    const body = fs.readFileSync(f);
    h.update(rel).update(body);
    assets.set(rel, { body, hash: crypto.createHash('sha256').update(body).digest('hex').slice(0, 12), type: mime(f) });
  }
  const commit = (process.env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 7);
  BUILD = (commit ? commit + '-' : '') + h.digest('hex').slice(0, 8);
  // заставка при входе — одна разметка (public/splash.html) для программы, кабинета и сайта
  const spl = assets.get('/splash.html');
  SPLASH = spl ? spl.body.toString('utf8').replace(/<!--[\s\S]*?-->/g, '').trim() : '';
  for (const page of ['/index.html', '/my.html']) {
    const idx = assets.get(page); if (!idx) continue;
    let html = idx.body.toString('utf8').replace(/\{\{VERSION\}\}/g, PKG.version).replace(/\{\{BUILD\}\}/g, BUILD).replace(/\{\{SPLASH\}\}/g, () => SPLASH);
    html = html.replace(/\{\{ASSET:([^}]+)\}\}/g, (_, p) => `${p}?v=${assets.get(p) ? assets.get(p).hash : '0'}`);
    idx.body = Buffer.from(html, 'utf8');
  }
  // Стили ссылаются на шрифты: подставляем хеши, чтобы кэш обновлялся вместе с файлом
  for (const f of ['/style.css', '/site/site.css']) {
    const css = assets.get(f);
    if (css) css.body = Buffer.from(css.body.toString('utf8').replace(/url\((\/fonts\/[^)]+)\)/g, (_, p) => `url(${p}?v=${assets.get(p) ? assets.get(p).hash : '0'})`), 'utf8');
  }
}
/** Адрес файла с хешем содержимого: браузер кэширует его навсегда и берёт новый после обновления. */
const assetUrl = (p) => `${p}?v=${assets.get(p) ? assets.get(p).hash : '0'}`;
const version = () => ({ version: PKG.version, build: BUILD });
/** «Что нового»: версии из CHANGELOG.md — «## X.Y.Z — дата» и пункты «- …». */
function readChangelog(file = path.join(__dirname, '..', 'CHANGELOG.md')) {
  let md = '';
  try { md = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of md.split('\n')) {
    const h = line.match(/^## (\d+\.\d+\.\d+)\s+—\s+(.+)$/);
    if (h) { out.push({ version: h[1], date: h[2].trim(), items: [] }); continue; }
    const it = line.match(/^- (.+)$/);
    if (it && out.length) out[out.length - 1].items.push(it[1].trim());
  }
  return out;
}
const CHANGELOG = readChangelog();

// ---------- Маршруты ----------
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, opts });
}
const PUBLIC_ROUTE = { public: true };
const ALLOW_TEMP = { allowTemp: true };

route('GET', '/api/health', () => ({ ok: true, ...version(), time: time.nowIso() }), PUBLIC_ROUTE);
route('GET', '/api/version', () => version(), PUBLIC_ROUTE);
route('GET', '/api/changelog', () => ({ ...version(), versions: CHANGELOG }));
route('GET', '/api/setup/status', () => ({ needed: auth.setupNeeded() }), PUBLIC_ROUTE);
route('POST', '/api/setup', async (c) => { const r = await auth.performSetup(c.body); c.setCookie(r.token); return { ok: true }; }, PUBLIC_ROUTE);
route('POST', '/api/auth/login', async (c) => { const r = await auth.login(c.body); c.setCookie(r.token); return { ok: true, must_change_password: !!r.staff.must_change_password }; }, PUBLIC_ROUTE);
route('POST', '/api/auth/logout', (c) => { auth.logout(c.auth); c.clearCookie(); return { ok: true }; }, ALLOW_TEMP);
route('POST', '/api/auth/change-password', async (c) => { const r = await auth.changeOwnPassword(c.auth, c.body); c.setCookie(r.token); return { ok: true }; }, ALLOW_TEMP);
route('GET', '/api/me', (c) => ({ staff: dom.pubStaff(c.me), today: time.today(), now: time.nowIso(), ...version() }), ALLOW_TEMP);
route('PUT', '/api/me/lang', (c) => dom.setStaffLang(c.me, c.body), ALLOW_TEMP);
route('GET', '/api/state', (c) => ({ ...dom.state(c.me), ...version() }));
route('GET', '/api/rev', () => ({ rev: dom.rev(), today: time.today(), ...version() }));

route('POST', '/api/clients', (c) => dom.createClient(c.me, c.body));
route('PUT', '/api/clients/:id', (c) => dom.updateClient(c.me, c.params.id, c.body));
route('POST', '/api/clients/:id/delete', (c) => dom.deleteClient(c.me, c.params.id));
route('POST', '/api/clients/:id/erase', (c) => require('./erase').erase(c.me, c.params.id, c.body));
route('POST', '/api/clients/:id/erase/cancel', (c) => require('./erase').cancel(c.me, c.params.id));
route('PUT', '/api/clients/:id/body', (c) => dom.saveBody(c.me, c.params.id, c.body));
route('PUT', '/api/clients/:id/swaps', (c) => dom.saveSwaps(c.me, c.params.id, c.body));
route('POST', '/api/clients/:id/checkin', (c) => dom.checkin(c.me, c.params.id, c.body));
route('POST', '/api/reminders', (c) => dom.remind(c.me, c.body));
route('POST', '/api/reminders/clear', (c) => dom.unremind(c.me, c.body));
route('POST', '/api/clients/:id/notes', (c) => dom.addNote(c.me, c.params.id, c.body));
route('POST', '/api/clients/:id/balance', (c) => require('./balance').ownerAdjust(c.me, c.params.id, c.body));
route('POST', '/api/subs', (c) => dom.createSub(c.me, c.body));
route('PUT', '/api/subs/:id', (c) => dom.updateSub(c.me, c.params.id, c.body));
route('POST', '/api/subs/:id/pause', (c) => dom.pauseSub(c.me, c.params.id, c.body));
route('POST', '/api/subs/:id/stop', (c) => dom.stopSub(c.me, c.params.id, c.body));
route('POST', '/api/subs/:id/pay', (c) => dom.paySub(c.me, c.params.id, c.body));
route('POST', '/api/subs/:id/pay-balance', (c) => require('./balance').ownerPaySub(c.me, c.params.id));
route('POST', '/api/subs/:id/delete', (c) => dom.deleteSub(c.me, c.params.id));
route('POST', '/api/payments', (c) => dom.createPayment(c.me, c.body));
route('POST', '/api/payments/:id/cancel', (c) => dom.cancelPayment(c.me, c.params.id, c.body));
route('POST', '/api/expenses', (c) => dom.createExpense(c.me, c.body));
route('POST', '/api/expenses/:id/cancel', (c) => dom.cancelExpense(c.me, c.params.id, c.body));
route('POST', '/api/deliveries', (c) => dom.setDelivery(c.me, c.body));
route('POST', '/api/geo', (c) => dom.setPoint(c.me, c.body));
route('POST', '/api/geo/parse', (c) => geo.parse(c.me, c.body));
route('GET', '/api/geo/reverse', (c) => geo.reverse(c.me, c.query));
route('POST', '/api/deliveries/accept-cash', (c) => dom.acceptCash(c.me, c.body));
route('POST', '/api/kitchen/mark', (c) => dom.setMark(c.me, c.body));
route('GET', '/api/sms', (c) => dom.smsState(c.me));
route('POST', '/api/sms/test', (c) => dom.smsTest(c.me, c.body));
// 2.7.0: итоги дня в Telegram — бот владельца (server/tg.js)
route('GET', '/api/tg', (c) => tg.state(c.me));
route('POST', '/api/tg/link', (c) => tg.link(c.me, c.body));
route('POST', '/api/tg/check', (c) => tg.check(c.me));
route('POST', '/api/tg/at', (c) => tg.setAt(c.me, c.body));
route('POST', '/api/tg/send', (c) => tg.sendNow(c.me));
route('POST', '/api/tg/remove', (c) => tg.remove(c.me, c.body));
route('PUT', '/api/settings', (c) => dom.saveSettings(c.me, c.body));
route('GET', '/api/staff', (c) => dom.listStaff(c.me));
route('POST', '/api/staff', (c) => dom.createStaff(c.me, c.body));
route('PUT', '/api/staff/:id', (c) => dom.updateStaff(c.me, c.params.id, c.body));
route('POST', '/api/staff/:id/reset-password', (c) => dom.resetPassword(c.me, c.params.id, c.body));
route('POST', '/api/demo/load', (c) => dom.loadDemo(c.me));
route('POST', '/api/demo/clear', (c) => dom.clearDemo(c.me));
route('GET', '/api/money.csv', (c) => { const r = dom.moneyCsv(c.me, c.query); return { __raw: { type: 'text/csv; charset=utf-8', filename: r.filename, body: r.body } }; });
route('GET', '/api/export.json', (c) => { const body = JSON.stringify(dom.exportJson(c.me)); system.markDownloaded(); return { __raw: { type: 'application/json; charset=utf-8', filename: `pp-export-${time.today()}.json`, body } }; });
route('GET', '/api/cabinet', (c) => cabinet.ownerStatus(c));

// ---------- кабинет клиента (/my): свой вход по коду из SMS, свои сеансы ----------
const MY = { my: true };
route('POST', '/api/my/code', (c) => cabinet.requestCode(c), PUBLIC_ROUTE);
route('POST', '/api/my/login', (c) => cabinet.login(c), PUBLIC_ROUTE);
route('POST', '/api/my/logout', (c) => cabinet.logout(c), { public: true, myOptional: true });
route('GET', '/api/my', (c) => cabinet.me(c), MY);
route('POST', '/api/my/register', (c) => cabinet.register(c), MY);
route('GET', '/api/my/geo/reverse', (c) => cabinet.geoReverse(c), MY);
route('POST', '/api/my/buy', (c) => cabinet.buy(c), MY);
route('GET', '/api/my/change', (c) => require('./change').options(c), MY);
route('POST', '/api/my/change', (c) => require('./change').request(c), MY);
route('POST', '/api/my/plan-hint/skip', (c) => require('./planhint').skip(c), MY);
route('POST', '/api/my/balance/topup', (c) => require('./balance').topup(c), MY);
route('POST', '/api/my/sub/pay-balance', (c) => require('./balance').myPaySub(c), MY);
route('GET', '/api/my/checkout/:no', (c) => cabinet.checkout(c), MY);
route('POST', '/api/my/prefs', (c) => cabinet.savePrefs(c), MY);
route('POST', '/api/my/lang', (c) => cabinet.setLang(c), MY);
route('POST', '/api/my/erase', (c) => require('./erase').request(c), MY);
route('POST', '/api/my/weight', (c) => cabinet.addWeight(c), MY);
route('POST', '/api/my/weight/delete', (c) => cabinet.delWeight(c), MY);
route('POST', '/api/my/notices/read', (c) => cabinet.readNotices(c), MY);
route('POST', '/api/my/push', (c) => cabinet.pushOn(c), MY);
route('POST', '/api/my/push/off', (c) => cabinet.pushOff(c), MY);
route('POST', '/api/my/push/test', (c) => cabinet.pushTest(c), MY);
// фитнес-трекер в кабинете
route('GET', '/api/my/fit', (c) => fit.state(c), MY);
route('GET', '/api/my/fit/day', (c) => fit.day(c), MY);
route('POST', '/api/my/fit/profile', (c) => fit.saveProfile(c), MY);
route('POST', '/api/my/fit/remind', (c) => fit.setRemind(c), MY);
route('POST', '/api/my/fit/days', (c) => fit.setDays(c), MY);
route('POST', '/api/my/fit/program', (c) => fit.saveProgram(c), MY);
route('POST', '/api/my/fit/rem', (c) => fit.remSave(c), MY);
route('POST', '/api/my/fit/rem/delete', (c) => fit.remDel(c), MY);
route('POST', '/api/my/fit/rem/take', (c) => fit.remTake(c), MY);
route('POST', '/api/my/fit/food', (c) => fit.addFood(c), MY);
route('POST', '/api/my/fit/food/edit', (c) => fit.editFood(c), MY);
route('POST', '/api/my/fit/food/delete', (c) => fit.delFood(c), MY);
route('POST', '/api/my/fit/ritmo', (c) => fit.ritmoPart(c), MY);
route('POST', '/api/my/fit/body', (c) => fit.saveBody(c), MY);
route('POST', '/api/my/fit/body/delete', (c) => fit.delBody(c), MY);
route('POST', '/api/my/fit/workout', (c) => fit.startWorkout(c), MY);
route('POST', '/api/my/fit/workout/finish', (c) => fit.finishWorkout(c), MY);
route('POST', '/api/my/fit/workout/delete', (c) => fit.delWorkout(c), MY);
route('POST', '/api/my/fit/set', (c) => fit.addSet(c), MY);
route('POST', '/api/my/fit/set/delete', (c) => fit.delSet(c), MY);
route('GET', '/api/fit/users', (c) => fit.users(c));
route('POST', '/api/fit/offer', (c) => fit.offer(c));

// ---------- платёжные системы: запросы приходят с их серверов, без cookie и защитного заголовка ----------
const EXT = { public: true, external: true };
route('POST', '/api/pay/payme', (c) => pay.payme(c.raw, c.req.headers), EXT);
route('POST', '/api/pay/click/prepare', (c) => pay.click(c.raw, false), EXT);
route('POST', '/api/pay/click/complete', (c) => pay.click(c.raw, true), EXT);

route('GET', '/api/system', (c) => system.status(c.me));
route('POST', '/api/system/backup', (c) => system.manualBackup(c.me));
route('GET', '/api/system/wipe', (c) => dom.wipePreview(c.me)); // 2.2.0: что удалит очистка после проверок
route('POST', '/api/system/wipe', (c) => dom.wipeTest(c.me, c.body, (k) => system.backupNow(k)));
route('GET', '/api/system/backup-latest', (c) => ({ __file: system.latestFile(c.me) }));
route('GET', '/api/system/backups/:name', (c) => ({ __file: system.backupFile(c.me, c.params.name) }));

// ---------- Обработка запросов ----------
function securityHeaders(res, secure) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; manifest-src 'self'");
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}
function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(err.validation('Слишком большой запрос')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!v || typeof v !== 'object' || Array.isArray(v)) return reject(err.validation('Ожидается JSON-объект'));
        resolve(v);
      } catch (_) { reject(err.validation('Неверный JSON')); }
    });
    req.on('error', reject);
  });
}
function readRaw(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(err.validation('Слишком большой запрос')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const isSecure = (req) => req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted;
let logFn = (m) => console.log(m);

async function handle(req, res) {
  const started = Date.now();
  const secure = isSecure(req);
  securityHeaders(res, secure);
  let url; let pathname;
  try { url = new URL(req.url, 'http://x'); pathname = decodeURIComponent(url.pathname); } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Неверный адрес');
  }
  // сайт ritmo-food.uz (PP_SITE_HOST) — та же программа, своя страница; кабинет и API остаются на основном адресе
  if (site.hostOf(req) && site.handle(req, res, { pathname, url, secure, asset: assetUrl, serveStatic, sendJson, splash: SPLASH }) !== false) return;
  const canonical = process.env.PP_CANONICAL_HOST;
  if (canonical && req.headers.host && req.headers.host !== canonical && pathname !== '/api/health') {
    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/version') return sendJson(res, 200, { version: PKG.version, build: `moved:${canonical}` });
      return sendJson(res, 409, { error: { code: 'moved', message: `Программа переехала на ${canonical}. Обновите страницу.` } });
    }
    res.writeHead(301, { Location: `https://${canonical}${req.url}` }); return res.end();
  }
  if (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] === 'http' && pathname !== '/api/health') {
    res.writeHead(301, { Location: `https://${req.headers.host}${req.url}` }); return res.end();
  }
  // политика конфиденциальности для кабинета: та же страница, что на сайте, но на адресе кабинета (не уходим из приложения)
  if (pathname === '/privacy' && (req.method === 'GET' || req.method === 'HEAD')) {
    const lang = site.LANGS.includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : 'ru';
    const sh = process.env.PP_SITE_HOST;
    const html = site.renderPrivacy(lang, { asset: assetUrl, splash: SPLASH, site: sh ? `https://${sh}` : `${isSecure(req) ? 'https' : 'http'}://${req.headers.host}`, home: '/', langHref: (l) => `/privacy?lang=${l}` });
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Language': lang });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  // программа сотрудников (/staff) в поиске не нужна — в ней стоит noindex; кабинет клиента пусть находят
  if (pathname === '/robots.txt' && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : 'User-agent: *\nAllow: /\nDisallow: /api/\n');
  }
  if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);
  if (process.env.PP_MAINTENANCE === '1' && pathname !== '/api/health' && pathname !== '/api/version') {
    return sendJson(res, 503, { error: { code: 'maintenance', message: 'Идёт обслуживание. Повторите через несколько минут' } });
  }

  const ctx = { req, res, query: Object.fromEntries(url.searchParams), params: {}, body: {}, cookies: [] };
  ctx.setCookie = (token) => ctx.cookies.push(auth.cookieHeader(token, secure));
  ctx.clearCookie = () => ctx.cookies.push(auth.clearCookieHeader(secure));
  ctx.setMyCookie = (token) => ctx.cookies.push(cabinet.cookieHeader(token, secure));
  ctx.clearMyCookie = () => ctx.cookies.push(cabinet.clearCookieHeader(secure));
  // адрес клиента для ограничений на SMS-коды: X-Real-IP ставит край сети Railway (присланный клиентом заменяется);
  // без него — самый правый в X-Forwarded-For (его добавил ближайший прокси, левые клиент может вписать сам)
  ctx.ip = (String(req.headers['x-real-ip'] || '').trim() || String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop() || String(req.socket.remoteAddress || '')).slice(0, 64);
  ctx.origin = `${secure ? 'https' : 'http'}://${process.env.PP_CANONICAL_HOST || req.headers.host || 'ritmo-app.uz'}`;
  let status = 200;
  try {
    const r = routes.find((x) => x.method === req.method && x.re.test(pathname));
    if (!r) {
      const any = routes.find((x) => x.re.test(pathname));
      throw any ? new AppError(405, 'method_not_allowed', 'Метод не поддерживается') : err.notFound('Маршрут не найден');
    }
    const m = pathname.match(r.re);
    r.keys.forEach((k, i) => { ctx.params[k] = m[i + 1]; });
    if (r.opts.external) ctx.raw = await readRaw(req);
    else if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (req.headers['x-pp-csrf'] !== '1') throw err.forbidden('Запрос отклонён: нет защитного заголовка');
      const origin = req.headers.origin;
      if (origin) {
        let host = null; try { host = new URL(origin).host; } catch (_) { /* неверный источник */ }
        if (host !== req.headers.host) throw err.forbidden('Запрос отклонён: чужой источник');
      }
      ctx.body = await readBody(req);
    }
    ctx.isMy = !!(r.opts.my || r.opts.myOptional || pathname.startsWith('/api/my/'));
    if (r.opts.my || r.opts.myOptional) {
      const m = cabinet.authenticate(req);
      if (!m && r.opts.my) throw err.auth('Войдите в кабинет');
      ctx.my = m;
    } else if (!r.opts.public) {
      const a = auth.authenticate(req);
      if (!a) throw err.auth();
      ctx.auth = a; ctx.me = a.staff;
      if (a.staff.must_change_password && !r.opts.allowTemp) throw new AppError(403, 'password_change_required', 'Смените временный пароль, чтобы продолжить');
    }
    const out = await r.handler(ctx);
    for (const c of ctx.cookies) res.appendHeader('Set-Cookie', c);
    if (out && out.__raw) {
      res.writeHead(200, { 'Content-Type': out.__raw.type, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${out.__raw.filename}"` });
      res.end(out.__raw.body);
    } else if (out && out.__file) {
      const st = fs.statSync(out.__file);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${path.basename(out.__file)}"` });
      fs.createReadStream(out.__file).pipe(res);
    } else sendJson(res, 200, out === undefined ? { ok: true } : out);
  } catch (e) {
    for (const c of ctx.cookies) res.appendHeader('Set-Cookie', c);
    if (e instanceof AppError) {
      status = e.status;
      // устаревший сеанс: стираем cookie только того входа, к которому был запрос (кабинет клиента или программа)
      if (e.status === 401 && !ctx.cookies.length) {
        if (ctx.isMy) res.appendHeader('Set-Cookie', cabinet.clearCookieHeader(secure));
        else if (ctx.auth === undefined) res.appendHeader('Set-Cookie', auth.clearCookieHeader(secure));
      }
      sendJson(res, e.status, { error: { code: e.code, message: e.message, ...(e.extra || {}) } });
    } else {
      status = 500;
      const ref = crypto.randomBytes(4).toString('hex');
      logFn(`[${ref}] ${req.method} ${pathname}: ${e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e}`);
      sendJson(res, 500, { error: { code: 'internal', message: `Внутренняя ошибка сервера. Код для обращения: ${ref}` } });
    }
  } finally {
    if (process.env.PP_QUIET !== '1' && pathname !== '/api/rev' && pathname !== '/api/my') logFn(`${req.method} ${pathname} ${status} ${Date.now() - started}ms`);
  }
}

function serveStatic(req, res, pathname, { strict = false } = {}) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let a = assets.get(pathname);
  let isIndex = false;
  if (strict && !a) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Не найдено'); }
  // Адреса (1.53.0): ritmo-app.uz — кабинет клиента; ritmo-app.uz/staff — программа сотрудников.
  // Старые адреса кабинета (/my, /my/paid/1001 — возврат из Payme и Click, наклейки, закладки, установленные приложения) работают.
  if (pathname === '/staff' || pathname.startsWith('/staff/') || pathname === '/index.html') { a = assets.get('/index.html'); isIndex = true; }
  else if (pathname === '/') {
    // программа сотрудников, установленная на телефон до 1.53.0, открывает «/»: есть вход сотрудника и нет входа клиента — туда
    const ck = String(req.headers.cookie || '');
    if (/(?:^|;\s*)pp_sid=[^;]/.test(ck) && !/(?:^|;\s*)rt_my=[^;]/.test(ck)) {
      const q = req.url.indexOf('?');
      res.writeHead(302, { Location: '/staff' + (q >= 0 ? req.url.slice(q) : ''), 'Cache-Control': 'no-store' }); return res.end();
    }
    a = assets.get('/my.html'); isIndex = true;
  } else if (pathname === '/my' || pathname.startsWith('/my/') || pathname === '/my.html' || pathname.startsWith('/paid/') || (!a && !path.extname(pathname))) { a = assets.get('/my.html'); isIndex = true; }
  if (!a) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Не найдено'); }
  const headers = { 'Content-Type': a.type };
  headers['Cache-Control'] = isIndex || pathname === '/sw.js' || pathname.endsWith('.webmanifest') ? 'no-store' : 'public, max-age=31536000, immutable';
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : a.body);
}

// ---------- Запуск ----------
function resolveDbFile() {
  if (process.env.PP_DB_FILE) return process.env.PP_DB_FILE;
  const dir = process.env.PP_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH;
  if (!dir && process.env.RAILWAY_ENVIRONMENT && process.env.PP_ALLOW_EPHEMERAL !== '1') {
    throw new Error('Не подключён постоянный том (Volume). Подключите том с путём /data к сервису и повторите деплой — без тома все данные будут потеряны при обновлении.');
  }
  return path.join(dir || path.join(__dirname, '..', 'data'), 'pp.db');
}
function init({ dbFile, log } = {}) {
  if (log) logFn = log;
  const file = dbFile || resolveDbFile();
  if (process.env.PP_RESTORE_FROM) system.restoreAtStartup(file, process.env.PP_RESTORE_FROM, process.env.PP_RESTORE_CONFIRM, logFn);
  db.open(file);
  if (system.consumeRestoreFlag()) logFn('Восстановление завершено: все сеансы отозваны, нужно войти заново.');
  const applied = db.migrate({ backupFn: (kind) => system.backupNow(kind) });
  if (applied.length) logFn('Применены миграции: ' + applied.join(', '));
  const daily = dom.dailyOnce();
  if (daily) logFn(`График доставки: каждый вечер, с питания на ${daily}`);
  const bags = dom.fillBags();
  if (bags) logFn(`Досчитаны приёмы в ${bags} старых отметках доставки`);
  const ws = dom.fillWeights();
  if (ws) logFn(`Перенесено в дневник веса: ${ws} записей`);
  notices.setLog(logFn);
  loadAssets();
  auth.initSetupCode(logFn);
  return { version: PKG.version, build: BUILD };
}
let timer = null;
function startScheduler() {
  // раз в минуту: резервная копия по расписанию, SMS клиентам, которые пора отправить, и итоги дня в Telegram
  const tick = () => {
    system.dailyBackupIfDue(logFn);
    require('./erase').retentionIfDue(logFn); // сроки хранения из политики конфиденциальности
    dom.smsTick().catch((e) => logFn('SMS: ' + (e && e.message)));
    cabinet.tick().catch((e) => logFn('Уведомления: ' + (e && e.message)));
    require('./rems').tick().catch((e) => logFn('Напоминания: ' + (e && e.message)));
    tg.tick(logFn).catch((e) => logFn('Telegram: ' + (e && e.message))); // итоги дня владельцу
  };
  tick();
  timer = setInterval(tick, 60000);
  timer.unref();
  // через минуту после запуска — сообщить Яндексу и Bing о страницах сайта (IndexNow)
  setTimeout(() => site.indexNowPing(PKG.version, logFn).catch((e) => logFn('IndexNow: ' + (e && e.message))), 60000).unref();
}
function stopScheduler() { if (timer) clearInterval(timer); timer = null; }
function createServer() {
  return http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      logFn('Необработанная ошибка запроса: ' + (e && e.message));
      try { if (!res.headersSent) sendJson(res, 500, { error: { code: 'internal', message: 'Внутренняя ошибка сервера' } }); else res.end(); } catch (_) { /* соединение закрыто */ }
    });
  });
}

module.exports = { init, createServer, startScheduler, stopScheduler, handle, version, readChangelog };
