'use strict';
// Фитнес-трекер в кабинете клиента (/my → «Трекер»): знакомство и нормы, дневник еды (своя еда и рацион Ritmo — сам),
// тело (вес, обхваты, умные весы), тренировки с подходами, итоги недели, напоминания push. Для владельца — кто пользуется
// трекером без подписки и рассылка им предложения. База продуктов, упражнения и правила прогрессии — public/fitdata.js.
const db = require('./db');
const time = require('./time');
const { err, uuid, V } = require('./util');
const auth = require('./auth');
const sms = require('./sms');
const dom = require('./domain');
const notices = require('./notices');
const i18n = require('./i18n');
const FIT = require('../public/fitdata.js');
const A = require('../public/activity.js');
const rems = require('./rems');

const cab = () => require('./cabinet'); // кабинет подключает трекер в своём расписании — берём его лениво
const nowIso = () => time.nowIso();
const wdOf = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const r1 = (v) => Math.round(v * 10) / 10;
const nf = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const kgs = (v) => String(r1(Math.abs(v))).replace('.', ',');
const MEALS = ['Завтрак', 'Перекус', 'Обед', 'Полдник', 'Ужин'];
const MEALS_ALL = [...MEALS, 'Другое'];
const SRC = ['label', 'menu', 'scale', 'est'];
const DAYS = 28;          // столько дней назад отдаём сразу (обзор, графики, дневник); старше — по дню
const BACK = 60;          // записывать еду и тело можно за последние 60 дней

// ================= рацион Ritmo в дневнике =================
/* Какие приёмы входят в рацион и множитель порции к Ritmo Balance — так же, как inPlan и kOf в public/app.js
   (Balance — ровно по техкартам; рацион без полдника добирает его калории остальными приёмами; Duo и Morning — порции Balance). */
const ONLY = { ou: ['Обед', 'Ужин'], brk: ['Завтрак', 'Перекус'] }, SKIP = { mini: ['Полдник'], lite: ['Полдник'] };
const inPlan = (p, meal) => (ONLY[p] ? ONLY[p].includes(meal) : !(SKIP[p] || []).includes(meal));
function kOf(p, c, M) {
  if (ONLY[p] || p === 'bal') return 1;
  const mk = M.mealKcal || {}, all = MEALS.reduce((a, m) => a + (mk[m] || 0), 0), inc = MEALS.filter((m) => inPlan(p, m)).reduce((a, m) => a + (mk[m] || 0), 0);
  return (+c.kcal[p] / +c.kcal.bal) * (all > 0 && inc > 0 ? all / inc : 1);
}
function nutrOf(ing, N) {
  const r = [0, 0, 0, 0];
  for (const [n, g] of ing) { const v = N[n]; if (v) for (let i = 0; i < 4; i++) r[i] += (g / 100) * v[i]; }
  return r;
}
/** Рацион Ritmo клиента по дням: дата → [{meal, dish, kcal, p, f, c, part}]. День не считается, если курьер не застал
    клиента дома (доставка «не застали»). part — сколько съел (1 — всё, 0,5 — половину, 0 — не ел). */
function ritmoDays(cl, from, to, c = dom.cfg()) {
  const out = {}, M = dom.menu(), site = require('./site');
  const subs = db.all('SELECT * FROM subs WHERE client_id = ? AND deleted_at IS NULL AND demo = 0', cl.id);
  if (!subs.length) return out;
  const fails = new Set(db.all(`SELECT ref_id, date FROM deliveries WHERE kind = 'ev' AND status = 'fail' AND ref_id IN (${subs.map(() => '?').join(',')})`, ...subs.map((s) => s.id)).map((r) => r.ref_id + '|' + r.date));
  const parts = new Map(db.all('SELECT date, meal, part FROM fit_ritmo WHERE client_id = ? AND date BETWEEN ? AND ?', cl.id, from, to).map((r) => [r.date + '|' + r.meal, r.part]));
  const sw = new Set(dom.swapsOf(cl));
  for (const s of subs) {
    const k = kOf(s.plan, c, M);
    for (const d of dom.eatDaysOf(s, c)) {
      if (d < from || d > to || out[d]) continue;
      const E = dom.eveOfSub(s, d, c);
      if (E && fails.has(s.id + '|' + E)) continue;
      const day = M.days[site.menuIdx(d, c)] || [];
      out[d] = day.filter(([meal]) => inPlan(s.plan, meal)).map(([meal, dish, ing]) => {
        const bk = (M.backup || []).find((m) => m[0] === meal), it = bk && sw.has(meal + '|' + dish) ? bk : [meal, dish, ing];
        const [kcal, p, f, cc] = nutrOf(it[2], M.nutr).map((v) => v * k);
        const part = parts.has(d + '|' + meal) ? parts.get(d + '|' + meal) : 1;
        return { meal, dish: it[1], plan: dom.PLAN_N[s.plan], kcal: Math.round(kcal), p: r1(p), f: r1(f), c: r1(cc), part };
      });
    }
  }
  return out;
}

// ================= нормы =================
/** Норма калорий (та же формула, что подбор рациона) и белок 1,8–2 г на кг желаемого веса. Объяснение — одной-двумя строками. */
function normOf(cl) {
  const n = dom.bodyNorm(cl);
  if (!n) return null;
  const tw = +cl.target_kg > 0 ? +cl.target_kg : +cl.weight_kg, prot = FIT.protein(tw);
  const k = String(n.k).replace('.', ',');
  const why = n.how.length ? [...n.how, `Итого расход — ${nf(n.tdee)} ккал в день.`] : [`Обмен веществ ${nf(n.bmr)} ккал × активность ${k} = ${nf(n.tdee)} ккал в день.`];
  if (n.goal === 'lose') why.push(n.target > Math.round(n.tdee * 0.8 / 10) * 10 ? `Для похудения — минус 20%, но не ниже ${nf(n.floor)} ккал: ${nf(n.target)} ккал.` : `Для похудения — минус 20%: ${nf(n.target)} ккал.`);
  else if (n.goal === 'gain') why.push(`Для набора — плюс 12%: ${nf(n.target)} ккал.`);
  else why.push('Чтобы держать вес — столько же.');
  why.push(`Белок ${prot[0]}–${prot[1]} г: 1,8–2 г на кг ${+cl.target_kg > 0 ? 'желаемого' : 'текущего'} веса (${kgs(tw)} кг).`);
  return { kcal: n.target, tdee: n.tdee, bmr: n.bmr, k: n.k, goal: n.goal, protein: prot, why, warn: n.warn };
}

