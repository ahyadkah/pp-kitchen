'use strict';
// Кабинет клиента (ritmo-app.uz; старый адрес ritmo-app.uz/my тоже открывает его): вход по коду из SMS, подписки и остаток дней, дневник веса,
// покупка подписки с оплатой (Payme, Click, наличные курьеру), уведомления в кабинете и push на телефон.
const crypto = require('node:crypto');
const db = require('./db');
const time = require('./time');
const { err, uuid, sha256, V, AppError } = require('./util');
const auth = require('./auth');
const sms = require('./sms');
const dom = require('./domain');
const pay = require('./pay');
const push = require('./push');
const notices = require('./notices');
const i18n = require('./i18n');
const geo = require('./geo');

const COOKIE = 'rt_my';
const SESSION_ABS_MS = 180 * 86400000;   // клиент входит редко, а каждый вход — платное SMS
const SESSION_IDLE_MS = 60 * 86400000;
const CODE_TTL_MS = 5 * 60000;
const CODE_TRIES = 5;
const MAX_AHEAD = 45;                     // первый день подписки — не дальше чем через 45 дней
const TERMS = [6, 12, 24];
const nowIso = () => time.nowIso();
const hourTash = () => new Date(time.nowMs() + time.OFFSET_MS).getUTCHours();
const wdOf = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const fmtPhone = (p) => `+${p.slice(0, 3)} ${p.slice(3, 5)} ${p.slice(5, 8)} ${p.slice(8, 10)} ${p.slice(10, 12)}`;
const cab = (c) => ({ on: true, cash: false, cutoff: 15, signup: true, ...(c.cabinet || {}) });

