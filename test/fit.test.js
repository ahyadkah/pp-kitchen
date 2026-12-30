'use strict';
// Фитнес-трекер: знакомство и нормы, дневник еды (база, этикетка, рацион Ritmo), тело, тренировки и прогрессия,
// напоминания и итоги недели, регистрация «только трекер» и покупка без адреса, список и предложение для владельца.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.PP_SETUP_TOKEN = 'test-setup-code-123';
process.env.PP_SCRYPT_N = '1024';
process.env.PP_QUIET = '1';
for (const k of ['PP_SMS_EMAIL', 'PP_SMS_PASSWORD', 'PP_PAYME_ID', 'PP_PAYME_KEY', 'PP_CLICK_SERVICE_ID', 'PP_CLICK_MERCHANT_ID', 'PP_CLICK_SECRET', 'PP_CANONICAL_HOST']) delete process.env[k];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-fit-'));
const app = require('../server/app');
const db = require('../server/db');
const time = require('../server/time');
const dom = require('../server/domain');
const fit = require('../server/fit');
const FIT = require('../public/fitdata.js');
const FIG = require('../public/exfig.js');
const GUIDE = require('../public/exguide.js').G;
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
  db.run('DELETE FROM client_codes WHERE phone = ?', '998' + phone.replace(/\D/g, '').slice(-9));
  assert.equal((await a('POST', '/api/my/code', { phone })).status, 200);
  const ok = await a('POST', '/api/my/login', { phone, code: lastCode('998' + phone.replace(/\D/g, '').slice(-9)) });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
}

before(async () => {
  time.setTestNow('2027-02-03T05:00:00Z'); // среда, 10:00 по Ташкенту
  app.init({ dbFile: path.join(dir, 'pp.db'), log: () => {} });
  server = app.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); time.setTestNow(null); });

const owner = agent(), nig = agent(), fitter = agent();
let nigId; let fitId;

test('подготовка: владелец, клиент Ritmo с подпиской Balance', async () => {
  assert.equal((await owner('POST', '/api/setup', { setup_code: 'test-setup-code-123', name: 'Ахяд', phone: '+998 90 111 22 33', password: 'password1' })).status, 200);
  nigId = (await owner('POST', '/api/clients', { first_name: 'Нигора', last_name: 'Каримова', phone: '+998 90 555 66 77', addr: 'ул. Навои, 1' })).body.id;
  assert.equal((await owner('POST', '/api/subs', { client_id: nigId, plan: 'bal', days: 12, start: '2027-02-01', price: 990000, pay: 'now', method: 'наличные' })).status, 200);
  await signIn(nig, '+998 90 555 66 77');
});