// ================= чтение =================
const clientOf = (ctx, cid) => cab().profile(ctx.my, cid);
function foodRows(cid, from, to) {
  return db.all('SELECT id, date, meal, name, food_id, grams, kcal, p, f, c, src, created_at FROM food_logs WHERE client_id = ? AND date BETWEEN ? AND ? ORDER BY date, created_at', cid, from, to);
}
/** Итоги по дням: своя еда + рацион Ritmo (с учётом «половину» и «не ел»). */
function totals(food, ritmo, from, to) {
  const out = {};
  for (let d = from; d <= to; d = time.addDays(d, 1)) out[d] = { d, kcal: 0, p: 0, f: 0, c: 0, n: 0, ritmo: false };
  for (const x of food) { const t = out[x.date]; if (!t) continue; t.kcal += x.kcal; t.p += x.p; t.f += x.f; t.c += x.c; t.n++; }
  for (const [d, ms] of Object.entries(ritmo)) {
    const t = out[d]; if (!t) continue;
    t.ritmo = true;
    for (const m of ms) { if (!m.part) continue; t.kcal += m.kcal * m.part; t.p += m.p * m.part; t.f += m.f * m.part; t.c += m.c * m.part; t.n++; }
  }
  return Object.values(out).map((t) => ({ ...t, kcal: Math.round(t.kcal), p: r1(t.p), f: r1(t.f), c: r1(t.c) }));
}
const setsOf = (wid) => db.all('SELECT id, ex, kg, reps, created_at FROM workout_sets WHERE workout_id = ? ORDER BY created_at', wid);
const bodyKgOf = (cid) => { const w = db.get('SELECT kg FROM weights WHERE client_id = ? ORDER BY date DESC LIMIT 1', cid); return w ? w.kg : 0; };
/** По каждому упражнению: лучший подход за всё время (по оценке 1ПМ), последняя и предпоследняя тренировка. */
function exStats(cid) {
  const rows = db.all(`SELECT s.ex, s.kg, s.reps, w.id AS wid, w.date FROM workout_sets s JOIN workouts w ON w.id = s.workout_id
    WHERE s.client_id = ? AND w.ended_at IS NOT NULL ORDER BY w.started_at, s.created_at`, cid);
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.ex)) by.set(r.ex, { ex: r.ex, best: null, sess: [] });
    const x = by.get(r.ex), last = x.sess[x.sess.length - 1];
    if (!last || last.wid !== r.wid) x.sess.push({ wid: r.wid, date: r.date, sets: [] });
    x.sess[x.sess.length - 1].sets.push({ kg: r.kg, reps: r.reps });
    const sc = FIT.e1rm(r.kg, r.reps) || r.reps / 1000; // упражнения с весом тела — по повторам
    if (!x.best || sc > x.best.sc) x.best = { kg: r.kg, reps: r.reps, date: r.date, sc };
  }
  return [...by.values()].map((x) => {
    const [prev, last] = x.sess.slice(-2).length === 2 ? x.sess.slice(-2) : [null, x.sess[x.sess.length - 1]];
    return { ex: x.ex, n: x.sess.length, best: x.best && { kg: x.best.kg, reps: x.best.reps, date: x.best.date },
      last: last && { date: last.date, sets: last.sets }, prev: prev && { date: prev.date, sets: prev.sets } };
  }).sort((a, b) => (b.last ? b.last.date : '').localeCompare(a.last ? a.last.date : ''));
}
/** Итоги недели (пн–вс), в которой день end: еда, белок, дни в цели, вес против прошлой недели, тренировки. */
function weekOf(cl, end, norm) {
  const w = wdOf(end), mon = time.addDays(end, -((w + 6) % 7)), sun = time.addDays(mon, 6), pmon = time.addDays(mon, -7);
  const to = end < sun ? end : sun;
  const food = foodRows(cl.id, mon, to), ritmo = ritmoDays(cl, mon, to);
  const days = totals(food, ritmo, mon, to).filter((t) => t.n > 0);
  const avg = (a, k) => (a.length ? a.reduce((s, x) => s + x[k], 0) / a.length : null);
  const inT = norm ? days.filter((t) => Math.abs(t.kcal - norm.kcal) <= norm.kcal * 0.1 && t.p >= norm.protein[0] * 0.9).length : null;
  const wAvg = (a, b) => { const r = db.get('SELECT avg(kg) AS kg, count(*) AS n FROM weights WHERE client_id = ? AND date BETWEEN ? AND ?', cl.id, a, b); return r && r.n ? r1(r.kg) : null; };
  const ws = db.all('SELECT volume FROM workouts WHERE client_id = ? AND ended_at IS NOT NULL AND date BETWEEN ? AND ?', cl.id, mon, sun);
  const vol = ws.reduce((a, x) => a + (x.volume || 0), 0);
  return { from: mon, to: sun, logged: days.length, kcal: avg(days, 'kcal') === null ? null : Math.round(avg(days, 'kcal')), p: avg(days, 'p') === null ? null : Math.round(avg(days, 'p')),
    inTarget: inT, weight: wAvg(mon, sun), weightPrev: wAvg(pmon, time.addDays(mon, -1)), workouts: ws.length, volume: Math.round(vol) };
}
/** Одна цель на следующую неделю — по самому слабому месту этой. */
function nextGoal(wk, norm) {
  if (wk.logged < 5) return 'записывать еду хотя бы 5 дней из 7';
  if (norm && wk.p !== null && wk.p < norm.protein[0] * 0.9) return `добирать белок до ${norm.protein[0]} г в день, в каждый приём что-то белковое`;
  if (norm && wk.inTarget !== null && wk.inTarget < 4) return `держаться около ${nf(norm.kcal)} ккал хотя бы 4 дня из 7`;
  if (wk.workouts < 2) return 'две тренировки, чтобы каждая мышца работала дважды в неделю';
  return 'держать темп, всё получается';
}
/** Дни тренировок: «2,4,6» → [2, 4, 6] (1 — понедельник … 7 — воскресенье). */
const daysOf = (s) => [...new Set(String(s || '').split(',').map(Number).filter((n) => n >= 1 && n <= 7))].sort();
/** Дни из формы: массив или строка «2,4,6»; не больше 6 — хотя бы день отдыха в неделю. */
function readDays(b) {
  const raw = Array.isArray(b.train_days) ? b.train_days : String(b.train_days ?? '').split(',');
  const d = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean).map(Number))];
  if (d.some((n) => !Number.isInteger(n) || n < 1 || n > 7)) throw err.validation('Дни тренировок: от понедельника до воскресенья', { train_days: 'range' });
  if (d.length > 6) throw err.validation('Оставьте хотя бы один день отдыха в неделю', { train_days: 'range' });
  return d.sort().join(',');
}
/** Ответы опросника программы тренировок (или null). */
function progOf(s) { try { const o = s ? JSON.parse(s) : null; return o && o.level ? o : null; } catch (_) { return null; } }
function profileOf(cl) {
  const age = cl.birth_year ? Number(time.today().slice(0, 4)) - cl.birth_year : null;
  return { done: !!cl.fit_at, sex: cl.sex, age, height_cm: cl.height_cm, weight_kg: cl.weight_kg, target_kg: cl.target_kg, goal: cl.goal, activity: cl.activity, life: cl.life || '', sports: A.clean(cl.sports),
    steps: cl.steps, train_week: cl.train_week, train_days: daysOf(cl.train_days), usual_food: cl.usual_food, allergy: cl.allergy, remind: !!cl.fit_remind, name: cl.first_name || cl.name, program: progOf(cl.fit_prog) };
}
/** Всё для вкладки «Трекер». */
function state(ctx) {
  const cl = clientOf(ctx, ctx.query.cid), T = time.today(), from = time.addDays(T, -(DAYS - 1));
  const norm = normOf(cl);
  const food = foodRows(cl.id, from, T), ritmo = ritmoDays(cl, from, time.addDays(T, 1));
  const weights = db.all('SELECT date, kg, waist_cm, by_client FROM weights WHERE client_id = ? ORDER BY date', cl.id);
  const body = db.all('SELECT date, waist, chest, hip, biceps, fat_pct, muscle_kg, water_pct, visceral FROM body_logs WHERE client_id = ? ORDER BY date', cl.id);
  const ws = db.all('SELECT id, date, started_at, ended_at, minutes, volume, fact, plan_day FROM workouts WHERE client_id = ? ORDER BY started_at DESC LIMIT 40', cl.id)
    .map((w) => ({ ...w, sets: setsOf(w.id) }));
  const recent = db.all(`SELECT name, food_id, grams, kcal, p, f, c, src, max(created_at) AS at FROM food_logs WHERE client_id = ?
    GROUP BY name, ifnull(food_id, ''), ifnull(grams, 0) ORDER BY at DESC LIMIT 12`, cl.id);
  const live = ws.find((w) => !w.ended_at) || null;
  return {
    planHint: require('./planhint').of(cl), // рацион под новый вес (карточка и в трекере)
    today: T, profile: profileOf(cl), norm, days: totals(food, ritmo, from, T), food, ritmo, weights: weights.map((w) => ({ ...w, by_client: !!w.by_client })), body,
    workouts: ws.filter((w) => w.ended_at), live, ex: exStats(cl.id), week: weekOf(cl, T, norm), lastWeek: weekOf(cl, time.addDays(T, -7), norm), recent,
    rems: rems.list(cl.id), remDay: rems.dayOf(cl.id, T),
    bodyKg: bodyKgOf(cl.id), sub: !!db.get("SELECT 1 FROM subs WHERE client_id = ? AND deleted_at IS NULL AND demo = 0 LIMIT 1", cl.id),
  };
}
/** Еда за один день (старше 28 дней — для листания дневника назад). */
function day(ctx) {
  const cl = clientOf(ctx, ctx.query.cid);
  const d = V.date(ctx.query, 'date', { label: 'Дата' });
  return { date: d, food: foodRows(cl.id, d, d), ritmo: ritmoDays(cl, d, d)[d] || [] };
}

