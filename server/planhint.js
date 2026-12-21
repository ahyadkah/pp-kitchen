'use strict';
// Рацион под новый вес (1.56.0). Клиент похудел или набрал, и рацион, подобранный при прежнем весе, к норме калорий
// уже не подходит — предлагаем подходящий. Клиенту: карточка в кабинете и трекере, запись в «Новостях»
// (вес записал менеджер — ещё и push). Сотрудникам: строка в карточке клиента.
//   Похудеть — вес снизился, норма теперь ниже: рацион полегче. Набрать массу — вес вырос, норма выше: посытнее.
//     В обратную сторону не советуем: худеющему, который набирает, рацион посытнее не нужен.
//   Держать вес — норма по формуле идёт за весом, но если вес уходит, значит рацион его не держит: вырос на 2 кг —
//     полегче, снизился на 2 кг — посытнее (по двум последним взвешиваниям, чтобы не реагировать на один скачок).
// Запас 100 ккал: рацион «перестал подходить», только когда норма ушла от него ещё на 100 ккал дальше, чем при выборе, —
// совет не скачет туда-сюда от колебаний веса.
const db = require('./db');
const time = require('./time');
const dom = require('./domain');
const notices = require('./notices');
const { err, V } = require('./util');

const H = 100, KEEP_KG = 2;
const kc = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const kgs = (v) => String(Math.round(Math.abs(v) * 10) / 10).replace('.', ',');
const change = () => require('./change');

/** На сколько ккал норма target ушла от тех, при которых выбрали бы рацион калорийностью kcal (0 — его и выбрали бы).
    Сравниваем калории, а не ключ: рационы одной калорийности для нормы равноценны. */
function gap(plans, target, goal, kcal) {
  for (let d = 0; d <= 2000; d += 10) if (dom.pickAt(plans, target - d, goal).kcal === kcal || dom.pickAt(plans, target + d, goal).kcal === kcal) return d;
  return Infinity;
}

/** Подписка, у которой ещё можно сменить рацион: последняя в цепочке смен, не пробная, не остановлена. Самая ранняя. */
function subFor(clientId, c) {
  const rows = db.all('SELECT * FROM subs WHERE client_id = ? AND deleted_at IS NULL AND next_id IS NULL AND trial = 0 AND demo = 0 AND stop_at IS NULL', clientId);
  return rows.map((s) => ({ s, ch: change().changeable(s, c) })).filter((x) => x.ch && change().payOf(x.s) !== 'partial')
    .sort((a, b) => a.ch.D.localeCompare(b.ch.D))[0] || null;
}
/** Вес, при котором выбрали рацион: последнее взвешивание не позже дня покупки или смены рациона, иначе первое. */
function baseOf(clientId, s) {
  const d = time.businessDate(Date.parse(s.plan_at || s.created_at));
  return db.get('SELECT date, kg FROM weights WHERE client_id = ? AND date <= ? ORDER BY date DESC LIMIT 1', clientId, d)
    || db.get('SELECT date, kg FROM weights WHERE client_id = ? ORDER BY date LIMIT 1', clientId);
}

