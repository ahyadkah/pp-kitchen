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

/** Push на все телефоны, где клиент включил уведомления. Ненужные подписки (404/410) удаляются. */
async function pushTo(phone, data) {
  const subs = phone ? db.all('SELECT * FROM push_subs WHERE phone = ?', phone) : [];
  let ok = 0;
  for (const s of subs) {
    let st = 0;
    try { st = await push.send(s, data); } catch (e) { log('Push: ' + (e && e.message)); }
    if (st >= 200 && st < 300) { ok++; db.run('UPDATE push_subs SET last_ok_at = ?, fails = 0 WHERE id = ?', time.nowIso(), s.id); }
    else if (st === 404 || st === 410 || st === 400) db.run('DELETE FROM push_subs WHERE id = ?', s.id);
    else if (s.fails >= 9) db.run('DELETE FROM push_subs WHERE id = ?', s.id);
    else db.run('UPDATE push_subs SET fails = fails + 1 WHERE id = ?', s.id);
  }
  return { sent: ok, total: subs.length };
}

/** Отправить push по уже записанному уведомлению и отметить результат. */
async function deliver(n) {
  if (!n) return null;
  const c = db.get('SELECT phone, lang FROM clients WHERE id = ?', n.client_id);
  const phone = c && sms.normPhone(c.phone), lang = c && c.lang;
  let r = { sent: 0, total: 0 };
  // уведомление хранится по-русски (в кабинете его переводит страница), push уходит на языке клиента
  try { r = await pushTo(phone, { title: i18n.tr(n.title, lang), body: i18n.tr(n.body, lang), url: '/my', tag: n.kind + ':' + (n.ref || n.id), lang: { uz: 'uz', uzc: 'uz-Cyrl', en: 'en' }[lang] || 'ru' }); } catch (e) { log('Push: ' + (e && e.message)); }
  db.run('UPDATE notices SET push = ? WHERE id = ?', r.total ? (r.sent ? 'sent' : 'error') : 'none', n.id);
  return r;
}

/** Записать и сразу отправить (без ожидания ответа push-сервиса — запрос клиента не задерживается). */
function notify(clientId, n) {
  const row = add(clientId, n);
  if (row) deliver(row).catch((e) => log('Push: ' + (e && e.message)));
  return row;
}

module.exports = { add, deliver, notify, pushTo, setLog };