// ================= знакомство =================
const num = (b, k, label, min, max, { int = false } = {}) => {
  const raw = b[k];
  if (raw === undefined || raw === null || raw === '') return null;
  const v = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d{1,4}([.,]\d{1,2})?\s*$/.test(raw) ? Number(raw.replace(',', '.')) : NaN;
  if (!Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) throw err.validation(`${label}: от ${String(min).replace('.', ',')} до ${String(max).replace('.', ',')}`, { [k]: 'range' });
  return int ? v : r1(v);
};
const MEAS = [['waist', 'Талия', 40, 200], ['chest', 'Грудь', 50, 200], ['hip', 'Бедро', 25, 120], ['biceps', 'Бицепс', 15, 70]];
const SCALE = [['fat_pct', 'Жир, %', 3, 70], ['muscle_kg', 'Мышцы, кг', 10, 150], ['water_pct', 'Вода, %', 30, 80], ['visceral', 'Висцеральный жир', 1, 60]];
function putBody(cid, date, vals) {
  const keys = Object.keys(vals).filter((k) => vals[k] !== null);
  if (!keys.length) return false;
  db.run(`INSERT INTO body_logs(id, client_id, date, ${keys.join(', ')}, created_at) VALUES (?,?,?,${keys.map(() => '?').join(',')},?)
    ON CONFLICT(client_id, date) DO UPDATE SET ${keys.map((k) => `${k} = excluded.${k}`).join(', ')}`, uuid(), cid, date, ...keys.map((k) => vals[k]), nowIso());
  return true;
}
function putWeight(cid, date, kg) {
  db.run(`INSERT INTO weights(id, client_id, date, kg, by_client, created_at) VALUES (?,?,?,?,1,?)
    ON CONFLICT(client_id, date) DO UPDATE SET kg = excluded.kg, by_client = 1`, uuid(), cid, date, kg, nowIso());
  dom.syncWeight(cid);
}
/** Знакомство: пол, возраст, рост, вес натощак, обхваты, цель и желаемый вес, работа и быт, спорт (2.6.0; раньше — шаги),
    тренировки по программе, что обычно ест, запреты. */