/** Совет для клиента cl (строка из clients) или null. skipped — клиент ответил «Не сейчас» на этот же совет. */
function compute(cl, c = dom.cfg(), x = subFor(cl.id, c)) {
  if (!x || !(cl.weight_kg > 0)) return null;
  const { s, ch } = x;
  const n = dom.kcalNorm(cl, c); if (!n) return null;
  const plans = n.plans, cur = plans.find((p) => p.k === s.plan); if (!cur) return null; // Duo, Morning и снятые с продажи — не трогаем
  const base = baseOf(cl.id, s); if (!base) return null;
  const now = +cl.weight_kg, d = Math.round((now - base.kg) * 10) / 10;
  let rec = null, why = '';
  if (n.goal === 'keep') {
    if (Math.abs(d) < KEEP_KG) return null;
    const last2 = db.all('SELECT kg FROM weights WHERE client_id = ? AND date > ? ORDER BY date DESC LIMIT 2', cl.id, base.date);
    if (last2.length < 2 || !last2.every((w) => (w.kg - base.kg) * Math.sign(d) >= KEEP_KG)) return null;
    if (d > 0 && n.bmi < 18.5) return null; // при недостатке веса рацион полегче не советуем
    rec = d > 0 ? [...plans].reverse().find((p) => p.kcal <= cur.kcal - H) : plans.find((p) => p.kcal >= cur.kcal + H);
    if (!rec) return null;
    why = cl.goal === 'lose' && d < 0 ? `Вес снизился на ${kgs(d)} кг, ИМТ ниже 18,5 — худеть дальше не советуем.`
      : d > 0 ? `Вес вырос на ${kgs(d)} кг — для цели «Держать вес» рацион великоват.` : `Вес снизился на ${kgs(d)} кг — для цели «Держать вес» рациона не хватает.`;
  } else {
    rec = n.best;
    if (n.goal === 'lose' ? !(rec.kcal < cur.kcal && d < 0) : !(rec.kcal > cur.kcal && d > 0)) return null;
    const nb = dom.kcalNorm({ ...cl, weight_kg: base.kg }, c);
    if (!nb || nb.goal !== n.goal) return null;
    const g0 = gap(plans, nb.target, n.goal, cur.kcal), g1 = gap(plans, n.target, n.goal, cur.kcal);
    if (g1 < H || g1 - g0 < H) return null; // рацион ещё подходит или так же не подходил и при выборе (взяли сознательно)
    why = `${n.goal === 'lose' ? 'Вы похудели на' : 'Вы набрали'} ${kgs(d)} кг — норма теперь около ${kc(n.target)} ккал.`;
  }
  const key = `${s.id}:${rec.k}`;
  return {
    sub_id: s.id, from: ch.D, eve: ch.E, goal: n.goal, kg: now, base_kg: base.kg, base_date: base.date, target: n.target,
    plan: cur.k, name: dom.PLAN_N[cur.k], kcal: cur.kcal, rec: rec.k, rec_name: dom.PLAN_N[rec.k], rec_kcal: rec.kcal,
    lines: [why, `Вместо «${dom.PLAN_N[cur.k]}» подойдёт «${dom.PLAN_N[rec.k]}» (~${kc(rec.kcal)} ккал).`],
    key, skipped: cl.plan_hint_skip === key,
  };
}

/** Для кабинета и трекера: совет, если клиент его не отложил. */
function of(cl, c = dom.cfg()) {
  const h = compute(cl, c);
  return h && !h.skipped ? h : null;
}
/** Для сотрудников: советы всем клиентам с подпиской (и отложенные — с пометкой). */
function forStaff(c = dom.cfg()) {
  const ids = db.all(`SELECT DISTINCT client_id FROM subs WHERE deleted_at IS NULL AND next_id IS NULL AND trial = 0 AND demo = 0 AND stop_at IS NULL AND start >= ?`, time.addDays(time.today(), -400)).map((r) => r.client_id);
  const out = [];
  for (const id of ids) {
    const cl = db.get('SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL', id);
    const h = cl && compute(cl, c);
    if (h) out.push({ client_id: id, ...h });
  }
  return out;
}
/** После записи веса: появился новый совет — запись в «Новостях» (один раз на подписку и рацион).
    push — вес записал менеджер (клиент сам и так видит карточку в кабинете). Возвращает совет или null. */
function check(clientId, { push = false } = {}) {
  const cl = db.get('SELECT * FROM clients WHERE id = ? AND deleted_at IS NULL', clientId);
  const h = cl && compute(cl);
  if (!h || h.skipped) return h || null;
  const n = { kind: 'planhint', ref: h.key, title: 'Рацион под новый вес', body: `${h.lines.join(' ')} Сменить можно в кабинете: «Подписка» → «Сменить рацион».` };
  if (push) notices.notify(clientId, n); else notices.add(clientId, n);
  return h;
}
/** «Не сейчас» в кабинете: этот совет больше не показываем (новый — для другой подписки или рациона — покажем). */
function skip(ctx) {
  const cl = require('./cabinet').profile(ctx.my, ctx.body.cid);
  const sid = V.id(ctx.body, 'sub_id', { label: 'Подписка' }), k = V.oneOf(ctx.body, 'k', dom.PLANS, { label: 'Рацион' });
  if (!db.get('SELECT 1 FROM subs WHERE id = ? AND client_id = ?', sid, cl.id)) throw err.notFound('Подписка не найдена');
  db.run('UPDATE clients SET plan_hint_skip = ?, updated_at = ? WHERE id = ?', `${sid}:${k}`, time.nowIso(), cl.id);
  dom.bump();
  return { ok: true };
}

module.exports = { compute, of, forStaff, check, skip, gap, H, KEEP_KG };
