'use strict';
// Бизнес-время: Asia/Tashkent, UTC+5 без перехода на летнее время (DAT-01).
// Часовой пояс сервера и устройства не влияет на бизнес-день.

const OFFSET_MS = 5 * 3600 * 1000;
const DAY_MS = 86400000;
let testOffsetMs = 0;

function nowMs() { return Date.now() + testOffsetMs; }
function nowIso() { return new Date(nowMs()).toISOString(); }

/** Бизнес-дата Ташкента для момента (по умолчанию — сейчас по серверу). */
function businessDate(ms) {
  const t = ms === undefined ? nowMs() : (typeof ms === 'string' ? Date.parse(ms) : ms);
  return new Date(t + OFFSET_MS).toISOString().slice(0, 10);
}
function today() { return businessDate(); }

/** Полночь бизнес-дня в UTC ISO. */
function dayStartIso(date) {
  return new Date(Date.parse(date + 'T00:00:00Z') - OFFSET_MS).toISOString();
}
/** Момент «дата + часы:минуты по Ташкенту» в UTC ISO. */
function tashkentIso(date, hh, mm) {
  return new Date(Date.parse(date + 'T00:00:00Z') - OFFSET_MS + (hh * 60 + (mm || 0)) * 60000).toISOString();
}

function addDays(date, n) {
  const d = new Date(Date.parse(date + 'T00:00:00Z') + n * DAY_MS);
  return d.toISOString().slice(0, 10);
}
/** a − b в днях. */
function diffDays(a, b) {
  return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY_MS);
}
function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(s + 'T00:00:00Z');
  if (Number.isNaN(t)) return false;
  return new Date(t).toISOString().slice(0, 10) === s;
}
/** Понедельник недели, содержащей дату. */
function weekStart(date) {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay(); // 0 = вс
  const shift = dow === 0 ? -6 : 1 - dow;
  return addDays(date, shift);
}
/** Отсечение недельного отчёта: суббота 19:00 Ташкента (REP-09). */
function weekCutoffIso(monday) { return tashkentIso(addDays(monday, 5), 19, 0); }

function maxDate(...ds) { let m = null; for (const d of ds) if (d && (!m || d > m)) m = d; return m; }
function minDate(...ds) { let m = null; for (const d of ds) if (d && (!m || d < m)) m = d; return m; }

// Управляемые часы — только для приёмочной среды (PP_ALLOW_TEST_CLOCK=1).
function setTestNow(iso) {
  if (iso === null) { testOffsetMs = 0; return; }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new Error('bad time');
  testOffsetMs = t - Date.now();
}
function getTestOffset() { return testOffsetMs; }

module.exports = {
  OFFSET_MS, DAY_MS, nowMs, nowIso, businessDate, today, dayStartIso, tashkentIso, addDays, diffDays,
  isValidDate, weekStart, weekCutoffIso, maxDate, minDate, setTestNow, getTestOffset,
};