// ================= сеансы =================
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
function cookieHeader(token, secure) {
  return [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(SESSION_ABS_MS / 1000)}`, ...(secure ? ['Secure'] : [])].join('; ');
}
const clearCookieHeader = (secure) => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
function authenticate(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token || token.length > 100) return null;
  const h = sha256(token);
  const s = db.get('SELECT * FROM client_sessions WHERE token_hash = ?', h);
  if (!s || s.revoked_at) return null;
  const now = time.nowMs();
  if (Date.parse(s.expires_at) <= now || Date.parse(s.last_seen_at) + SESSION_IDLE_MS <= now) return null;
  if (now - Date.parse(s.last_seen_at) > 60000) db.run('UPDATE client_sessions SET last_seen_at = ? WHERE token_hash = ?', new Date(now).toISOString(), h);
  return { phone: s.phone, tokenHash: h };
}
function createSession(phone) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = time.nowMs();
  db.run('INSERT INTO client_sessions(token_hash, phone, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?)',
    sha256(token), phone, new Date(now).toISOString(), new Date(now).toISOString(), new Date(now + SESSION_ABS_MS).toISOString());
  return token;
}

// ================= вход по коду =================
function phoneOf(body) {
  const p = sms.normPhone(typeof body.phone === 'string' ? body.phone.slice(0, 40) : '');
  if (!p || !/^998\d{9}$/.test(p)) throw err.validation('Введите номер телефона, например +998 90 123 45 67', { phone: 'format' });
  return p;
}
const codeHash = (phone, code) => sha256(`${phone}:${code}`);
function retryAfter(sec, text) { return new AppError(429, 'rate_limited', text || `Новый код можно запросить через ${sec} с`, { retry: sec }); }
/** Отправить код входа. Ограничения: раз в минуту на номер, 3 за 15 минут, 8 за сутки; 8 в час с одного адреса; 40 в час всего. */
async function requestCode(ctx) {
  const c = dom.cfg();
  if (!cab(c).on) throw err.forbidden('Кабинет клиента пока закрыт');
  const phone = phoneOf(ctx.body);
  const ip = String(ctx.ip || '').slice(0, 64);
  const now = time.nowMs(), ago = (ms) => new Date(now - ms).toISOString();
  const last = db.get('SELECT created_at FROM client_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1', phone);
  if (last) { const s = Math.ceil((Date.parse(last.created_at) + 60000 - now) / 1000); if (s > 0) throw retryAfter(s); }
  const n = (sql, ...p) => db.get(sql, ...p).n;
  if (n('SELECT count(*) AS n FROM client_codes WHERE phone = ? AND created_at > ?', phone, ago(15 * 60000)) >= 3
    || n('SELECT count(*) AS n FROM client_codes WHERE phone = ? AND created_at > ?', phone, ago(86400000)) >= 8) throw retryAfter(900, 'Слишком много кодов на этот номер. Попробуйте позже');
  if (ip && n('SELECT count(*) AS n FROM client_codes WHERE ip = ? AND created_at > ?', ip, ago(3600000)) >= 8) throw retryAfter(900, 'Слишком много запросов. Попробуйте позже');
  if (n('SELECT count(*) AS n FROM client_codes WHERE created_at > ?', ago(3600000)) >= 40) throw retryAfter(600, 'Сейчас слишком много запросов. Попробуйте через 10 минут');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.run('INSERT INTO client_codes(id, phone, code_hash, ip, created_at, expires_at) VALUES (?,?,?,?,?,?)', uuid(), phone, codeHash(phone, code), ip, new Date(now).toISOString(), new Date(now + CODE_TTL_MS).toISOString());
  db.run('DELETE FROM client_codes WHERE created_at < ?', ago(3 * 86400000));
  // текст — на языке кабинета; латиница — с обычным апострофом, чтобы SMS было дешевле (кодировка GSM)
  const lang = i18n.norm(ctx.body.lang);
  let text = i18n.tr(`Ritmo: код для входа в кабинет ${code}. Никому его не сообщайте.`, lang);
  if (lang === 'uz' || lang === 'en') text = i18n.smsSafe(text);
  // в журнале SMS код виден только в тестовом режиме: владелец может проверить вход до подключения Eskiz
  const r = await dom.smsSend({ kind: 'code', phone, text, logText: sms.mode() === 'test' ? text : text.replace(code, '••••••') });
  if (r.status === 'error') throw err.conflict('sms_error', 'Не удалось отправить SMS. Попробуйте ещё раз через минуту');
  return { ok: true, retry: 60, test: sms.mode() === 'test' };
}
async function login(ctx) {
  const phone = phoneOf(ctx.body);
  const code = typeof ctx.body.code === 'string' ? ctx.body.code.replace(/\D/g, '') : '';
  if (code.length !== 6) throw err.validation('Введите 6 цифр из SMS', { code: 'format' });
  const row = db.get('SELECT * FROM client_codes WHERE phone = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1', phone);
  if (!row || Date.parse(row.expires_at) <= time.nowMs()) throw err.validation('Код устарел — запросите новый', { code: 'expired' });
  if (row.tries >= CODE_TRIES) throw err.validation('Слишком много попыток — запросите новый код', { code: 'tries' });
  const a = Buffer.from(codeHash(phone, code)), b = Buffer.from(row.code_hash);
  if (!crypto.timingSafeEqual(a, b)) {
    db.run('UPDATE client_codes SET tries = tries + 1 WHERE id = ?', row.id);
    const left = CODE_TRIES - row.tries - 1;
    throw err.validation(left > 0 ? `Неверный код. Осталось попыток: ${left}` : 'Неверный код. Запросите новый', { code: 'wrong' });
  }
  return db.tx(() => {
    db.run('UPDATE client_codes SET used_at = ? WHERE id = ?', nowIso(), row.id);
    if (i18n.LANGS.includes(ctx.body.lang)) saveLang(phone, ctx.body.lang);
    ctx.setMyCookie(createSession(phone));
    require('./erase').consent(phone, ctx.ip); // вход по коду = согласие с политикой конфиденциальности (текст под кнопкой)
    auth.audit(null, 'cabinet_login', 'phone', phone, 'ok');
    return { ok: true };
  });
}
/** Язык клиента (кабинет, SMS, push) — для всех карточек под этим номером. */
function saveLang(phone, lang) {
  const l = lang === 'ru' ? '' : lang;
  for (const c of profiles(phone)) if ((c.lang || '') !== l) db.run('UPDATE clients SET lang = ?, updated_at = ? WHERE id = ?', l, nowIso(), c.id);
}
function setLang(ctx) {
  const lang = V.oneOf(ctx.body, 'lang', i18n.LANGS, { label: 'Язык' });
  db.tx(() => { saveLang(ctx.my.phone, lang); dom.bump(); });
  return { ok: true, lang };
}
function logout(ctx) {
  if (ctx.my) db.run('UPDATE client_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', nowIso(), ctx.my.tokenHash);
  ctx.clearMyCookie();
  return { ok: true };
}

// ================= профили под номером =================
/** Карточки клиентов с этим номером (у семьи может быть один телефон на двоих). */
function profiles(phone) {
  return db.all('SELECT * FROM clients WHERE deleted_at IS NULL AND demo = 0').filter((c) => sms.normPhone(c.phone) === phone)
    .map((c) => ({ c, last: (db.get('SELECT max(start) AS m FROM subs WHERE client_id = ? AND deleted_at IS NULL', c.id) || {}).m || '' }))
    .sort((a, b) => b.last.localeCompare(a.last) || a.c.created_at.localeCompare(b.c.created_at)).map((x) => x.c);
}
function profile(my, cid) {
  const list = profiles(my.phone);
  if (!list.length) throw err.conflict('no_profile', 'Сначала заполните имя и адрес');
  if (cid === undefined || cid === null || cid === '') return list[0];
  const c = list.find((x) => x.id === cid);
  if (!c) throw err.notFound('Профиль не найден');
  return c;
}
/** Адрес доставки из формы: район, адрес, ориентир и точка на карте (необязательно — курьер поедет прямо к воротам). */
function addrOf(b) {
  const s = (k, l, max, min = 0) => V.str(b, k, { label: l, max, min, required: min > 0 }).replace(/\s+/g, ' ');
  const a = { district: s('district', 'Район', 80), addr: s('addr', 'Адрес', 200, 3), mark: s('mark', 'Ориентир', 200) };
  const g = geo.read(b, false) || { lat: null, lng: null };
  if (g.lat !== null && geo.distKm(geo.CITY, g) > geo.FAR_KM) throw err.validation(`Точка дальше ${geo.FAR_KM} км от Намангана — проверьте, туда ли поставили булавку`, { lat: 'far' });
  return { ...a, lat: g.lat, lng: g.lng };
}
/** Новый номер: имя и адрес; «только трекер» (mode: 'fit') — без адреса, его спросим при покупке подписки. */
function register(ctx) {
  const c = dom.cfg();
  if (!cab(c).signup) throw err.forbidden('Регистрация новых клиентов в кабинете пока закрыта — позвоните нам');
  if (profiles(ctx.my.phone).length) throw err.conflict('exists', 'Профиль уже есть');
  const b = ctx.body, fitOnly = b.mode === 'fit', s = (k, l, max, min = 0) => V.str(b, k, { label: l, max, min, required: min > 0 }).replace(/\s+/g, ' ');
  const a = fitOnly ? { district: '', addr: '', mark: '', lat: null, lng: null } : addrOf(b);
  const f = { first: s('first_name', 'Имя', 60, 1), last: s('last_name', 'Фамилия', 60), ...a };
  const g = { lat: a.lat, lng: a.lng };
  return db.tx(() => {
    const id = uuid(), t = nowIso();
    const lang = i18n.LANGS.includes(b.lang) && b.lang !== 'ru' ? b.lang : '';
    db.run('INSERT INTO clients(id, name, first_name, last_name, phone, district, addr, mark, lat, lng, src, lang, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, [f.first, f.last].filter(Boolean).join(' '), f.first, f.last, fmtPhone(ctx.my.phone), f.district, f.addr, f.mark, g.lat, g.lng, fitOnly ? 'Трекер' : 'Кабинет', lang, t, t);
    dom.bump(); auth.audit(null, 'cabinet_signup', 'client', id, 'ok', { fit: fitOnly });
    return { id };
  });
}

// ================= подписки =================
/** Подписки клиента для кабинета: дни питания, что доставлено, что осталось, ближайшая доставка, оплата. */
function subsOf(cl, c) {
  const T = time.today();
  const rows = db.all('SELECT * FROM subs WHERE client_id = ? AND deleted_at IS NULL ORDER BY start DESC, created_at DESC LIMIT 12', cl.id);
  const marks = new Map();
  if (rows.length) for (const r of db.all(`SELECT date, ref_id, status FROM deliveries WHERE kind = 'ev' AND ref_id IN (${rows.map(() => '?').join(',')})`, ...rows.map((s) => s.id))) marks.set(r.ref_id + '|' + r.date, r.status);
  return rows.map((s) => {
    const ds = dom.eatDaysOf(s, c);
    const cal = ds.map((d) => {
      const E = dom.eveOfSub(s, d, c), m = E ? marks.get(s.id + '|' + E) || '' : '';
      return { d, E, st: m === 'ok' ? 'ok' : m === 'fail' ? 'fail' : (E ? E >= T : d >= T) ? 'wait' : 'past' };
    });
    const first = ds[0] || s.start, last = ds[ds.length - 1] || s.start;
    const wait = cal.filter((x) => x.st === 'wait');
    const nE = wait.length ? wait[0].E : null;
    const status = s.stop_at && s.stop_at <= T ? 'stopped' : last < T ? 'done' : first > T ? 'soon' : 'on';
    return {
      id: s.id, plan: s.plan, name: dom.PLAN_N[s.plan] || s.plan, kcal: c.kcal[s.plan] || null, meals: dom.MEALS_N[s.plan] || 5,
      days: s.days, start: s.start, first, last, trial: !!s.trial, status, stop_at: s.stop_at, sun: !!s.sun,
      ok: cal.filter((x) => x.st === 'ok').length, fail: cal.filter((x) => x.st === 'fail').length, left: wait.length,
      next: nE ? { eve: nE, days: wait.filter((x) => x.E === nE).map((x) => x.d) } : null,
      price: s.price, pay: s.collect > 0 ? 'courier' : s.paid || (s.price <= 0 && s.carry > 0) ? 'paid' : s.price > 0 ? 'debt' : 'free', carry: s.carry || 0, collect: s.collect, method: s.pay_method, src: s.src,
      prev_id: s.prev_id || null, next_id: s.next_id || null, canChange: status !== 'done' && status !== 'stopped' && !s.next_id && require('./change').can(s, c),
      cal: cal.map(({ d, st }) => ({ d, st })),
    };
  });
}

// ================= подбор рациона =================
const GOAL_N = { lose: 'Похудеть', keep: 'Держать вес', gain: 'Набрать массу' };
/* Анкета подбирает рацион только на весь день (с 1.37.0). «Обед и ужин» (Duo) и «Завтрак и перекус» (Morning) из неё убраны —
   их по-прежнему можно купить из списка рационов. Старый ответ из открытой давно страницы (ou / brk) считаем «весь день». */
const MEALS_PREF = ['full'], MEALS_OLD = ['ou', 'brk'];
const kc = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const kgs = (v) => String(Math.round(Math.abs(v) * 10) / 10).replace('.', ',');
/** Рацион под анкету клиента: цель, какие приёмы пищи нужны, а если есть пол, возраст, рост, вес и активность —
    по норме калорий (та же формула, что в карточке клиента у владельца). null — анкета не заполнена. */
function recommend(cl, c) {
  const goal = dom.GOALS.includes(cl.goal) ? cl.goal : null, meals = MEALS_PREF.includes(cl.pref_meals) ? cl.pref_meals : null;
  if (!goal || !meals) return null;
  const sell = (k) => +c.prices[k] > 0 && +c.kcal[k] > 0;
  const n = dom.kcalNorm(cl, c);
  const out = (k, why, x = {}) => ({ k, name: dom.PLAN_N[k], kcal: +c.kcal[k], goal, meals, precise: !!n, target: n ? n.target : null, tdee: n ? n.tdee : null,
    bmi: n ? Math.round(n.bmi * 10) / 10 : null, warn: n ? n.warn : [], how: n ? n.how : [], why, ...x });
  const norm = n ? `Ваша норма — около ${kc(n.target)} ккал в день${n.goal === 'lose' ? ` (на 20% меньше, чем вы тратите, — ~${kc(n.tdee)})` : n.goal === 'gain' ? ` (на 12% больше, чем вы тратите, — ~${kc(n.tdee)})` : ''}.` : '';
  if (!n) {
    const k = [{ lose: 'lite', keep: 'bal', gain: 'max' }[goal], 'bal', ...dom.SALE].find((x) => sell(x) && dom.MEALS_N[x] >= 4);
    if (!k) return null;
    return out(k, `Для цели «${GOAL_N[goal]}» обычно берут «${dom.PLAN_N[k]}» (~${kc(c.kcal[k])} ккал). Укажите пол, возраст, рост, вес и активность — подберём точно по вашей норме.`);
  }
  const b = n.best;
  // норма ниже самого лёгкого рациона (худеем) или выше самого сытного (набираем) — так и пишем
  const edge = n.goal === 'lose' ? b.diff > 50 : n.goal === 'gain' ? b.diff < -50 : false;
  let why = `${norm} «${dom.PLAN_N[b.k]}» — ~${kc(b.kcal)} ккал: ${edge ? (n.goal === 'lose' ? 'самый лёгкий из наших рационов' : 'самый сытный из наших рационов') : n.goal === 'lose' ? 'самый сытный рацион, который не выше нормы' : n.goal === 'gain' ? 'самый лёгкий рацион, который не ниже нормы' : 'ближе всего к норме'}.`;
  const pace = (b.kcal - n.tdee) * 7 / 7700;
  if (n.goal === 'lose' && pace < -0.05) why += ` Если есть только наш рацион — примерно −${kgs(pace)} кг в неделю.`;
  if (n.goal === 'gain' && pace > 0.05) why += ` Примерно +${kgs(pace)} кг в неделю.`;
  if (b.diff < -150 && n.goal !== 'lose') why += ` До нормы не хватает ~${kc(-b.diff)} ккал — добавьте свой перекус.`;
  return out(b.k, why);
}
/** Анкета из кабинета: цель и приёмы пищи обязательно; пол, возраст, рост, вес и активность — вместе или никак. */
function savePrefs(ctx) {
  const cl = profile(ctx.my, ctx.body.cid), b = ctx.body;
  const goal = V.oneOf(b, 'goal', dom.GOALS, { label: 'Цель' });
  const meals = MEALS_OLD.includes(b.meals) ? 'full' : V.oneOf(b, 'meals', MEALS_PREF, { label: 'Приёмы пищи' });
  const has = ['sex', 'age', 'height_cm', 'weight_kg'].some((k) => b[k] !== undefined && b[k] !== null && b[k] !== '');
  let body = null;
  if (has) {
    const sex = V.oneOf(b, 'sex', ['m', 'f'], { label: 'Пол' });
    const age = V.int(b, 'age', { min: 14, max: 100, label: 'Возраст' });
    const height = V.int(b, 'height_cm', { min: 120, max: 230, label: 'Рост' });
    const kg = readKg(b.weight_kg, 'weight_kg', 'Вес, кг', 30, 300);
    if (kg === null) throw err.validation('Вес: обязательное поле', { weight_kg: 'required' });
    const ax = dom.actFrom(b, { sex, age, height, kg });
    body = { sex, birth_year: Number(time.today().slice(0, 4)) - age, height, kg, ...ax };
  }
  return db.tx(() => {
    db.run('UPDATE clients SET goal = ?, pref_meals = ?, updated_at = ? WHERE id = ?', goal, meals, nowIso(), cl.id);
    if (body) {
      db.run('UPDATE clients SET sex = ?, birth_year = ?, height_cm = ?, activity = ?, life = ?, sports = ? WHERE id = ?', body.sex, body.birth_year, body.height, body.activity, body.life, body.sports, cl.id);
      const last = db.get('SELECT kg FROM weights WHERE client_id = ? ORDER BY date DESC LIMIT 1', cl.id);
      if (!last || Math.abs(last.kg - body.kg) >= 0.05) {
        db.run(`INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES (?,?,?,?,1,?)
          ON CONFLICT(client_id, date) DO UPDATE SET kg = excluded.kg, by_client = 1`, uuid(), cl.id, time.today(), body.kg, nowIso());
        dom.syncWeight(cl.id);
      }
    }
    dom.bump(); auth.audit(null, 'cabinet_prefs', 'client', cl.id, 'ok', { goal, meals, body: !!body });
    const fresh = db.get('SELECT * FROM clients WHERE id = ?', cl.id);
    return { ok: true, rec: recommend(fresh, dom.cfg()), hint: body ? require('./planhint').check(cl.id) : null };
  });
}

// ================= покупка =================
function priceOf(c, plan, days, trial) {
  const p = +c.prices[plan] || 0;
  if (trial) return Math.round(p * 2 * (1 - (+c.trialPct || 0) / 100) / 1000) * 1000;
  const d = +(c.disc[String(days)] || 0);
  return Math.round(p * days * (1 - d / 100) / 100) * 100;
}
/** Самый ранний первый день: рабочий день после сегодняшнего. Если его везут сегодня вечером (или везли раньше),
    заказ должен прийти до часа отсечки — кухня готовит на вечер днём. */
function minStart(c, T = time.today(), hh = hourTash()) {
  const before = hh < cab(c).cutoff;
  for (let i = 1; i <= 21; i++) {
    const d = time.addDays(T, i);
    if (!c.workdays.includes(wdOf(d))) continue;
    const E = dom.schedEveOf(d, c);
    if ((E && E > T) || before) return d;
  }
  return time.addDays(T, 1);
}
/** Вечер первой доставки для первого дня d: по графику или сегодня (если по графику он уже прошёл). */
function firstEve(c, d, T = time.today()) { const E = dom.schedEveOf(d, c); return E && E >= T ? E : T; }
function shopOf(cl, c, subs) {
  const T = time.today(), ms = minStart(c);
  const hadTrial = !!db.get('SELECT 1 FROM subs WHERE client_id = ? AND trial = 1 AND deleted_at IS NULL', cl.id);
  // продление: первый день — следующий рабочий после последней действующей подписки
  const live = subs.filter((s) => s.status === 'on' || s.status === 'soon').map((s) => s.last).sort();
  let sug = ms;
  if (live.length) { let d = time.addDays(live[live.length - 1], 1); for (let i = 0; i < 7 && !c.workdays.includes(wdOf(d)); i++) d = time.addDays(d, 1); if (d > sug) sug = d; }
  const starts = [];
  for (let d = ms, i = 0; starts.length < 24 && i < MAX_AHEAD; d = time.addDays(d, 1), i++) if (c.workdays.includes(wdOf(d))) starts.push({ d, eve: firstEve(c, d, T) });
  if (!starts.some((x) => x.d === sug) && sug <= time.addDays(T, MAX_AHEAD)) starts.push({ d: sug, eve: firstEve(c, sug, T) });
  starts.sort((a, b) => a.d.localeCompare(b.d));
  return {
    popular: dom.POPULAR,
    plans: dom.SALE.map((k) => ({ k, name: dom.PLAN_N[k], kcal: c.kcal[k] || null, meals: dom.MEALS_N[k] || 5, day: +c.prices[k] || 0,
      price: Object.fromEntries([...(hadTrial ? [] : [['t', priceOf(c, k, 2, true)]]), ...TERMS.map((d) => [d, priceOf(c, k, d, false)])]) })).filter((p) => p.day > 0),
    terms: [...(hadTrial ? [] : [{ k: 't', days: 2, trial: true, pct: +c.trialPct || 0 }]), ...TERMS.map((d) => ({ k: String(d), days: d, trial: false, pct: +(c.disc[String(d)] || 0) }))],
    starts, start: sug, cutoff: cab(c).cutoff, providers: pay.available(c), credit: cl.credit || 0, currentPlan: subs.length ? subs[0].plan : null, rec: recommend(cl, c),
    sun: subs.length ? !!subs[0].sun : c.workdays.includes(0), // с воскресеньями или без: продление — как в прошлой подписке
  };
}
/** GET /api/my/geo/reverse?lat=&lng= — улица и дом по точке на карте (при регистрации). Не чаще 20 раз за 10 минут на номер:
    адреса даёт OpenStreetMap Nominatim, он разрешает 1 запрос в секунду на весь сайт. */
const geoHits = new Map();
function geoReverse(ctx) {
  const now = time.nowMs(), k = ctx.my.phone, hits = (geoHits.get(k) || []).filter((x) => now - x < 600000);
  if (hits.length >= 20) return { ok: false };
  hits.push(now); geoHits.set(k, hits);
  if (geoHits.size > 2000) geoHits.delete(geoHits.keys().next().value);
  return geo.reverseAt(ctx.query || {});
}
const originOf = (ctx) => ctx.origin || 'https://ritmo-app.uz';
function buy(ctx) {
  const c = dom.cfg();
  if (!cab(c).on) throw err.forbidden('Кабинет клиента пока закрыт');
  const cl = profile(ctx.my, ctx.body.cid);
  const b = ctx.body, T = time.today();
  const plan = V.oneOf(b, 'plan', dom.SALE, { label: 'Рацион' }); // Duo и Morning сняты с продажи (1.57.0)
  if (!(+c.prices[plan] > 0)) throw err.validation('Этот рацион сейчас не продаётся');
  const trial = V.bool(b, 'trial', false);
  const days = trial ? 2 : V.int(b, 'days', { min: 1, max: 60, label: 'Дней питания' });
  if (!trial && !TERMS.includes(days)) throw err.validation('Выберите 6, 12 или 24 дня', { days: 'enum' });
  if (trial && db.get('SELECT 1 FROM subs WHERE client_id = ? AND trial = 1 AND deleted_at IS NULL', cl.id)) throw err.validation('Пробные дни уже были — выберите подписку на 6, 12 или 24 дня');
  const start = V.date(b, 'start', { label: 'Первый день' });
  const sun = V.bool(b, 'sun', c.workdays.includes(0)) ? 1 : 0; // с воскресеньями: еду на воскресенье везём в субботу вечером
  const ms = minStart(c);
  if (start < ms) throw err.validation(`Ближайший первый день — ${dom.dmy(ms)}`, { start: 'min' });
  if (start > time.addDays(T, MAX_AHEAD)) throw err.validation(`Первый день — не позже чем через ${MAX_AHEAD} дней`, { start: 'max' });
  if (!c.workdays.includes(wdOf(start))) throw err.validation('В этот день мы не готовим — выберите другой', { start: 'workday' });
  if (!sun && wdOf(start) === 0) throw err.validation('Вы выбрали питание без воскресений — выберите первым днём другой день', { start: 'sunday' });
  const list = priceOf(c, plan, days, trial);
  if (!(list > 0)) throw err.validation('Цена не задана — позвоните нам');
  // баланс зачитываем в оплату; в минусе — сначала пополнить; хватает — оформляем без оплаты
  if ((cl.credit || 0) < 0) throw err.validation(`На балансе −${fmtSum(-cl.credit)} сум. Сначала пополните баланс в разделе Баланс.`);
  const credit = Math.min(cl.credit || 0, list), amount = list - credit;
  if (amount <= 0) return fromCredit(cl, c, { plan, days, trial, start, credit, sun }, b);
  const provider = V.oneOf(b, 'provider', Object.keys(pay.PROVIDERS), { label: 'Способ оплаты' });
  const P = pay.PROVIDERS[provider];
  if (!P.ready(c)) throw err.validation('Этот способ оплаты пока недоступен');
  const where = String(cl.addr || '').trim() ? null : addrOf(b); // пришёл из трекера без адреса — адрес из формы покупки
  const co = db.tx(() => {
    if (where) { db.run('UPDATE clients SET district = ?, addr = ?, mark = ?, lat = ?, lng = ?, updated_at = ? WHERE id = ?', where.district, where.addr, where.mark, where.lat, where.lng, nowIso(), cl.id); dom.bump(); }
    // прежние неоплаченные заказы клиента больше не нужны (кроме тех, что прямо сейчас в оплате у Payme)
    db.run(`UPDATE checkouts SET status = 'cancelled' WHERE client_id = ? AND status = 'new'
      AND NOT EXISTS (SELECT 1 FROM pay_tx t WHERE t.checkout_id = checkouts.id AND t.state = 1)`, cl.id);
    const id = uuid(), no = 1000 + db.nextCounter('checkout');
    db.run('INSERT INTO checkouts(id, no, client_id, phone, plan, days, trial, start, amount, provider, credit, sun, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, no, cl.id, ctx.my.phone, plan, days, trial ? 1 : 0, start, amount, provider, credit, sun, nowIso());
    return db.get('SELECT * FROM checkouts WHERE id = ?', id);
  });
  if (!P.online) { const r = fulfill(co, provider); return { done: true, no: co.no, credit, due: amount, ...r }; }
  // возврат — без «?» и «=»: Payme разбирает параметры ссылки по «;» и «=»
  return { no: co.no, url: P.url(co, `${originOf(ctx)}/paid/${co.no}`) };
}
/** Баланс покрывает всю подписку — оформляем сразу, без оплаты. */
function fromCredit(cl, c, o, b) {
  const where = String(cl.addr || '').trim() ? null : addrOf(b);
  return db.tx(() => {
    if (where) db.run('UPDATE clients SET district = ?, addr = ?, mark = ?, lat = ?, lng = ?, updated_at = ? WHERE id = ?', where.district, where.addr, where.mark, where.lat, where.lng, nowIso(), cl.id);
    const sid = uuid(), t = nowIso(), fe = dom.firstEveOf({ start: o.start, days: o.days, stop_at: null, sun: o.sun }, c);
    db.run(`INSERT INTO subs(id, client_id, plan, days, start, trial, price, paid, pay_method, collect, carry, note, goal, first_eve, src, sun, created_at, updated_at)
      VALUES (?,?,?,?,?,?,0,0,'баланс',0,?,?,?,?,'cabinet',?,?,?)`, sid, cl.id, o.plan, o.days, o.start, o.trial ? 1 : 0, Math.round(o.credit),
    `Оформлено в кабинете, оплачено с баланса: ${fmtSum(o.credit)} сум`, dom.GOAL_PLAN[o.plan] || '', fe, o.sun ? 1 : 0, t, t);
    require('./balance').add(cl.id, -o.credit, 'buy', `Подписка «${dom.PLAN_N[o.plan]}»`, sid);
    const ds = dom.eatDaysOf({ id: sid, start: o.start, days: o.days, stop_at: null, sun: o.sun }, c), E = fe || dom.schedEveOf(ds[0] || o.start, c) || time.today();
    const n = notices.add(cl.id, { kind: 'paid', ref: sid, title: 'Подписка оформлена', body: `«${dom.PLAN_N[o.plan]}», ${o.days} дн. с ${dom.dmy(ds[0] || o.start)}. Первая доставка — ${dom.dmy(E)} с 19:00 до 22:00. Оплачено с баланса.` });
    if (n) setImmediate(() => notices.deliver(n).catch(() => {}));
    dom.bump(); auth.audit(null, 'sub_create_cabinet', 'sub', sid, 'ok', { credit: o.credit, start: o.start });
    return { done: true, sub_id: sid, start: ds[0] || o.start, eve: E, credit: o.credit, due: 0 };
  });
}
function checkout(ctx) {
  const no = Number(ctx.params.no);
  const co = Number.isSafeInteger(no) ? db.get('SELECT * FROM checkouts WHERE no = ?', no) : null;
  if (!co || co.phone !== ctx.my.phone) throw err.notFound('Заказ не найден');
  const s = co.sub_id ? db.get('SELECT * FROM subs WHERE id = ?', co.sub_id) : null;
  const c = dom.cfg();
  return { no: co.no, kind: co.kind, status: co.status, provider: co.provider, amount: co.amount, plan: co.plan, name: dom.PLAN_N[co.plan], days: co.days, cid: co.client_id,
    start: s ? s.start : co.start, eve: s ? (s.first_eve || dom.schedEveOf(dom.eatDaysOf(s, c)[0] || s.start, c)) : null,
    late: co.kind === 'change' && !!s && s.plan !== co.plan, // пополнение пришло, когда сменить уже не успели — деньги на балансе
    balance: co.kind === 'topup' || co.kind === 'change' ? (db.get('SELECT credit FROM clients WHERE id = ?', co.client_id) || {}).credit || 0 : undefined };
}
/** Оплата прошла: подписка сразу встаёт в график (кухня и курьер видят её), оплата — в деньгах владельца. */
function fulfill(co, providerId) {
  return db.tx(() => {
    const cur = db.get('SELECT * FROM checkouts WHERE id = ?', co.id);
    if (cur.status === 'paid' || cur.status === 'cash') return { sub_id: cur.sub_id, already: true };
    if (cur.kind === 'change') return require('./change').fulfillChange(cur, pay.PROVIDERS[providerId]); // пополнение под смену рациона
    if (cur.kind === 'topup') return require('./balance').fulfillTopup(cur, pay.PROVIDERS[providerId]); // пополнение баланса
    const c = dom.cfg(), P = pay.PROVIDERS[providerId], cl = db.get('SELECT * FROM clients WHERE id = ?', cur.client_id);
    // оплатили позже, чем выбранный первый день успевает, — сдвигаем на ближайший возможный
    const ms = minStart(c), start = cur.start >= ms ? cur.start : ms;
    const sid = uuid(), t = nowIso();
    const fe = dom.firstEveOf({ start, days: cur.days, stop_at: null, sun: cur.sun }, c);
    const note = (P.online ? `Оплачено в кабинете через ${P.name}, заказ №${cur.no}` : `Оформлено в кабинете, заказ №${cur.no}: оплата курьеру`) + (cur.credit ? `. Зачтено с баланса ${fmtSum(cur.credit)} сум` : '');
    if (cur.credit) require('./balance').add(cl.id, -cur.credit, 'buy', `Подписка «${dom.PLAN_N[cur.plan]}», заказ №${cur.no}`, String(cur.no));
    db.run(`INSERT INTO subs(id, client_id, plan, days, start, trial, price, paid, pay_method, collect, carry, note, goal, first_eve, src, sun, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'cabinet',?,?,?)`,
    sid, cl.id, cur.plan, cur.days, start, cur.trial, cur.amount, P.online ? 1 : 0, P.method, P.online ? 0 : cur.amount, cur.credit || 0, note, dom.GOAL_PLAN[cur.plan] || '', fe, cur.sun ? 1 : 0, t, t);
    if (P.online) db.run("INSERT INTO payments(id, date, amount, method, kind, ref_id, who, staff_id, created_at) VALUES (?,?,?,?,'sub',?,?,NULL,?)", uuid(), time.today(), cur.amount, P.method, sid, cl.name, t);
    db.run('UPDATE checkouts SET status = ?, paid_at = ?, sub_id = ?, provider = ?, start = ? WHERE id = ?', P.online ? 'paid' : 'cash', t, sid, providerId, start, cur.id);
    dom.bump(); auth.audit(null, 'sub_create_cabinet', 'sub', sid, 'ok', { no: cur.no, provider: providerId, amount: cur.amount, start, first_eve: fe });
    const ds = dom.eatDaysOf({ id: sid, start, days: cur.days, stop_at: null, sun: cur.sun }, c);
    const E = fe || dom.schedEveOf(ds[0] || start, c) || time.today();
    const n = notices.add(cl.id, { kind: 'paid', ref: String(cur.no), title: P.online ? 'Оплата получена, подписка оформлена' : 'Подписка оформлена',
      body: `«${dom.PLAN_N[cur.plan]}», ${cur.days} дн. с ${dom.dmy(ds[0] || start)}. Первая доставка — ${dom.dmy(E)} с 19:00 до 22:00.${P.online ? '' : ` Курьеру — ${fmtSum(cur.amount)} сум.`}` });
    if (n) setImmediate(() => notices.deliver(n).catch(() => {}));
    return { sub_id: sid, start, eve: E };
  });
}
/** Возврат денег (Payme отменил проведённую оплату): оплату снимаем, подписку оставляем — решает владелец. */
function refund(co, reason) {
  if (!co) return;
  const t = nowIso();
  if (co.kind === 'change' || co.kind === 'topup') {
    if (co.status !== 'paid') return;
    // вернули пополнение: снимаем его с баланса (рацион, если уже сменили, остаётся — решает владелец)
    require('./balance').refundTopup(co, reason);
    db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,NULL,?)', uuid(), co.client_id, time.today(),
      `${reason}: пополнение баланса, заказ №${co.no}, ${fmtSum(co.amount)} сум — снято с баланса.`, t);
    auth.audit(null, 'balance_refund', 'client', co.client_id, 'ok', { no: co.no, reason });
    return;
  }
  if (!co.sub_id) return;
  db.run("UPDATE payments SET cancelled_at = ?, cancel_reason = ? WHERE kind = 'sub' AND ref_id = ? AND cancelled_at IS NULL", t, reason, co.sub_id);
  db.run('UPDATE subs SET paid = 0, updated_at = ? WHERE id = ?', t, co.sub_id);
  db.run("UPDATE checkouts SET status = 'cancelled' WHERE id = ?", co.id);
  db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,NULL,?)', uuid(), co.client_id, time.today(),
    `${reason}: заказ №${co.no}, ${fmtSum(co.amount)} сум. Подписка осталась в графике — остановите её, если клиент отказался.`, t);
  dom.bump(); auth.audit(null, 'sub_refund', 'sub', co.sub_id, 'ok', { no: co.no, reason });
}
const fmtSum = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
pay.use({ fulfill, refund });

// ================= вес =================
function readKg(raw, key, label, min, max) {
  if (raw === undefined || raw === null || raw === '') return null;
  const v = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d{2,3}([.,]\d{1,2})?\s*$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
  if (!Number.isFinite(v) || v < min || v > max) throw err.validation(`${label}: от ${min} до ${max}`, { [key]: 'range' });
  return Math.round(v * 10) / 10;
}
function addWeight(ctx) {
  const cl = profile(ctx.my, ctx.body.cid), T = time.today();
  const kg = readKg(ctx.body.kg, 'kg', 'Вес, кг', 30, 300);
  if (kg === null) throw err.validation('Введите вес', { kg: 'required' });
  const waist = readKg(ctx.body.waist_cm, 'waist_cm', 'Талия, см', 40, 200);
  const date = V.date(ctx.body, 'date', { label: 'Дата', required: false }) || T;
  if (date > T || date < time.addDays(T, -90)) throw err.validation('Дата — за последние 90 дней', { date: 'range' });
  return db.tx(() => {
    db.run(`INSERT INTO weights(id, client_id, date, kg, waist_cm, by_client, created_at) VALUES (?,?,?,?,?,1,?)
      ON CONFLICT(client_id, date) DO UPDATE SET kg = excluded.kg, waist_cm = excluded.waist_cm, by_client = 1`, uuid(), cl.id, date, kg, waist, nowIso());
    dom.syncWeight(cl.id); dom.bump();
    return { ok: true, hint: require('./planhint').check(cl.id) }; // вес изменился так, что рацион уже не по норме — совет
  });
}
function delWeight(ctx) {
  const cl = profile(ctx.my, ctx.body.cid);
  const id = V.id(ctx.body, 'id', { label: 'Запись' });
  return db.tx(() => {
    const r = db.run('DELETE FROM weights WHERE id = ? AND client_id = ? AND by_client = 1', id, cl.id);
    if (!r.changes) throw err.notFound('Запись не найдена или её внёс менеджер');
    dom.syncWeight(cl.id); dom.bump();
    return { ok: true };
  });
}

// ================= уведомления и push =================
function readNotices(ctx) {
  const cl = profile(ctx.my, ctx.body.cid);
  db.run('UPDATE notices SET read_at = ? WHERE client_id = ? AND read_at IS NULL', nowIso(), cl.id);
  return { ok: true };
}
function pushOn(ctx) {
  const s = ctx.body.sub || {};
  const k = s.keys || {};
  if (typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || !push.allowedEndpoint(s.endpoint)) throw err.validation('Этот браузер не поддерживает уведомления');
  if (!push.validKeys(k.p256dh, k.auth)) throw err.validation('Неверные ключи уведомлений');
  const ua = typeof ctx.body.ua === 'string' ? ctx.body.ua.slice(0, 160) : '';
  return db.tx(() => {
    db.run(`INSERT INTO push_subs(id, phone, endpoint, p256dh, auth, ua, created_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET phone = excluded.phone, p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua, fails = 0`,
    uuid(), ctx.my.phone, s.endpoint, k.p256dh, k.auth, ua, nowIso());
    // не больше 10 телефонов и браузеров на номер — старые уходят
    const extra = db.all('SELECT id FROM push_subs WHERE phone = ? ORDER BY created_at DESC LIMIT -1 OFFSET 10', ctx.my.phone);
    for (const x of extra) db.run('DELETE FROM push_subs WHERE id = ?', x.id);
    return { ok: true, n: db.get('SELECT count(*) AS n FROM push_subs WHERE phone = ?', ctx.my.phone).n };
  });
}
function pushOff(ctx) {
  const ep = typeof ctx.body.endpoint === 'string' ? ctx.body.endpoint : '';
  db.run('DELETE FROM push_subs WHERE endpoint = ? AND phone = ?', ep, ctx.my.phone);
  return { ok: true };
}
/** Проверочное уведомление. Пришла подписка этого телефона — сначала запоминаем её (вдруг сервер её потерял) и шлём только на него. */
async function pushTest(ctx) {
  const s = ctx.body && ctx.body.sub;
  if (s && typeof s === 'object') pushOn(ctx);
  const r = await notices.pushTo(ctx.my.phone, { title: 'Ritmo', body: 'Уведомления включены: здесь будут новости о доставке и подписке.', url: '/', tag: 'test-' + Date.now() },
    s && typeof s.endpoint === 'string' ? { endpoint: s.endpoint } : {});
  return r;
}

// ================= всё для экрана кабинета =================
function me(ctx) {
  const c = dom.cfg(), list = profiles(ctx.my.phone);
  const base = {
    phone: fmtPhone(ctx.my.phone), brand: c.brand, contact: dom.smsPhone(c), today: time.today(), now: nowIso(),
    profiles: list.map((x) => ({ id: x.id, name: x.name })), signup: cab(c).signup, smsTest: sms.mode() === 'test',
    push: { key: push.publicKey(), n: db.get('SELECT count(*) AS n FROM push_subs WHERE phone = ?', ctx.my.phone).n },
    erase: list.map((x) => x.erase_req_at).filter(Boolean).sort()[0] || null, // клиент попросил удалить данные
  };
  if (!list.length) return { ...base, cid: null };
  const cid = typeof ctx.query.cid === 'string' && list.some((x) => x.id === ctx.query.cid) ? ctx.query.cid : list[0].id;
  const cl = list.find((x) => x.id === cid);
  const subs = subsOf(cl, c);
  const ns = db.all('SELECT id, kind, title, body, created_at, read_at FROM notices WHERE client_id = ? ORDER BY created_at DESC LIMIT 40', cl.id);
  return {
    ...base, cid,
    client: { id: cl.id, name: cl.name, first_name: cl.first_name || cl.name, last_name: cl.last_name || '', phone: cl.phone, district: cl.district, addr: cl.addr, mark: cl.mark, excl: cl.excl,
      sex: cl.sex, age: cl.birth_year ? Number(time.today().slice(0, 4)) - cl.birth_year : null, height_cm: cl.height_cm, weight_kg: cl.weight_kg, activity: cl.activity, life: cl.life || '', sports: require('../public/activity.js').clean(cl.sports), goal: cl.goal, pref_meals: cl.pref_meals || '', fit_at: cl.fit_at || null, fit_remind: !!cl.fit_remind, credit: cl.credit || 0 },
    subs,
    weights: db.all('SELECT id, date, kg, waist_cm, by_client FROM weights WHERE client_id = ? ORDER BY date', cl.id).map((w) => ({ ...w, by_client: !!w.by_client })),
    notices: ns.map((n) => ({ ...n, read: !!n.read_at })), unread: db.get('SELECT count(*) AS n FROM notices WHERE client_id = ? AND read_at IS NULL', cl.id).n,
    shop: shopOf(cl, c, subs), balance: require('./balance').state(cl, c),
    planHint: require('./planhint').of(cl, c), // рацион под новый вес
  };
}

// ================= напоминания по расписанию =================
/** Что пора записать в кабинет (и отправить push) сейчас, в час hh по Ташкенту. Часы — те же, что у SMS. */
function due(c, T, hh) {
  const S = c.sms, out = [];
  const cls = new Map(db.all('SELECT * FROM clients WHERE deleted_at IS NULL AND demo = 0').map((x) => [x.id, x]));
  const subs = db.all('SELECT * FROM subs WHERE deleted_at IS NULL AND demo = 0 AND start >= ?', time.addDays(T, -120)).filter((s) => cls.has(s.client_id));
  const nm = (s) => dom.PLAN_N[s.plan] || '';
  if (hh >= S.delivery.hour) for (const s of subs) {
    const ds = dom.eatDaysOf(s, c).filter((d) => dom.eveOfSub(s, d, c) === T); if (!ds.length) continue;
    out.push({ client_id: s.client_id, kind: 'delivery', ref: `${s.id}|${T}`, title: 'Сегодня привезём питание', body: `С 19:00 до 22:00 — «${nm(s)}» на ${dom.daysTxt(ds)}.` });
  }
  if (hh >= S.renew.hour) for (const s of subs) {
    if (s.trial) continue;
    const ds = dom.eatDaysOf(s, c); if (!ds.length) continue;
    const left = ds.filter((d) => d > T).length;
    if (left !== S.renew.days) continue;
    if (subs.some((x) => x.client_id === s.client_id && x.id !== s.id && x.start > s.start)) continue;
    if (db.get("SELECT 1 FROM reminders WHERE kind = 'skip' AND ref_id = ?", s.id)) continue;
    out.push({ client_id: s.client_id, kind: 'renew', ref: s.id, title: `Подписка заканчивается ${dom.dmy(ds[ds.length - 1])}`, body: `Осталось ${left} ${left === 1 ? 'день' : left < 5 ? 'дня' : 'дней'} питания «${nm(s)}». Продлить можно здесь, в разделе «Купить».` });
  }
  const since = new Date(time.nowMs() - 86400000).toISOString();
  for (const s of subs) {
    if (s.created_at < since || s.src === 'cabinet') continue;
    const ds = dom.eatDaysOf(s, c); if (!ds.length || ds[0] < T) continue;
    const E = dom.eveOfSub(s, ds[0], c) || ds[0];
    out.push({ client_id: s.client_id, kind: 'sub', ref: s.id, title: 'Подписка оформлена', body: `«${nm(s)}», ${s.days} дн. с ${dom.dmy(ds[0])}. Первая доставка — ${dom.dmy(E)} с 19:00 до 22:00.` });
  }
  return out;
}
let busy = false;
/** Раз в минуту из планировщика: с 8:00 до 22:00 по Ташкенту. hour — для тестов. */
async function tick(opts = {}) {
  const c = dom.cfg();
  if (!cab(c).on || busy) return 0;
  const hh = opts.hour ?? hourTash();
  if (hh < 8 || hh >= 22) return 0;
  busy = true; let n = 0;
  try {
    for (const x of due(c, time.today(), hh)) { const row = notices.add(x.client_id, x); if (row) { n++; await notices.deliver(row); } }
    n += await require('./fit').tick(c, time.today(), hh); // трекер: обед, вечер, итоги недели
  } finally { busy = false; }
  return n;
}

// ================= для владельца =================
function ownerStatus(ctx) {
  dom.owner(ctx.me);
  const c = dom.cfg();
  const phones = new Set(db.all('SELECT DISTINCT phone FROM client_sessions').map((r) => r.phone));
  const pushPhones = new Set(db.all('SELECT DISTINCT phone FROM push_subs').map((r) => r.phone));
  const cls = db.all('SELECT phone FROM clients WHERE deleted_at IS NULL AND demo = 0').map((x) => sms.normPhone(x.phone)).filter(Boolean);
  const recent = db.all(`SELECT k.no, k.status, k.provider, k.amount, k.plan, k.days, k.start, k.created_at, k.paid_at, c.name FROM checkouts k
    LEFT JOIN clients c ON c.id = k.client_id ORDER BY k.created_at DESC LIMIT 20`);
  return {
    url: `${originOf(ctx)}/`, cfg: cab(c), pay: pay.status(c, originOf(ctx)), sms: sms.mode(),
    users: cls.filter((p) => phones.has(p)).length, push: cls.filter((p) => pushPhones.has(p)).length,
    checkouts: recent.map((r) => ({ ...r, name: r.name || '', plan: dom.PLAN_N[r.plan] || r.plan })),
  };
}

module.exports = {
  geoReverse,
  COOKIE, authenticate, cookieHeader, clearCookieHeader, requestCode, login, logout, setLang, register, me, buy, checkout, fulfill, refund,
  addWeight, delWeight, savePrefs, recommend, readNotices, pushOn, pushOff, pushTest, tick, due, minStart, priceOf, ownerStatus, subsOf,
  profile, profiles, readKg, cab,
};