function saveProfile(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body, T = time.today();
  const sex = V.oneOf(b, 'sex', ['m', 'f'], { label: 'Пол' });
  const age = V.int(b, 'age', { min: 14, max: 100, label: 'Возраст' });
  const height = V.int(b, 'height_cm', { min: 120, max: 230, label: 'Рост' });
  const kg = num(b, 'weight_kg', 'Вес, кг', 30, 300);
  if (kg === null) throw err.validation('Вес: обязательное поле', { weight_kg: 'required' });
  const goal = V.oneOf(b, 'goal', dom.GOALS, { label: 'Цель' });
  const target = num(b, 'target_kg', 'Желаемый вес, кг', 30, 300);
  // 2.6.0: вместо шагов — «работа и быт» и виды спорта (public/activity.js); старый ответ про шаги храним, если он пришёл
  const steps = b.steps ? V.oneOf(b, 'steps', FIT.STEPS.map(([k]) => k), { label: 'Шаги в день' }) : cl.steps || '';
  const train = V.oneOf(b, 'train_week', FIT.TRAIN.map(([k]) => k), { label: 'Тренировки' });
  const usual = V.str(b, 'usual_food', { max: 400, label: 'Что обычно едите', required: false });
  const allergy = V.str(b, 'allergy', { max: 200, label: 'Аллергии и запреты', required: false });
  const meas = Object.fromEntries(MEAS.map(([k, l, a, z]) => [k, num(b, k, `${l}, см`, a, z)]));
  const days = train === '0' ? '' : b.train_days === undefined ? cl.train_days || '' : readDays(b);
  const ax = b.life ? dom.actFrom(b, { sex, age, height, kg }) : { life: cl.life || '', sports: cl.sports || '', activity: null };
  if (!ax.life && !steps) throw err.validation('Работа и быт: выберите, как проходит обычный день', { life: 'required' });
  const activity = ax.activity || (ax.life ? cl.activity : FIT.actOf(steps, train));
  return db.tx(() => {
    db.run(`UPDATE clients SET sex = ?, birth_year = ?, height_cm = ?, goal = ?, activity = ?, life = ?, sports = ?, target_kg = ?, steps = ?, train_week = ?, train_days = ?, usual_food = ?, allergy = ?,
      fit_at = coalesce(fit_at, ?), updated_at = ? WHERE id = ?`, sex, Number(T.slice(0, 4)) - age, height, goal, activity, ax.life, ax.sports, target, steps, train, days, usual, allergy, nowIso(), nowIso(), cl.id);
    const last = db.get('SELECT kg FROM weights WHERE client_id = ? ORDER BY date DESC LIMIT 1', cl.id);
    if (!last || Math.abs(last.kg - kg) >= 0.05) putWeight(cl.id, T, kg);
    putBody(cl.id, T, meas);
    dom.bump(); auth.audit(null, 'fit_profile', 'client', cl.id, 'ok', { goal, life: ax.life, sports: A.clean(ax.sports).length, train });
    return { ok: true, norm: normOf(db.get('SELECT * FROM clients WHERE id = ?', cl.id)), hint: require('./planhint').check(cl.id) };
  });
}
/** Программа тренировок: ответы опросника и дни. Сколько дней выбрано — столько тренировок в неделю (и активность для нормы). */
function saveProgram(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body;
  if (b.reset) { db.run("UPDATE clients SET fit_prog = '' WHERE id = ?", cl.id); return { ok: true, program: null }; }
  const o = {
    level: V.oneOf(b, 'level', FIT.LEVELS.map(([k]) => k), { label: 'Уровень' }),
    goal: V.oneOf(b, 'goal', FIT.PGOALS.map(([k]) => k), { label: 'Цель тренировок' }),
    place: V.oneOf(b, 'place', FIT.PLACES.map(([k]) => k), { label: 'Где тренируетесь' }),
    minutes: V.int(b, 'minutes', { min: 20, max: 120, label: 'Время на тренировку' }),
    limits: [...new Set((Array.isArray(b.limits) ? b.limits : String(b.limits || '').split(',')).map((x) => String(x).trim()).filter(Boolean))],
  };
  if (o.limits.some((l) => !FIT.LIMITS.some(([k]) => k === l))) throw err.validation('Ограничения: выберите из списка', { limits: 'range' });
  if (!FIT.MINUTES.includes(o.minutes)) o.minutes = FIT.MINUTES.reduce((a, m) => (Math.abs(m - o.minutes) < Math.abs(a - o.minutes) ? m : a));
  const days = readDays(b);
  if (!days) throw err.validation('Отметьте дни тренировок', { train_days: 'required' });
  const n = days.split(',').length, train = n <= 2 ? '1-2' : n <= 4 ? '3-4' : '5+';
  o.at = nowIso();
  db.run('UPDATE clients SET fit_prog = ?, train_days = ?, train_week = ?, activity = CASE WHEN life <> \'\' OR steps IS NULL OR steps = \'\' THEN activity ELSE ? END, updated_at = ? WHERE id = ?',
    JSON.stringify(o), days, train, FIT.actOf(cl.steps, train), nowIso(), cl.id);
  auth.audit(null, 'fit_program', 'client', cl.id, 'ok', { level: o.level, place: o.place, days: n });
  return { ok: true, program: o, train_days: daysOf(days), plan: FIT.program(o, n) };
}
/** Свои напоминания (витамины, лекарства) — server/rems.js. */
const remSave = (ctx) => rems.save(ctx, clientOf), remDel = (ctx) => rems.del(ctx, clientOf), remTake = (ctx) => rems.take(ctx, clientOf);
/** Дни тренировок отдельно — с экрана «Тренировки» или главного. */
function setDays(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  const days = readDays(ctx.body);
  if (!days) throw err.validation('Отметьте хотя бы один день', { train_days: 'required' });
  db.run('UPDATE clients SET train_days = ? WHERE id = ?', days, cl.id);
  return { ok: true, train_days: daysOf(days) };
}
function setRemind(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  db.run('UPDATE clients SET fit_remind = ? WHERE id = ?', V.bool(ctx.body, 'on') ? 1 : 0, cl.id);
  return { ok: true };
}

