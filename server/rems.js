'use strict';
// Свои напоминания клиента: витамины, БАДы, лекарства, протеин. Расписание, список «на сегодня» с отметкой «принял»
// и push в нужное время (планировщик раз в минуту, круглые сутки — не зависит от уведомлений кабинета).
const db = require('./db');
const time = require('./time');
const { err, uuid, V } = require('./util');
const sms = require('./sms');
const notices = require('./notices');
const i18n = require('./i18n');
const auth = require('./auth');

const FREQ = ['day', 'alt', 'wd', 'week'];
const MAX = 20; // напоминаний у одного клиента
const nowIso = () => time.nowIso();
/** Время по Ташкенту «ЧЧ:ММ». */
const hmNow = () => new Date(time.nowMs() + time.OFFSET_MS).toISOString().slice(11, 16);
const isoWd = (d) => ((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
const toMin = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);

function rowOut(r) {
  return { id: r.id, name: r.name, dose: r.dose, times: r.times.split(','), freq: r.freq, wdays: r.wdays ? r.wdays.split(',').map(Number) : [], start: r.start_date, end: r.end_date || null };
}
/** Нужен ли приём в этот день. */
function dueOn(r, d) {
  if (d < r.start_date || (r.end_date && d > r.end_date)) return false;
  if (r.freq === 'alt') return time.diffDays(d, r.start_date) % 2 === 0;
  if (r.freq === 'wd') return isoWd(d) <= 5;
  if (r.freq === 'week') return r.wdays.split(',').map(Number).includes(isoWd(d));
  return true;
}
/** Приёмы на день: [{ id, name, dose, time, taken }] по времени. */
function dayOf(clientId, d) {
  const rows = db.all('SELECT * FROM fit_rems WHERE client_id = ?', clientId).filter((r) => dueOn(r, d));
  if (!rows.length) return [];
  const marks = new Map(db.all(`SELECT rem_id, time, taken_at FROM fit_rem_marks WHERE date = ? AND rem_id IN (${rows.map(() => '?').join(',')})`, d, ...rows.map((r) => r.id))
    .map((m) => [m.rem_id + '|' + m.time, m.taken_at]));
  const out = [];
  for (const r of rows) for (const t of r.times.split(',')) out.push({ id: r.id, name: r.name, dose: r.dose, time: t, taken: !!marks.get(r.id + '|' + t) });
  return out.sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name));
}
function list(clientId) { return db.all('SELECT * FROM fit_rems WHERE client_id = ? ORDER BY created_at', clientId).map(rowOut); }

