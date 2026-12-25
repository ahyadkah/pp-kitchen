'use strict';
// Уведомления клиентов: запись в кабинете и push на телефон (если клиент их включил).
const db = require('./db');
const time = require('./time');
const { uuid } = require('./util');
const sms = require('./sms');
const push = require('./push');
const i18n = require('./i18n');

let log = () => {};
function setLog(fn) { log = fn; }

/** Записать уведомление. С тем же kind и ref второе не создаётся: возвращает null. */
function add(clientId, { kind, ref = '', title, body = '' }) {
  const id = uuid();
  try {
    db.run('INSERT INTO notices(id, client_id, kind, ref, title, body, created_at) VALUES (?,?,?,?,?,?,?)', id, clientId, kind, ref, title, body, time.nowIso());
  } catch (e) { if (/UNIQUE/i.test(e.message)) return null; throw e; }
  return { id, client_id: clientId, kind, ref, title, body };
}

/** Push на все телефоны, где клиент включил уведомления (или только на один — opts.endpoint). Ненужные подписки (404/410) удаляются.
    Возвращает { sent, total }, при ошибке — ещё { status, reason } последней неудачи. */
async function pushTo(phone, data, opts = {}) {
  let subs = phone ? db.all('SELECT * FROM push_subs WHERE phone = ?', phone) : [];
  if (opts.endpoint) subs = subs.filter((s) => s.endpoint === opts.endpoint);
  let ok = 0, bad = null;
  for (const s of subs) {
    let r = { status: 0, reason: '' };
    try { r = await push.sendX(s, data, opts); } catch (e) { r.reason = (e && (e.name === 'TimeoutError' ? 'timeout' : e.message)) || 'error'; }
    const st = r.status;
    if (st >= 200 && st < 300) { ok++; db.run('UPDATE push_subs SET last_ok_at = ?, fails = 0 WHERE id = ?', time.nowIso(), s.id); continue; }
    bad = { status: st, reason: r.reason };
    let host = ''; try { host = new URL(s.endpoint).hostname; } catch (_) { /* неверный адрес */ }
    log(`Push: ${host} ответил ${st || 'нет ответа'}${r.reason ? ' ' + r.reason : ''}`);
    if (st === 404 || st === 410 || st === 400) db.run('DELETE FROM push_subs WHERE id = ?', s.id);
    else if (s.fails >= 9) db.run('DELETE FROM push_subs WHERE id = ?', s.id);
    else db.run('UPDATE push_subs SET fails = fails + 1 WHERE id = ?', s.id);
  }
  return bad && !ok ? { sent: ok, total: subs.length, ...bad } : { sent: ok, total: subs.length };
}

/** Отправить push по уже записанному уведомлению и отметить результат. */
async function deliver(n) {
  if (!n) return null;
  const c = db.get('SELECT phone, lang FROM clients WHERE id = ?', n.client_id);
  const phone = c && sms.normPhone(c.phone), lang = c && c.lang;
  let r = { sent: 0, total: 0 };
  // уведомление хранится по-русски (в кабинете его переводит страница), push уходит на языке клиента
  try { r = await pushTo(phone, { title: i18n.tr(n.title, lang), body: i18n.tr(n.body, lang), url: '/', tag: n.kind + ':' + (n.ref || n.id), lang: { uz: 'uz', uzc: 'uz-Cyrl', en: 'en' }[lang] || 'ru' }); } catch (e) { log('Push: ' + (e && e.message)); }
  db.run('UPDATE notices SET push = ? WHERE id = ?', r.total ? (r.sent ? 'sent' : 'error') : 'none', n.id);
  return r;
}

/** Записать и сразу отправить (без ожидания ответа push-сервиса — запрос клиента не задерживается). */
function notify(clientId, n) {
  const row = add(clientId, n);
  if (row) deliver(row).catch((e) => log('Push: ' + (e && e.message)));
  return row;
}

/** Записать сразу, а push отправить через ms: до этого его можно отменить через retract (курьер нажал «Вернуть»). */
const later = new Map();
function notifyLater(clientId, n, ms) {
  const row = add(clientId, n);
  if (!row) return null;
  const k = `${clientId}|${n.kind}|${n.ref}`;
  clearTimeout(later.get(k));
  const t = setTimeout(() => { later.delete(k); deliver(row).catch((e) => log('Push: ' + (e && e.message))); }, ms);
  if (t.unref) t.unref();
  later.set(k, t);
  return row;
}
/** Убрать уведомление из кабинета и отменить push, если он ещё не ушёл. */
function retract(clientId, kind, ref) {
  const k = `${clientId}|${kind}|${ref}`;
  if (later.has(k)) { clearTimeout(later.get(k)); later.delete(k); }
  db.run('DELETE FROM notices WHERE client_id = ? AND kind = ? AND ref = ?', clientId, kind, ref);
}

module.exports = { add, deliver, notify, notifyLater, pushTo, retract, setLog };