// ================= еда =================
const dateIn = (b, T = time.today()) => {
  const d = V.date(b, 'date', { label: 'Дата', required: false }) || T;
  if (d > T || d < time.addDays(T, -BACK)) throw err.validation(`Дата — за последние ${BACK} дней`, { date: 'range' });
  return d;
};
/** Что записать: из базы (food_id + граммы — КБЖУ считает сервер), по этикетке (на 100 г × граммы) или готовые цифры порции. */
function readFood(b, old) {
  const food_id = b.food_id ? String(b.food_id) : null;
  if (food_id) {
    const fd = FIT.FOOD.get(food_id);
    if (!fd) throw err.validation('Такого продукта нет в базе', { food_id: 'unknown' });
    const grams = num(b, 'grams', 'Граммы', 1, 3000);
    if (grams === null) throw err.validation('Укажите вес порции в граммах', { grams: 'required' });
    const src = b.src === 'scale' ? 'scale' : 'est';
    return { name: fd.ru, food_id, grams, src, ...FIT.ofFood(fd, grams) };
  }
  const name = V.str(b, 'name', { min: 1, max: 80, label: 'Название' }) || (old && old.name);
  const src = V.oneOf(b, 'src', SRC, { label: 'Откуда цифры', def: old ? old.src : 'est' });
  const grams = num(b, 'grams', 'Граммы', 1, 3000);
  const per100 = V.bool(b, 'per100', false);
  if (per100 && grams === null) throw err.validation('Укажите, сколько граммов съели', { grams: 'required' });
  const k = per100 ? grams / 100 : 1;
  const kcal = num(b, 'kcal', 'Калории', 0, per100 ? 1000 : 5000), p = num(b, 'p', 'Белки, г', 0, per100 ? 100 : 500) ?? 0, f = num(b, 'f', 'Жиры, г', 0, per100 ? 100 : 500) ?? 0, c = num(b, 'c', 'Углеводы, г', 0, per100 ? 100 : 800) ?? 0;
  if (kcal === null) throw err.validation('Укажите калории', { kcal: 'required' });
  return { name, food_id: null, grams, src, kcal: Math.round(kcal * k), p: r1(p * k), f: r1(f * k), c: r1(c * k) };
}
function dayTotal(cl, d) {
  const t = totals(foodRows(cl.id, d, d), ritmoDays(cl, d, d), d, d)[0];
  return { d, kcal: t.kcal, p: t.p, f: t.f, c: t.c };
}
function addFood(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body;
  const date = dateIn(b), meal = V.oneOf(b, 'meal', MEALS_ALL, { label: 'Приём пищи' });
  const x = readFood(b);
  return db.tx(() => {
    const id = uuid();
    db.run('INSERT INTO food_logs(id, client_id, date, meal, name, food_id, grams, kcal, p, f, c, src, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, cl.id, date, meal, x.name, x.food_id, x.grams, x.kcal, x.p, x.f, x.c, x.src, nowIso());
    return { ok: true, entry: { id, date, meal, ...x }, day: dayTotal(cl, date) };
  });
}
/** Поправка записи: вес порции (для продукта из базы — пересчёт), цифры, название, приём пищи. */
function editFood(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body;
  const id = V.id(b, 'id', { label: 'Запись' });
  const old = db.get('SELECT * FROM food_logs WHERE id = ? AND client_id = ?', id, cl.id);
  if (!old) throw err.notFound('Запись не найдена');
  const meal = V.oneOf(b, 'meal', MEALS_ALL, { label: 'Приём пищи', def: old.meal });
  const x = readFood(old.food_id && !b.name ? { food_id: old.food_id, src: b.src || old.src, grams: b.grams ?? old.grams } : { name: old.name, src: old.src, ...b, food_id: null }, old);
  return db.tx(() => {
    db.run('UPDATE food_logs SET meal = ?, name = ?, food_id = ?, grams = ?, kcal = ?, p = ?, f = ?, c = ?, src = ? WHERE id = ?', meal, x.name, x.food_id, x.grams, x.kcal, x.p, x.f, x.c, x.src, id);
    return { ok: true, day: dayTotal(cl, old.date) };
  });
}
function delFood(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  const id = V.id(ctx.body, 'id', { label: 'Запись' });
  const old = db.get('SELECT date FROM food_logs WHERE id = ? AND client_id = ?', id, cl.id);
  if (!old) throw err.notFound('Запись не найдена');
  db.run('DELETE FROM food_logs WHERE id = ?', id);
  return { ok: true, day: dayTotal(cl, old.date) };
}
/** Рацион Ritmo: съел всё (1), половину (0,5) или не ел (0). */
function ritmoPart(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body;
  const date = dateIn(b), meal = V.oneOf(b, 'meal', MEALS, { label: 'Приём пищи' });
  const part = [0, 0.5, 1].includes(b.part) ? b.part : null;
  if (part === null) throw err.validation('Сколько съели: всё, половину или ничего', { part: 'enum' });
  if (!(ritmoDays(cl, date, date)[date] || []).some((m) => m.meal === meal)) throw err.validation('В этот день у вас нет такого приёма в рационе Ritmo', { meal: 'none' });
  if (part === 1) db.run('DELETE FROM fit_ritmo WHERE client_id = ? AND date = ? AND meal = ?', cl.id, date, meal);
  else db.run('INSERT INTO fit_ritmo(client_id, date, meal, part) VALUES (?,?,?,?) ON CONFLICT(client_id, date, meal) DO UPDATE SET part = excluded.part', cl.id, date, meal, part);
  return { ok: true, day: dayTotal(cl, date) };
}

// ================= тело =================
/** Запись за день: вес (в дневник веса), обхваты и показатели умных весов. Пустые поля не трогаем. */
function saveBody(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body, date = dateIn(b);
  const kg = num(b, 'kg', 'Вес, кг', 30, 300);
  const vals = Object.fromEntries([...MEAS.map(([k, l, a, z]) => [k, num(b, k, `${l}, см`, a, z)]), ...SCALE.map(([k, l, a, z]) => [k, num(b, k, l, a, z)])]);
  if (kg === null && Object.values(vals).every((v) => v === null)) throw err.validation('Заполните хотя бы одно поле', { kg: 'required' });
  return db.tx(() => {
    if (kg !== null) putWeight(cl.id, date, kg);
    putBody(cl.id, date, vals);
    dom.bump();
    return { ok: true, hint: kg !== null ? require('./planhint').check(cl.id) : null }; // рацион под новый вес
  });
}
function delBody(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), date = V.date(ctx.body, 'date', { label: 'Дата' });
  return db.tx(() => {
    const a = db.run('DELETE FROM body_logs WHERE client_id = ? AND date = ?', cl.id, date).changes;
    const w = db.run('DELETE FROM weights WHERE client_id = ? AND date = ? AND by_client = 1', cl.id, date).changes;
    if (!a && !w) throw err.notFound('Записи за этот день нет (или вес внёс менеджер)');
    if (w) dom.syncWeight(cl.id);
    dom.bump();
    return { ok: true };
  });
}

