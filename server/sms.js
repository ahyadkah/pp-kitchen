'use strict';
// SMS через шлюз Eskiz.uz (notify.eskiz.uz).
// Логин и пароль кабинета Eskiz — только в переменных Railway: PP_SMS_EMAIL и PP_SMS_PASSWORD,
// имя отправителя — PP_SMS_FROM (по умолчанию 4546, общий номер Eskiz). В базе их нет.
// Пока переменные не заданы, программа работает в тестовом режиме: сообщения пишутся в журнал, но не уходят.

const TIMEOUT = 15000;
let token = null;

const base = () => (process.env.PP_SMS_URL || 'https://notify.eskiz.uz/api').replace(/\/$/, '');
function mode() { return process.env.PP_SMS_EMAIL && process.env.PP_SMS_PASSWORD ? 'live' : 'test'; }
function sender() { return process.env.PP_SMS_FROM || '4546'; }

/** Номер для шлюза: 998XXXXXXXXX. Принимает «+998 90 123 45 67», «90 123 45 67», «8 90…» не принимает. */
function normPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (d.length === 9) return '998' + d;
  if (d.length === 12 && d.startsWith('998')) return d;
  return null;
}
/** Сколько SMS займёт текст: кириллица — 70 знаков в одном, 67 в каждом при длинном; латиница — 160 и 153. */
function segments(text) {
  const t = String(text || ''), uni = /[^\x00-\x7F]/.test(t), one = uni ? 70 : 160, part = uni ? 67 : 153;
  return t.length <= one ? 1 : Math.ceil(t.length / part);
}

async function call(method, path, fields) {
  const opt = { method, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) };
  if (token) opt.headers.Authorization = 'Bearer ' + token;
  if (fields) { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, String(v)); opt.body = f; }
  const r = await fetch(base() + path, opt);
  let j = null; try { j = await r.json(); } catch (_) { /* не JSON */ }
  return { status: r.status, j };
}
async function login() {
  token = null;
  const r = await call('POST', '/auth/login', { email: process.env.PP_SMS_EMAIL, password: process.env.PP_SMS_PASSWORD });
  const t = r.j && r.j.data && r.j.data.token;
  if (r.status >= 300 || !t) throw new Error('Eskiz не принял логин и пароль — проверьте PP_SMS_EMAIL и PP_SMS_PASSWORD');
  token = t;
}
/** Запрос с токеном: при первом обращении входим, на 401 — входим заново один раз. */
async function authed(method, path, fields) {
  if (!token) await login();
  let r = await call(method, path, fields);
  if (r.status === 401) { await login(); r = await call(method, path, fields); }
  return r;
}

/** Отправить SMS. Возвращает { status: 'test' | 'sent', id } или бросает ошибку с понятным текстом. */
async function send(phone, text) {
  const to = normPhone(phone);
  if (!to) throw new Error('Неверный номер телефона');
  if (mode() === 'test') return { status: 'test', id: '' };
  const r = await authed('POST', '/message/sms/send', { mobile_phone: to, message: text, from: sender() });
  const ok = r.status < 300 && r.j && (r.j.id || r.j.status === 'waiting' || (r.j.data && r.j.data.id));
  if (!ok) {
    const m = r.j && (r.j.message || (r.j.data && r.j.data.message));
    throw new Error('Eskiz: ' + (typeof m === 'string' ? m : 'ошибка ' + r.status));
  }
  return { status: 'sent', id: String(r.j.id || (r.j.data && r.j.data.id) || '') };
}
/** Остаток на счёте Eskiz; в тестовом режиме — null. */
async function balance() {
  if (mode() === 'test') return null;
  const r = await authed('GET', '/user/get-limit');
  const b = r.j && r.j.data && r.j.data.balance;
  return typeof b === 'number' ? b : (b != null && Number.isFinite(+b) ? +b : null);
}
function resetToken() { token = null; }

module.exports = { mode, sender, normPhone, segments, send, balance, resetToken };