test('регистрация «только трекер»: без адреса, источник «Трекер»', async () => {
  await signIn(fitter, '+998 93 777 88 99');
  assert.equal((await fitter('POST', '/api/my/register', { first_name: 'Азиз' })).status, 400); // без mode адрес обязателен
  const r = await fitter('POST', '/api/my/register', { first_name: 'Азиз', mode: 'fit' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  fitId = r.body.id;
  const c = db.get('SELECT * FROM clients WHERE id = ?', fitId);
  assert.equal(c.src, 'Трекер');
  assert.equal(c.addr, '');
  const st = (await fitter('GET', '/api/my/fit')).body;
  assert.equal(st.profile.done, false);
  assert.equal(st.norm, null);
  assert.equal(st.sub, false);
});

test('знакомство: норма по Миффлину — Сан Жеору, белок 1,8–2 г на кг желаемого веса, активность по шагам и тренировкам', async () => {
  assert.equal((await fitter('POST', '/api/my/fit/profile', { sex: 'm', age: 30, height_cm: 180 })).status, 400);
  const r = await fitter('POST', '/api/my/fit/profile', { sex: 'm', age: 30, height_cm: 180, weight_kg: '90', goal: 'lose', target_kg: '80', steps: '5to8', train_week: '3-4',
    waist: '96', chest: '104', hip: '60', biceps: '36', usual_food: 'плов, лагман, чай с сахаром', allergy: 'орехи' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // обмен 10×90 + 6,25×180 − 5×30 + 5 = 1880; × 1,55 (5–8 тыс. шагов и 3–4 тренировки) = 2914 → 2910; −20% → 2330
  assert.equal(r.body.norm.bmr, 1880);
  assert.equal(r.body.norm.tdee, 2910);
  assert.equal(r.body.norm.kcal, 2330);
  assert.deepEqual(r.body.norm.protein, [144, 160]);
  assert.match(r.body.norm.why.join(' '), /1 880 ккал × активность 1,55 = 2 910 ккал/);
  assert.match(r.body.norm.why.join(' '), /Белок 144–160 г: 1,8–2 г на кг желаемого веса \(80 кг\)/);
  const c = db.get('SELECT * FROM clients WHERE id = ?', fitId);
  assert.equal(c.activity, 'mid');
  assert.equal(c.weight_kg, 90);
  assert.ok(c.fit_at);
  const st = (await fitter('GET', '/api/my/fit')).body;
  assert.equal(st.profile.done, true);
  assert.equal(st.body[0].waist, 96);
  assert.equal(st.weights[0].kg, 90);
  // мужчина: не ниже 1600 ккал; та же нижняя граница — в подборе рациона
  assert.equal(dom.bodyNorm({ sex: 'm', birth_year: 1997, height_cm: 160, weight_kg: 55, activity: 'min', goal: 'lose' }).target, 1600);
});

test('дни тренировок: из анкеты и отдельно; проверка; без тренировок — дней нет', async () => {
  const base = { sex: 'm', age: 30, height_cm: 180, weight_kg: '90', goal: 'lose', target_kg: '80', steps: '5to8', train_week: '3-4' };
  let r = await fitter('POST', '/api/my/fit/profile', { ...base, train_days: '6,2,4,2' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let st = (await fitter('GET', '/api/my/fit')).body;
  assert.deepEqual(st.profile.train_days, [2, 4, 6]); // по порядку, без повторов
  // анкета без поля дней — дни не трогаем
  assert.equal((await fitter('POST', '/api/my/fit/profile', { ...base })).status, 200);
  assert.deepEqual((await fitter('GET', '/api/my/fit')).body.profile.train_days, [2, 4, 6]);
  // отдельно с главной
  r = await fitter('POST', '/api/my/fit/days', { train_days: [1, 3, 5] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.train_days, [1, 3, 5]);
  assert.equal((await fitter('POST', '/api/my/fit/days', { train_days: '1,2,3,4,5,6,7' })).status, 400); // нужен день отдыха
  assert.equal((await fitter('POST', '/api/my/fit/days', { train_days: '8' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/days', { train_days: '' })).status, 400);
  assert.deepEqual((await fitter('GET', '/api/my/fit')).body.profile.train_days, [1, 3, 5]);
  // «не тренируюсь» — дни очищаются
  assert.equal((await fitter('POST', '/api/my/fit/profile', { ...base, train_week: '0', train_days: '1,3' })).status, 200);
  st = (await fitter('GET', '/api/my/fit')).body;
  assert.deepEqual(st.profile.train_days, []);
  // вернуть как было для следующих проверок
  assert.equal((await fitter('POST', '/api/my/fit/profile', { ...base, waist: '96', chest: '104', hip: '60', biceps: '36', usual_food: 'плов, лагман, чай с сахаром', allergy: 'орехи' })).status, 200);
  assert.equal(st.profile.name, 'Азиз');
});

test('программа: дни по числу тренировок, место и ограничения, время, без повторов в дне', () => {
  const ids = (d) => d.ex.map((x) => x.id);
  const gym = FIT.program({ level: 'mid', goal: 'muscle', place: 'gym', minutes: 60, limits: [] }, 3);
  assert.deepEqual(gym.days.map((d) => d.key), ['FA', 'FB', 'FC']);
  assert.ok(gym.days.every((d) => d.ex.length === 6 && new Set(ids(d)).size === d.ex.length));
  assert.equal(gym.days[0].ex[0].ex, 'Приседания со штангой');
  assert.deepEqual([gym.days[0].ex[0].sets, gym.days[0].ex[0].lo, gym.days[0].ex[0].hi], [3, 6, 10]);
  assert.deepEqual(FIT.program({ level: 'mid', goal: 'tone', place: 'gym', minutes: 60 }, 4).days.map((d) => d.key), ['UA', 'LA', 'UB', 'LB']);
  assert.deepEqual(FIT.program({ level: 'mid', goal: 'tone', place: 'gym', minutes: 60 }, 6).days.map((d) => d.key), ['PU', 'PL', 'LG', 'PU2', 'PL2', 'LG2']);
  // дома без инвентаря — только упражнения со своим весом; при больных коленях — без приседаний и выпадов
  const bw = FIT.program({ level: 'new', goal: 'fat', place: 'bw', minutes: 45, limits: ['k'] }, 3);
  for (const d of bw.days) for (const x of d.ex) { const e = FIT.EX_ID.get(x.id); assert.equal(e.eq, 'bw', x.ex); assert.ok(!e.avoid.includes('k'), x.ex); }
  assert.ok(bw.days.every((d) => d.ex.length <= 5));
  assert.equal(bw.days[0].ex.find((x) => x.id.includes('push')).id, 'knee_push'); // новичку дома — отжимания с колен
  // гантели, больная спина и плечи — ни одного упражнения с нагрузкой на них
  const db = FIT.program({ level: 'pro', goal: 'muscle', place: 'db', minutes: 90, limits: ['b', 's'] }, 4);
  for (const d of db.days) for (const x of d.ex) { const e = FIT.EX_ID.get(x.id); assert.ok(['db', 'bw'].includes(e.eq), x.ex); assert.ok(!/[bs]/.test(e.avoid), x.ex); }
  assert.equal(db.days[0].ex[0].sets, 4); // опытному — 4 подхода на главных
  // новичку в зале — без становой, первым — тренажёр или гантели вместо штанги
  const nw = FIT.program({ level: 'new', goal: 'fat', place: 'gym', minutes: 30, limits: [] }, 3);
  assert.ok(nw.days.every((d) => d.ex.length === 4 && !ids(d).includes('deadlift')));
  assert.equal(nw.days[0].ex[0].id, 'legpress');
  assert.ok(nw.tips.length >= 2);
  // цель «двойной прогрессии» по диапазону из программы
  assert.deepEqual(FIT.nextTarget('Жим штанги лёжа', [{ kg: 60, reps: 12 }], [8, 12]), { kg: 62.5, reps: 8, up: true });
  assert.deepEqual(FIT.nextTarget('Жим штанги лёжа', [{ kg: 60, reps: 10 }], [8, 12]), { kg: 60, reps: 11 });
});

test('программа: опросник сохраняется, дни и число тренировок в неделю обновляются; тренировка помнит день программы', async () => {
  const st0 = (await fitter('GET', '/api/my/fit')).body;
  assert.equal(st0.profile.program, null);
  assert.equal((await fitter('POST', '/api/my/fit/program', { level: 'mid', goal: 'muscle', place: 'gym', minutes: 60, train_days: '' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/program', { level: 'mid', goal: 'muscle', place: 'moon', minutes: 60, train_days: '1,3' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/program', { level: 'mid', goal: 'muscle', place: 'gym', minutes: 60, limits: 'x', train_days: '1,3' })).status, 400);
  const r = await fitter('POST', '/api/my/fit/program', { level: 'new', goal: 'fat', place: 'db', minutes: 50, limits: 'k,b', train_days: '1,3,5,6' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.program.minutes, 45); // ближайшее из 30/45/60/90
  assert.deepEqual(r.body.train_days, [1, 3, 5, 6]);
  assert.deepEqual(r.body.plan.days.map((d) => d.key), ['UA', 'LA', 'UB', 'LB']);
  const st = (await fitter('GET', '/api/my/fit')).body;
  assert.deepEqual(st.profile.program.limits, ['k', 'b']);
  assert.equal(st.profile.train_week, '3-4');
  assert.equal(db.get('SELECT activity FROM clients WHERE id = ?', fitId).activity, FIT.actOf('5to8', '3-4'));
  // тренировка по плану
  assert.equal((await fitter('POST', '/api/my/fit/workout', { plan_day: 'bad day' })).status, 400);
  const w = (await fitter('POST', '/api/my/fit/workout', { plan_day: 'LA' })).body.workout;
  assert.equal(w.plan_day, 'LA');
  const st2 = (await fitter('GET', '/api/my/fit')).body;
  assert.equal(st2.live.plan_day, 'LA');
  assert.equal((await fitter('POST', '/api/my/fit/workout/delete', { workout_id: w.id })).status, 200);
  // сбросить программу
  assert.equal((await fitter('POST', '/api/my/fit/program', { reset: true })).status, 200);
  assert.equal((await fitter('GET', '/api/my/fit')).body.profile.program, null);
});

test('справочник: у каждого упражнения есть рисунок, мышцы и техника на трёх языках', () => {
  for (const x of FIT.EXERCISES) {
    const g = GUIDE[x.id];
    assert.ok(g, `нет описания: ${x.ru}`);
    assert.ok(g.m.length >= 1 && [...g.m, ...g.s].every((k) => FIG.MUS[k]), `мышцы: ${x.ru}`);
    for (const l of ['ru', 'uz', 'en']) {
      const [what, steps, errs] = g[l];
      assert.ok(what.length > 20 && steps.length >= 3 && errs.length >= 2, `${x.ru}: ${l}`);
      assert.equal(steps.length, g.ru[1].length, `${x.ru}: шагов на ${l}`);
      assert.equal(errs.length, g.ru[2].length, `${x.ru}: ошибок на ${l}`);
    }
    assert.ok(!/[А-Яа-яЁё]/.test(JSON.stringify([g.uz, g.en])), `${x.ru}: кириллица в переводе`);
    const svg = FIG.figure(x.id);
    assert.match(svg, /^<svg class="xfig"/, x.ru);
    assert.match(svg, /<animate /, `${x.ru}: без движения`);
  }
  assert.equal(FIG.figure('nope'), null);
  const map = FIG.bodymap(['chest'], ['triceps']);
  assert.equal((map.match(/class="bm-p"/g) || []).length, 1);
  assert.equal((map.match(/class="bm-2"/g) || []).length, 1);
});

test('свои напоминания: расписание, «принял», push в нужное время один раз', async () => {
  const rems = require('../server/rems');
  const T = time.today();
  assert.equal((await fitter('POST', '/api/my/fit/rem', { name: '', times: '09:00' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/rem', { name: 'Витамин D', times: '25:00' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/rem', { name: 'Витамин D', times: '09:00', freq: 'week' })).status, 400); // без дней недели
  assert.equal((await fitter('POST', '/api/my/fit/rem', { name: 'Витамин D', times: '09:00', start: T, end: time.addDays(T, -1) })).status, 400);
  const a = (await fitter('POST', '/api/my/fit/rem', { name: 'Омега-3', dose: '2 капсулы', times: '20:00,08:00,08:00' })).body.rem;
  assert.deepEqual(a.times, ['08:00', '20:00']);
  // через день — от даты начала
  const b = (await fitter('POST', '/api/my/fit/rem', { name: 'Магний', times: '22:00', freq: 'alt', start: time.addDays(T, -1) })).body.rem;
  // по дням недели: сегодня (среда) и пятница
  const c = (await fitter('POST', '/api/my/fit/rem', { name: 'Протеин', dose: '30 г', times: '11:00', freq: 'week', wdays: '3,5' })).body.rem;
  assert.deepEqual(c.wdays, [3, 5]);
  let st = (await fitter('GET', '/api/my/fit')).body;
  assert.equal(st.rems.length, 3);
  assert.deepEqual(st.remDay.map((x) => `${x.time} ${x.name}`), ['08:00 Омега-3', '11:00 Протеин', '20:00 Омега-3']); // магний — завтра
  assert.ok(rems.dueOn({ start_date: T, end_date: null, freq: 'alt', wdays: '' }, time.addDays(T, 2)));
  assert.ok(!rems.dueOn({ start_date: T, end_date: null, freq: 'wd', wdays: '' }, time.addDays(T, 3))); // суббота
  // принял и отменил
  let r = await fitter('POST', '/api/my/fit/rem/take', { id: a.id, time: '08:00' });
  assert.equal(r.status, 200);
  assert.equal(r.body.day.find((x) => x.time === '08:00').taken, true);
  assert.equal((await fitter('POST', '/api/my/fit/rem/take', { id: a.id, time: '09:30' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/rem/take', { id: b.id, time: '22:00' })).status, 400); // сегодня не по расписанию
  // push: напоминание создано в 10:00 по Ташкенту — за прошедшее 08:00 push не шлём (сразу отмечено); в 11:10 — протеин
  const sent = () => db.all("SELECT rem_id, time FROM fit_rem_marks WHERE sent_at IS NOT NULL AND date = ?", T).map((x) => x.time).sort();
  time.setTestNow(T + 'T06:10:00Z'); // 11:10
  await rems.tick();
  assert.deepEqual(sent(), ['08:00', '11:00']);
  await rems.tick(); // второй раз не шлём
  assert.equal(db.get("SELECT count(*) AS n FROM fit_rem_marks WHERE time = '11:00'").n, 1);
  time.setTestNow(T + 'T15:45:00Z'); // 20:45 — больше 30 минут после 20:00, уже не шлём
  await rems.tick();
  assert.deepEqual(sent(), ['08:00', '11:00']);
  time.setTestNow('2027-02-03T05:00:00Z');
  // чужое не удалить, своё — удаляется вместе с отметками
  assert.equal((await nig('POST', '/api/my/fit/rem/delete', { id: a.id })).status, 404);
  for (const x of [a, b, c]) assert.equal((await fitter('POST', '/api/my/fit/rem/delete', { id: x.id })).status, 200);
  assert.equal(db.get('SELECT count(*) AS n FROM fit_rem_marks').n, 0);
});

test('звуки: семь коротких сигналов, включены по умолчанию; эффекты без браузера ничего не делают', () => {
  require('../public/sound.js');
  const S = globalThis.RtSound;
  assert.deepEqual(S.NAMES.sort(), ['add', 'done', 'pay', 'protein', 'rest', 'set', 'take']);
  assert.equal(S.on, true);
  assert.equal(S.play('set'), false); // в Node нет Web Audio — тихо ничего не делаем
  assert.equal(S.play('nope'), false);
  require('../public/fx.js');
  assert.equal(typeof globalThis.RtFx.celebrate, 'function');
  assert.doesNotThrow(() => globalThis.RtFx.burst(10, 10)); // в Node нет страницы — тихо ничего не делаем
});

test('активность по шагам и тренировкам', () => {
  assert.equal(FIT.actOf('lt5', '0'), 'min');
  assert.equal(FIT.actOf('8to12', '1-2'), 'mid');
  assert.equal(FIT.actOf('gt12', '5+'), 'max');
  assert.equal(FIT.actOf('5to8', '0'), 'low');
});

let oshId;
test('еда из базы: КБЖУ считает сервер; итог дня; поправка граммов; удаление', async () => {
  const r = await fitter('POST', '/api/my/fit/food', { meal: 'Обед', food_id: 'osh', grams: '350', src: 'scale' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  oshId = r.body.entry.id;
  assert.deepEqual([r.body.entry.kcal, r.body.entry.p, r.body.entry.f, r.body.entry.c, r.body.entry.src], [805, 21.7, 42, 85.8, 'scale']);
  assert.equal(r.body.day.kcal, 805);
  const e = await fitter('POST', '/api/my/fit/food/edit', { id: oshId, grams: '300' });
  assert.equal(e.status, 200, JSON.stringify(e.body));
  assert.equal(e.body.day.kcal, 690);
  assert.equal((await fitter('POST', '/api/my/fit/food', { meal: 'Обед', food_id: 'nope', grams: 100 })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/food', { meal: 'Обед', food_id: 'osh' })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/food', { meal: 'Обед', food_id: 'osh', grams: 100, date: '2027-02-04' })).status, 400); // завтра — нельзя
  assert.equal((await fitter('POST', '/api/my/fit/food', { meal: 'Ночь', food_id: 'osh', grams: 100 })).status, 400);
});

test('еда по этикетке (на 100 г × граммы), из меню кафе и на глаз', async () => {
  const a = await fitter('POST', '/api/my/fit/food', { meal: 'Перекус', name: 'Йогурт греческий', per100: true, kcal: '70', p: '5', f: '2', c: '8', grams: '150', src: 'label' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual([a.body.entry.kcal, a.body.entry.p, a.body.entry.f, a.body.entry.c], [105, 7.5, 3, 12]);
  const b = await fitter('POST', '/api/my/fit/food', { meal: 'Ужин', name: 'Цезарь с курицей', kcal: '480', p: '28', f: '30', c: '22', src: 'menu', date: '2027-02-02' });
  assert.equal(b.status, 200);
  assert.equal(b.body.day.kcal, 480);
  assert.equal((await fitter('POST', '/api/my/fit/food', { meal: 'Ужин', name: 'Что-то', per100: true, kcal: 100, src: 'label' })).status, 400); // по этикетке — нужны граммы
  const st = (await fitter('GET', '/api/my/fit')).body;
  const today = st.days.find((d) => d.d === '2027-02-03');
  assert.equal(today.kcal, 690 + 105);
  assert.equal(today.n, 2);
  assert.ok(st.recent.some((x) => x.food_id === 'osh'));
  const old = (await fitter('GET', '/api/my/fit/day?date=2027-02-02')).body;
  assert.equal(old.food[0].name, 'Цезарь с курицей');
  assert.equal((await fitter('POST', '/api/my/fit/food/delete', { id: oshId })).status, 200);
  assert.equal((await fitter('POST', '/api/my/fit/food/delete', { id: oshId })).status, 404);
});

test('рацион Ritmo записывается сам; «половину» и «не ел»; доставка «не застали» — день не считается', async () => {
  const st = (await nig('GET', '/api/my/fit')).body;
  const ms = st.ritmo['2027-02-03'];
  assert.equal(ms.length, 5);
  assert.ok(ms.every((m) => m.plan === 'Ritmo Balance' && m.part === 1 && m.kcal > 0));
  const full = ms.reduce((a, m) => a + m.kcal, 0);
  assert.ok(Math.abs(full - 1530) < 120, `Balance за день ≈ 1530 ккал, вышло ${full}`);
  const today = st.days.find((d) => d.d === '2027-02-03');
  assert.equal(today.ritmo, true);
  const lunch = ms.find((m) => m.meal === 'Обед');
  const h = await nig('POST', '/api/my/fit/ritmo', { meal: 'Обед', part: 0.5 });
  assert.equal(h.status, 200, JSON.stringify(h.body));
  assert.ok(Math.abs(h.body.day.kcal - (today.kcal - lunch.kcal / 2)) <= 1);
  const z = await nig('POST', '/api/my/fit/ritmo', { meal: 'Обед', part: 0 });
  assert.ok(Math.abs(z.body.day.kcal - (today.kcal - lunch.kcal)) <= 1);
  assert.equal((await nig('POST', '/api/my/fit/ritmo', { meal: 'Обед', part: 1 })).body.day.kcal, today.kcal);
  assert.equal((await nig('POST', '/api/my/fit/ritmo', { meal: 'Обед', part: 0.3 })).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/ritmo', { meal: 'Обед', part: 0 })).status, 400); // у Азиза нет рациона
  // Ritmo Lite — без полдника, порции больше Balance
  const sub = db.get("SELECT * FROM subs WHERE client_id = ?", nigId);
  const kLite = fit.kOf('lite', dom.cfg(), dom.menu());
  assert.ok(kLite > 0.8 && kLite < 1, String(kLite));
  // «не застали дома» во вторник вечером (везли на среду) — среда не считается
  db.run("INSERT INTO deliveries(date, kind, ref_id, status, updated_at) VALUES ('2027-02-02', 'ev', ?, 'fail', '2027-02-02T15:00:00Z')", sub.id);
  const st2 = (await nig('GET', '/api/my/fit')).body;
  assert.equal(st2.ritmo['2027-02-03'], undefined);
  db.run("DELETE FROM deliveries WHERE ref_id = ? AND date = '2027-02-02'", sub.id);
});

test('тело: вес в дневник веса, обхваты и умные весы; удаление записи за день', async () => {
  assert.equal((await fitter('POST', '/api/my/fit/body', {})).status, 400);
  assert.equal((await fitter('POST', '/api/my/fit/body', { fat_pct: '90' })).status, 400);
  const r = await fitter('POST', '/api/my/fit/body', { date: '2027-02-02', kg: '89,4', waist: '95', fat_pct: '24,5', muscle_kg: '36', water_pct: '52', visceral: '11' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const st = (await fitter('GET', '/api/my/fit')).body;
  const b = st.body.find((x) => x.date === '2027-02-02');
  assert.deepEqual([b.waist, b.fat_pct, b.muscle_kg, b.water_pct, b.visceral], [95, 24.5, 36, 52, 11]);
  assert.ok(st.weights.some((w) => w.date === '2027-02-02' && w.kg === 89.4));
  assert.equal((await fitter('POST', '/api/my/fit/body/delete', { date: '2027-02-02' })).status, 200);
  assert.equal((await fitter('POST', '/api/my/fit/body/delete', { date: '2027-02-02' })).status, 404);
});

test('прогрессия: двойная — добрал верх диапазона повторов → +вес, иначе +1 повтор', () => {
  assert.deepEqual(FIT.nextTarget('Жим штанги лёжа', [{ kg: 60, reps: 10 }, { kg: 60, reps: 9 }]), { kg: 62.5, reps: 6, up: true });
  assert.deepEqual(FIT.nextTarget('Жим штанги лёжа', [{ kg: 60, reps: 8 }, { kg: 60, reps: 7 }]), { kg: 60, reps: 9 });
  assert.deepEqual(FIT.nextTarget('Подъём гантелей на бицепс', [{ kg: 12, reps: 15 }]), { kg: 13, reps: 10, up: true });
  assert.deepEqual(FIT.nextTarget('Подтягивания', [{ kg: 0, reps: 8 }]), { kg: 0, reps: 9 });
  assert.equal(FIT.nextTarget('Жим штанги лёжа', []), null);
  assert.equal(FIT.restOf('Приседания со штангой'), 180);
  assert.equal(FIT.restOf('Махи гантелями в стороны'), 90);
});

test('тренировка: подходы, итог с объёмом и временем, сравнение с прошлым разом, забавный факт — каждый раз новая тема', async () => {
  const w = (await fitter('POST', '/api/my/fit/workout', {})).body.workout;
  assert.equal((await fitter('POST', '/api/my/fit/workout', {})).body.workout.id, w.id); // одна идёт — она же
  for (const reps of [8, 8, 8]) assert.equal((await fitter('POST', '/api/my/fit/set', { workout_id: w.id, ex: 'Жим штанги лёжа', kg: '60', reps })).status, 200);
  assert.equal((await fitter('POST', '/api/my/fit/set', { workout_id: w.id, ex: 'Подтягивания', reps: 10 })).status, 200);
  assert.equal((await fitter('POST', '/api/my/fit/set', { workout_id: w.id, ex: 'Жим штанги лёжа', kg: 60, reps: 0 })).status, 400);
  time.setTestNow('2027-02-03T05:47:00Z');
  const f = await fitter('POST', '/api/my/fit/workout/finish', { workout_id: w.id });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  const s = f.body.summary;
  assert.equal(s.volume, 60 * 24 + 90 * 10); // подтягивания — весь вес тела (90 кг)
  assert.ok(s.minutes >= 1 && s.minutes <= 47);
  assert.equal(s.exs.find((x) => x.ex === 'Жим штанги лёжа').up, null); // в первый раз сравнивать не с чем
  assert.ok(s.fact.id && s.fact.n > 0);
  assert.equal((await fitter('POST', '/api/my/fit/set', { workout_id: w.id, ex: 'Жим штанги лёжа', kg: 60, reps: 8 })).status, 409); // завершена
  // через два дня: 60 × 9 — прогресс
  time.setTestNow('2027-02-05T05:00:00Z');
  const w2 = (await fitter('POST', '/api/my/fit/workout', {})).body.workout;
  await fitter('POST', '/api/my/fit/set', { workout_id: w2.id, ex: 'Жим штанги лёжа', kg: 60, reps: 9 });
  const s2 = (await fitter('POST', '/api/my/fit/workout/finish', { workout_id: w2.id })).body.summary;
  assert.equal(s2.exs[0].up, 1);
  assert.deepEqual(s2.exs[0].prev, { kg: 60, reps: 8 });
  assert.equal(s2.prevVolume, s.volume);
  assert.notEqual(s2.fact.id, s.fact.id);
  const st = (await fitter('GET', '/api/my/fit')).body;
  const bench = st.ex.find((x) => x.ex === 'Жим штанги лёжа');
  assert.deepEqual(bench.best, { kg: 60, reps: 9, date: '2027-02-05' });
  assert.equal(bench.n, 2);
  assert.equal(bench.prev.sets.length, 3);
  assert.equal(st.workouts.length, 2);
  // пустая тренировка не сохраняется
  const w3 = (await fitter('POST', '/api/my/fit/workout', {})).body.workout;
  assert.equal((await fitter('POST', '/api/my/fit/workout/finish', { workout_id: w3.id })).body.empty, true);
  time.setTestNow('2027-02-03T05:00:00Z');
});

test('напоминания: в обед и вечером push тем, кто включил уведомления; в воскресенье — итоги недели в «Новости»', async () => {
  db.run("INSERT INTO push_subs(id, phone, endpoint, p256dh, auth, ua, created_at) VALUES ('p1', '998937778899', 'https://127.0.0.1:9/push', 'k', 'a', '', '2027-02-01T00:00:00Z')");
  await fitter('POST', '/api/my/fit/food', { meal: 'Завтрак', food_id: 'tvorog5', grams: '200', src: 'scale' });
  const c = dom.cfg();
  assert.deepEqual(fit.due(c, '2027-02-03', 11), []);
  const lunch = fit.due(c, '2027-02-03', 13).filter((x) => x.cl.id === fitId);
  assert.equal(lunch.length, 1);
  assert.equal(lunch[0].kind, 'lunch');
  assert.match(lunch[0].body, /^2 330 ккал и 144 г белка на сегодня\. Уже записано \d[\d ]* ккал и \d+ г белка\./);
  const eve = fit.due(c, '2027-02-03', 20).find((x) => x.cl.id === fitId);
  assert.match(eve.body, /^Белка \d+ из 144 г, не хватает \d+ г/);
  // выключил напоминания — не приходят
  assert.equal((await fitter('POST', '/api/my/fit/remind', { on: false })).status, 200);
  assert.equal(fit.due(c, '2027-02-03', 13).filter((x) => x.cl.id === fitId).length, 0);
  await fitter('POST', '/api/my/fit/remind', { on: true });
  // воскресенье: итоги недели
  const wk = fit.due(c, '2027-02-07', 19).find((x) => x.cl.id === fitId);
  assert.equal(wk.kind, 'week');
  assert.match(wk.body, /Еда записана в \d из 7 дней/);
  assert.match(wk.body, /Тренировок — 2\./);
  assert.match(wk.body, /Цель на неделю — /);
  time.setTestNow('2027-02-07T14:30:00Z'); // воскресенье, 19:30
  await fit.tick(c, '2027-02-07', 19);
  assert.ok(db.get("SELECT 1 FROM notices WHERE client_id = ? AND kind = 'fitweek'", fitId));
  assert.equal(fit.due(c, '2027-02-07', 19).filter((x) => x.cl.id === fitId).length, 0); // второй раз — нет
  time.setTestNow('2027-02-03T05:00:00Z');
});

test('покупка из трекера: без адреса — спросим; с адресом — сохраняем в карточку', async () => {
  const st = (await owner('GET', '/api/state')).body;
  assert.equal((await owner('PUT', '/api/settings', { ...st.cfg, cabinet: { ...st.cfg.cabinet, cash: true } })).status, 200);
  const me = (await fitter('GET', '/api/my')).body;
  const start = me.shop.starts[0].d;
  const bad = await fitter('POST', '/api/my/buy', { plan: 'bal', days: 6, start, provider: 'cash' });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error.message, /Адрес/);
  const ok = await fitter('POST', '/api/my/buy', { plan: 'bal', days: 6, start, provider: 'cash', district: 'Центр', addr: 'ул. Бобура, 5', mark: 'синие ворота' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const c = db.get('SELECT * FROM clients WHERE id = ?', fitId);
  assert.deepEqual([c.district, c.addr, c.mark], ['Центр', 'ул. Бобура, 5', 'синие ворота']);
});

test('владелец: кто пользуется трекером; предложение тем, у кого нет подписки', async () => {
  // Нигора тоже начала трекер; у Азиза теперь подписка — для проверки «без подписки» добавим ещё одного
  await nig('POST', '/api/my/fit/profile', { sex: 'f', age: 28, height_cm: 165, weight_kg: '70', goal: 'lose', steps: 'lt5', train_week: '0' });
  const x = agent();
  await signIn(x, '+998 99 123 45 67');
  await x('POST', '/api/my/register', { first_name: 'Дилноза', mode: 'fit' });
  await x('POST', '/api/my/fit/profile', { sex: 'f', age: 25, height_cm: 160, weight_kg: '60', goal: 'keep', steps: '8to12', train_week: '1-2' });
  assert.equal((await nig('GET', '/api/fit/users')).status, 401);
  const u = (await owner('GET', '/api/fit/users')).body;
  assert.equal(u.total, 3);
  const by = Object.fromEntries(u.list.map((r) => [r.name, r]));
  assert.equal(by['Нигора Каримова'].sub, 'on');
  assert.equal(by['Дилноза'].sub, 'none');
  assert.equal(by['Дилноза'].src, 'Трекер');
  assert.equal((await owner('POST', '/api/fit/offer', { title: 'Скидка', body: 'x', to: 'nosub' })).status, 400);
  const r = await owner('POST', '/api/fit/offer', { title: 'Неделя питания −20%', body: 'Попробуйте Ritmo: трекер посчитает всё сам.', to: 'nosub' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const got = db.all("SELECT client_id FROM notices WHERE kind = 'offer'").map((n) => n.client_id);
  assert.ok(!got.includes(nigId));
  assert.ok(got.includes(db.get("SELECT id FROM clients WHERE first_name = 'Дилноза'").id));
  assert.equal(r.body.n, got.length);
});

test('2.6.0: трекер — норма по работе и спорту вместо шагов', async () => {
  // 30 лет, 180 см, 90 кг: обмен 1880 × 1,375 (на ногах) = 2585; бег 3 × 30 мин быстро: (9,8 − 1) × 90 × 0,5 = 396 → 1188 за неделю, 169,7 в день
  const r = await fitter('POST', '/api/my/fit/profile', { sex: 'm', age: 30, height_cm: 180, weight_kg: '90', goal: 'keep', train_week: '0',
    life: 'feet', sports: [{ k: 'run', n: 3, min: 30, hi: 1 }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.norm.tdee, 2750);
  assert.equal(r.body.norm.kcal, 2750);
  assert.match(r.body.norm.why.join(' '), /Обмен веществ 1\s880 ккал × 1,375 — работа на ногах: 2\s585 ккал/);
  assert.match(r.body.norm.why.join(' '), /Итого расход — 2\s750 ккал в день/);
  const c = db.get('SELECT activity, life, sports FROM clients WHERE id = ?', fitId);
  assert.deepEqual([c.activity, c.life], ['mid', 'feet']);
  const st = (await fitter('GET', '/api/my/fit')).body;
  assert.deepEqual([st.profile.life, st.profile.sports], ['feet', [{ k: 'run', n: 3, min: 30, hi: 1 }]]);
});