// ================= тренировки =================
const liveOf = (cid) => db.get('SELECT * FROM workouts WHERE client_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1', cid);
function startWorkout(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  const cur = liveOf(cl.id);
  if (cur) return { ok: true, workout: { ...cur, sets: setsOf(cur.id) } };
  const id = uuid(), t = nowIso();
  const plan = String(ctx.body.plan_day || '').trim();
  if (plan && !/^[A-Z]{2}2?$/.test(plan)) throw err.validation('День программы не найден', { plan_day: 'range' });
  db.run('INSERT INTO workouts(id, client_id, date, started_at, created_at, plan_day) VALUES (?,?,?,?,?,?)', id, cl.id, time.today(), t, t, plan);
  return { ok: true, workout: { id, date: time.today(), started_at: t, ended_at: null, plan_day: plan, sets: [] } };
}
function workoutOf(cl, b, { live = false } = {}) {
  const id = V.id(b, 'workout_id', { label: 'Тренировка' });
  const w = db.get('SELECT * FROM workouts WHERE id = ? AND client_id = ?', id, cl.id);
  if (!w) throw err.notFound('Тренировка не найдена');
  if (live && w.ended_at) throw err.conflict('finished', 'Эта тренировка уже завершена — начните новую');
  return w;
}
function addSet(ctx) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body;
  const w = workoutOf(cl, b, { live: true });
  const ex = V.str(b, 'ex', { min: 2, max: 60, label: 'Упражнение' });
  const kg = num(b, 'kg', 'Вес, кг', 0, 500) ?? 0;
  const reps = V.int(b, 'reps', { min: 1, max: 100, label: 'Повторы' });
  if (db.get('SELECT count(*) AS n FROM workout_sets WHERE workout_id = ?', w.id).n >= 150) throw err.validation('Не больше 150 подходов за тренировку');
  const id = uuid(), t = nowIso();
  db.run('INSERT INTO workout_sets(id, workout_id, client_id, ex, kg, reps, created_at) VALUES (?,?,?,?,?,?,?)', id, w.id, cl.id, ex, kg, reps, t);
  return { ok: true, set: { id, ex, kg, reps, created_at: t } };
}
function delSet(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  const id = V.id(ctx.body, 'id', { label: 'Подход' });
  const s = db.get('SELECT * FROM workout_sets WHERE id = ? AND client_id = ?', id, cl.id);
  if (!s) throw err.notFound('Подход не найден');
  return db.tx(() => {
    db.run('DELETE FROM workout_sets WHERE id = ?', id);
    const w = db.get('SELECT * FROM workouts WHERE id = ?', s.workout_id);
    if (w.ended_at) db.run('UPDATE workouts SET volume = ? WHERE id = ?', FIT.volume(setsOf(w.id), bodyKgOf(cl.id)), w.id);
    return { ok: true };
  });
}
/** Лучший подход упражнения в списке подходов (по оценке 1ПМ; с весом тела — по повторам). */
const bestOf = (sets) => sets.reduce((a, s) => { const sc = FIT.e1rm(s.kg, s.reps) || s.reps / 1000; return !a || sc > a.sc ? { kg: s.kg, reps: s.reps, sc } : a; }, null);
/** Завершить: время, объём, сравнение с прошлым разом по каждому упражнению и забавный факт (каждый раз новая тема). */
function finishWorkout(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  const w = workoutOf(cl, ctx.body, { live: true });
  const sets = setsOf(w.id);
  if (!sets.length) { db.run('DELETE FROM workouts WHERE id = ?', w.id); return { ok: true, empty: true }; }
  const end = Math.min(time.nowMs(), Date.parse(sets[sets.length - 1].created_at) + 5 * 60000); // забыли нажать «Завершить» — время до последнего подхода
  const minutes = Math.max(1, Math.round((end - Date.parse(w.started_at)) / 60000));
  const bodyKg = bodyKgOf(cl.id), vol = FIT.volume(sets, bodyKg);
  const used = db.all("SELECT fact FROM workouts WHERE client_id = ? AND ended_at IS NOT NULL AND fact <> '' ORDER BY started_at", cl.id).map((r) => r.fact);
  const fact = FIT.pickFact(vol, used);
  const prevW = db.get('SELECT * FROM workouts WHERE client_id = ? AND ended_at IS NOT NULL AND id <> ? ORDER BY started_at DESC LIMIT 1', cl.id, w.id);
  const exs = [...new Set(sets.map((s) => s.ex))].map((ex) => {
    const mine = sets.filter((s) => s.ex === ex);
    const pw = db.get(`SELECT w.id FROM workouts w JOIN workout_sets s ON s.workout_id = w.id WHERE w.client_id = ? AND w.ended_at IS NOT NULL AND w.id <> ? AND s.ex = ?
      ORDER BY w.started_at DESC LIMIT 1`, cl.id, w.id, ex);
    const before = pw ? setsOf(pw.id).filter((s) => s.ex === ex) : [];
    const b1 = bestOf(mine), b0 = before.length ? bestOf(before) : null;
    return { ex, sets: mine.length, volume: FIT.volume(mine, bodyKg), best: { kg: b1.kg, reps: b1.reps }, prev: b0 && { kg: b0.kg, reps: b0.reps },
      up: b0 ? (b1.sc > b0.sc + 1e-9 ? 1 : b1.sc < b0.sc - 1e-9 ? -1 : 0) : null };
  });
  db.run('UPDATE workouts SET ended_at = ?, minutes = ?, volume = ?, fact = ? WHERE id = ?', nowIso(), minutes, vol, fact.id, w.id);
  auth.audit(null, 'fit_workout', 'client', cl.id, 'ok', { sets: sets.length, minutes });
  return { ok: true, summary: { id: w.id, minutes, volume: vol, sets: sets.length, exs, prevVolume: prevW ? prevW.volume : null,
    fact: { id: fact.id, ru: fact.ru, uz: fact.uz, en: fact.en, kg: fact.kg, n: r1(vol / fact.kg) } } };
}
function delWorkout(ctx) {
  const cl = clientOf(ctx, ctx.body.cid);
  const w = workoutOf(cl, ctx.body);
  return db.tx(() => { db.run('DELETE FROM workout_sets WHERE workout_id = ?', w.id); db.run('DELETE FROM workouts WHERE id = ?', w.id); return { ok: true }; });
}