function readTimes(b) {
  const raw = Array.isArray(b.times) ? b.times : String(b.times || '').split(',');
  const ts = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))].sort();
  if (!ts.length) throw err.validation('Укажите время приёма', { times: 'required' });
  if (ts.length > 6) throw err.validation('Не больше 6 приёмов в день', { times: 'range' });
  if (ts.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw err.validation('Время в формате 08:30', { times: 'format' });
  return ts.join(',');
}
/** Добавить или изменить напоминание. */
function save(ctx, clientOf) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body, T = time.today();
  const name = V.str(b, 'name', { min: 1, max: 60, label: 'Название' });
  const dose = V.str(b, 'dose', { max: 40, label: 'Доза', required: false }) || '';
  const times = readTimes(b);
  const freq = V.oneOf(b, 'freq', FREQ, { label: 'Как часто', required: false, def: 'day' }) || 'day';
  let wdays = '';
  if (freq === 'week') {
    const w = [...new Set((Array.isArray(b.wdays) ? b.wdays : String(b.wdays || '').split(',')).map((x) => String(x).trim()).filter(Boolean).map(Number))];
    if (!w.length || w.some((n) => !Number.isInteger(n) || n < 1 || n > 7)) throw err.validation('Отметьте дни недели', { wdays: 'required' });
    wdays = w.sort().join(',');
  }
  const start = b.start ? V.date(b, 'start', { label: 'Начало курса' }) : T;
  const end = b.end ? V.date(b, 'end', { label: 'Конец курса' }) : null;
  if (end && end < start) throw err.validation('Конец курса раньше начала', { end: 'range' });
  const t = nowIso();
  if (b.id) {
    const r = db.get('SELECT * FROM fit_rems WHERE id = ? AND client_id = ?', String(b.id), cl.id);
    if (!r) throw err.notFound('Напоминание не найдено');
    db.run('UPDATE fit_rems SET name = ?, dose = ?, times = ?, freq = ?, wdays = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?', name, dose, times, freq, wdays, start, end, t, r.id);
    return { ok: true, rem: rowOut(db.get('SELECT * FROM fit_rems WHERE id = ?', r.id)) };
  }
  if (db.get('SELECT count(*) AS n FROM fit_rems WHERE client_id = ?', cl.id).n >= MAX) throw err.validation(`Не больше ${MAX} напоминаний`, { name: 'range' });
  const id = uuid();
  db.run('INSERT INTO fit_rems(id, client_id, name, dose, times, freq, wdays, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, cl.id, name, dose, times, freq, wdays, start, end, t, t);
  // время уже прошло сегодня — не присылаем запоздалый push за то, что клиент только что внёс
  const now = hmNow();
  if (start === T) for (const tm of times.split(',')) if (tm <= now) db.run('INSERT OR IGNORE INTO fit_rem_marks(rem_id, date, time, sent_at) VALUES (?,?,?,?)', id, T, tm, t);
  auth.audit(null, 'fit_rem', 'client', cl.id, 'ok', { freq, n: times.split(',').length });
  return { ok: true, rem: rowOut(db.get('SELECT * FROM fit_rems WHERE id = ?', id)) };
}
function del(ctx, clientOf) {
  const cl = clientOf(ctx, ctx.body.cid);
  const r = db.get('SELECT id FROM fit_rems WHERE id = ? AND client_id = ?', String(ctx.body.id || ''), cl.id);
  if (!r) throw err.notFound('Напоминание не найдено');
  db.tx(() => { db.run('DELETE FROM fit_rem_marks WHERE rem_id = ?', r.id); db.run('DELETE FROM fit_rems WHERE id = ?', r.id); });
  return { ok: true };
}
/** «Принял» (или отменить отметку) — за сегодня или вчера. */
function take(ctx, clientOf) {
  const cl = clientOf(ctx, ctx.body.cid), b = ctx.body, T = time.today();
  const r = db.get('SELECT * FROM fit_rems WHERE id = ? AND client_id = ?', String(b.id || ''), cl.id);
  if (!r) throw err.notFound('Напоминание не найдено');
  const d = b.date ? V.date(b, 'date', { label: 'Дата' }) : T;
  if (d !== T && d !== time.addDays(T, -1)) throw err.validation('Отметить можно за сегодня или вчера', { date: 'range' });
  const tm = String(b.time || '');
  if (!r.times.split(',').includes(tm) || !dueOn(r, d)) throw err.validation('Такого приёма нет в расписании', { time: 'range' });
  if (b.undo) db.run('UPDATE fit_rem_marks SET taken_at = NULL WHERE rem_id = ? AND date = ? AND time = ?', r.id, d, tm);
  else db.run(`INSERT INTO fit_rem_marks(rem_id, date, time, taken_at) VALUES (?,?,?,?)
    ON CONFLICT(rem_id, date, time) DO UPDATE SET taken_at = excluded.taken_at`, r.id, d, tm, nowIso());
  return { ok: true, day: dayOf(cl.id, d) };
}
/** Раз в минуту: push тем, у кого подошло время приёма (не позже 30 минут после — после перерыва не шлём пачку старых). */
async function tick() {
  const T = time.today(), now = hmNow(), nm = toMin(now);
  const rows = db.all(`SELECT r.*, c.phone, c.lang FROM fit_rems r JOIN clients c ON c.id = r.client_id
    WHERE c.deleted_at IS NULL AND r.start_date <= ? AND (r.end_date IS NULL OR r.end_date >= ?)`, T, T).filter((r) => dueOn(r, T));
  let n = 0;
  for (const r of rows) {
    for (const tm of r.times.split(',')) {
      const m = toMin(tm);
      if (m > nm || nm - m > 30) continue;
      const mk = db.get('SELECT sent_at, taken_at FROM fit_rem_marks WHERE rem_id = ? AND date = ? AND time = ?', r.id, T, tm);
      if (mk && (mk.sent_at || mk.taken_at)) continue;
      db.run(`INSERT INTO fit_rem_marks(rem_id, date, time, sent_at) VALUES (?,?,?,?)
        ON CONFLICT(rem_id, date, time) DO UPDATE SET sent_at = excluded.sent_at`, r.id, T, tm, nowIso());
      const lang = r.lang, body = r.dose ? `Пора принять: «${r.name}», «${r.dose}». Отметьте в кабинете, когда примете.` : `Пора принять: «${r.name}». Отметьте в кабинете, когда примете.`;
      try {
        await notices.pushTo(sms.normPhone(r.phone), { title: i18n.tr(`Напоминание · ${tm}`, lang), body: i18n.tr(body, lang), url: '/my', tag: `rem:${r.id}:${tm}`, lang: { uz: 'uz', uzc: 'uz-Cyrl', en: 'en' }[lang] || 'ru' });
        n++;
      } catch (_) { /* нет подписки или ошибка сервиса — отметка уже стоит, повторять не будем */ }
    }
  }
  return n;
}

module.exports = { FREQ, dueOn, dayOf, list, save, del, take, tick, hmNow };