// ================= напоминания по расписанию =================
/** Кому что напомнить сейчас (час hh по Ташкенту): в обед — план дня и белок, вечером — добран ли белок,
    в воскресенье вечером — итоги недели (ещё и в «Новости»). Push — только тем, кто включил уведомления. */
function due(c, T, hh) {
  const out = [];
  const lunch = hh >= 13 && hh < 16, eve = hh >= 20 && wdOf(T) !== 0, week = hh >= 19 && wdOf(T) === 0;
  if (!lunch && !eve && !week) return out;
  const pushPhones = new Set(db.all('SELECT DISTINCT phone FROM push_subs').map((r) => r.phone));
  const cls = db.all('SELECT * FROM clients WHERE fit_at IS NOT NULL AND fit_remind = 1 AND deleted_at IS NULL AND demo = 0');
  for (const cl of cls) {
    const phone = sms.normPhone(cl.phone), hasPush = phone && pushPhones.has(phone);
    const norm = normOf(cl);
    if (week && !db.get("SELECT 1 FROM fit_pings WHERE client_id = ? AND kind = 'week' AND ref = ?", cl.id, T)) {
      const wk = weekOf(cl, T, norm);
      // за неделю ничего не записано — молчим, но отмечаем, чтобы не пересчитывать каждую минуту
      out.push(wk.logged || wk.workouts || wk.weight !== null ? { cl, kind: 'week', ref: T, inbox: true, title: 'Итоги недели', body: weekText(wk, norm) } : { cl, kind: 'week', ref: T, silent: true });
      continue;
    }
    if (!hasPush || !norm) continue;
    const kind = lunch ? 'lunch' : eve ? 'eve' : null;
    if (!kind || db.get('SELECT 1 FROM fit_pings WHERE client_id = ? AND kind = ? AND ref = ?', cl.id, kind, T)) continue;
    const t = dayTotal(cl, T), lo = norm.protein[0];
    if (kind === 'lunch') {
      out.push({ cl, kind, ref: T, title: 'План на сегодня', body: t.kcal > 0
        ? `${nf(norm.kcal)} ккал и ${lo} г белка на сегодня. Уже записано ${nf(t.kcal)} ккал и ${Math.round(t.p)} г белка. В обед добавьте белок — курица, рыба, творог или яйца.`
        : `${nf(norm.kcal)} ккал и ${lo} г белка на сегодня. В обед добавьте белок — курица, рыба, творог или яйца.` });
    } else {
      const rest = lo - Math.round(t.p);
      out.push({ cl, kind, ref: T, title: 'Белок за день', body: !t.kcal ? 'Сегодня ещё ничего не записано. Запишите еду, и мы покажем итог дня.'
        : rest <= Math.round(lo * 0.1) ? `Белок добран — ${Math.round(t.p)} из ${lo} г. Отличный день!`
          : `Белка ${Math.round(t.p)} из ${lo} г, не хватает ${rest} г. Например, 200 г творога — это ещё 34 г.` });
    }
  }
  return out;
}
function weekText(wk, norm) {
  const s = [];
  if (wk.logged) s.push(`Еда записана в ${wk.logged} из 7 дней, в среднем ${nf(wk.kcal)} ккал и ${wk.p} г белка в день.`);
  if (wk.logged && wk.inTarget !== null) s.push(`Дней в цели — ${wk.inTarget}.`);
  if (wk.weight !== null) s.push(wk.weightPrev !== null ? `Вес ${kgs(wk.weight)} кг (${wk.weight - wk.weightPrev < 0 ? '−' : '+'}${kgs(wk.weight - wk.weightPrev)} к прошлой неделе).` : `Вес ${kgs(wk.weight)} кг.`);
  s.push(`Тренировок — ${wk.workouts}.`);
  s.push(`Цель на неделю — ${nextGoal(wk, norm)}.`);
  return s.join(' ');
}
async function tick(c, T, hh) {
  let n = 0;
  for (const x of due(c, T, hh)) {
    try { db.run('INSERT INTO fit_pings(client_id, kind, ref, created_at) VALUES (?,?,?,?)', x.cl.id, x.kind, x.ref, nowIso()); } catch (_) { continue; }
    if (x.silent) continue;
    if (x.inbox) { const row = notices.add(x.cl.id, { kind: 'fitweek', ref: x.ref, title: x.title, body: x.body }); if (row) { await notices.deliver(row); n++; } continue; }
    const lang = x.cl.lang;
    await notices.pushTo(sms.normPhone(x.cl.phone), { title: i18n.tr(x.title, lang), body: i18n.tr(x.body, lang), url: '/', tag: 'fit:' + x.kind, lang: { uz: 'uz', uzc: 'uz-Cyrl', en: 'en' }[lang] || 'ru' });
    n++;
  }
  return n;
}

// ================= для владельца =================
/** Кто пользуется трекером: подписка (есть сейчас, была, не было), когда начал, последняя запись, push. */
function users(ctx) {
  dom.owner(ctx.me);
  const T = time.today(), c = dom.cfg(), wk = time.addDays(T, -6);
  const pushPhones = new Set(db.all('SELECT DISTINCT phone FROM push_subs').map((r) => r.phone));
  const list = db.all('SELECT * FROM clients WHERE fit_at IS NOT NULL AND deleted_at IS NULL AND demo = 0 ORDER BY fit_at DESC').map((cl) => {
    const subs = db.all('SELECT * FROM subs WHERE client_id = ? AND deleted_at IS NULL', cl.id);
    const live = subs.some((s) => { const ds = dom.eatDaysOf(s, c); return ds.length && ds[ds.length - 1] >= T && !(s.stop_at && s.stop_at <= T); });
    const last = [
      db.get('SELECT max(created_at) AS t FROM food_logs WHERE client_id = ?', cl.id).t, db.get('SELECT max(started_at) AS t FROM workouts WHERE client_id = ?', cl.id).t,
      db.get('SELECT max(created_at) AS t FROM body_logs WHERE client_id = ?', cl.id).t, db.get('SELECT max(created_at) AS t FROM weights WHERE client_id = ? AND by_client = 1', cl.id).t,
    ].filter(Boolean).sort().pop() || cl.fit_at;
    const days = db.get('SELECT count(DISTINCT date) AS n FROM food_logs WHERE client_id = ? AND date >= ?', cl.id, wk).n;
    return { id: cl.id, name: cl.name, phone: cl.phone, goal: cl.goal, fit_at: cl.fit_at, last, days7: days, sub: live ? 'on' : subs.length ? 'was' : 'none',
      push: pushPhones.has(sms.normPhone(cl.phone)), src: cl.src };
  });
  return { list, total: list.length, nosub: list.filter((x) => x.sub !== 'on').length, active: list.filter((x) => x.last >= wk).length };
}
/** Предложение пользователям трекера (тем, у кого нет подписки, или всем): запись в «Новости» и push. */
function offer(ctx) {
  dom.owner(ctx.me);
  const b = ctx.body;
  const title = V.str(b, 'title', { min: 2, max: 80, label: 'Заголовок' });
  const text = V.str(b, 'body', { min: 2, max: 400, label: 'Текст' });
  const to = V.oneOf(b, 'to', ['nosub', 'all'], { label: 'Кому' });
  const list = users(ctx).list.filter((x) => to === 'all' || x.sub !== 'on');
  if (!list.length) throw err.validation('Некому отправить: пользователей трекера без подписки пока нет');
  const ref = uuid();
  let n = 0;
  for (const x of list) { if (notices.notify(x.id, { kind: 'offer', ref, title, body: text })) n++; }
  auth.audit(ctx.me.id, 'fit_offer', 'notice', ref, 'ok', { to, n });
  return { ok: true, n, push: list.filter((x) => x.push).length };
}

module.exports = {
  state, day, saveProfile, saveProgram, setDays, setRemind, remSave, remDel, remTake, addFood, editFood, delFood, ritmoPart, saveBody, delBody, startWorkout, addSet, delSet, finishWorkout, delWorkout,
  due, tick, users, offer, normOf, ritmoDays, weekOf, weekText, nextGoal, kOf, MEALS,
};
