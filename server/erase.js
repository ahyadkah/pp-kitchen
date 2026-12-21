'use strict';
// Персональные данные: согласие с политикой, запрос клиента на удаление, удаление владельцем, сроки хранения.
// Что и как долго храним — обещано в политике конфиденциальности (server/privacy.js, раздел 8). Меняете здесь — поправьте там.
const db = require('./db');
const dom = require('./domain');
const sms = require('./sms');
const time = require('./time');
const auth = require('./auth');
const { err, uuid } = require('./util');

const ERASED = 'Данные удалены';
const DAY = 86400000;
const nowIso = () => time.nowIso();

/** Согласие с политикой при входе в кабинет: одна запись на номер и редакцию. */
function consent(phone, ip) {
  const ver = require('./privacy').VERSION;
  if (db.get("SELECT 1 FROM consents WHERE phone = ? AND doc = 'privacy' AND ver = ?", phone, ver)) return;
  db.run("INSERT INTO consents(id, phone, doc, ver, at, ip) VALUES (?,?,'privacy',?,?,?)", uuid(), phone, ver, nowIso(), String(ip || '').slice(0, 64));
}

/** Карточки клиента под номером (кроме удалённых и уже стёртых). */
const cardsOf = (phone) => db.all('SELECT * FROM clients WHERE deleted_at IS NULL AND erased_at IS NULL AND demo = 0').filter((c) => sms.normPhone(c.phone) === phone);

/** Клиент в кабинете просит удалить его данные. Без карточки клиента (только вошёл) — стираем сразу то, что есть по номеру. */
function request(ctx) {
  const phone = ctx.my.phone, list = cardsOf(phone), t = nowIso();
  if (!list.length) {
    db.tx(() => { wipePhone(phone); auth.audit(null, 'erase_self', 'phone', '', 'ok'); });
    ctx.clearMyCookie();
    return { ok: true, done: true };
  }
  db.tx(() => {
    for (const c of list) {
      if (c.erase_req_at) continue;
      db.run('UPDATE clients SET erase_req_at = ?, updated_at = ? WHERE id = ?', t, t, c.id);
      db.run('INSERT INTO client_notes(id, client_id, date, text, staff_id, created_at) VALUES (?,?,?,?,NULL,?)', uuid(), c.id, time.today(), 'Клиент попросил удалить его данные (из кабинета). Удалить — в карточке клиента.', t);
      auth.audit(null, 'erase_request', 'client', c.id, 'ok');
    }
    dom.bump();
  });
  return { ok: true, at: list.map((c) => c.erase_req_at).filter(Boolean).sort()[0] || t };
}

/** Владелец отменяет запрос (клиент передумал). */
function cancel(me, id) {
  dom.owner(me);
  const c = db.get('SELECT id FROM clients WHERE id = ? AND erased_at IS NULL', id);
  if (!c) throw err.notFound();
  db.tx(() => { db.run('UPDATE clients SET erase_req_at = NULL, updated_at = ? WHERE id = ?', nowIso(), id); auth.audit(me.id, 'erase_cancel', 'client', id, 'ok'); dom.bump(); });
  return { ok: true };
}

/** Всё, что хранится по номеру телефона, а не по карточке: вход в кабинет, push, коды, согласия, журнал SMS и входов. */
function wipePhone(phone) {
  if (!phone) return;
  db.run('DELETE FROM client_sessions WHERE phone = ?', phone);
  db.run('DELETE FROM push_subs WHERE phone = ?', phone);
  db.run('DELETE FROM client_codes WHERE phone = ?', phone);
  db.run('DELETE FROM consents WHERE phone = ?', phone);
  for (const r of db.all("SELECT id, phone FROM sms_log WHERE phone <> ''")) if (sms.normPhone(r.phone) === phone) db.run("UPDATE sms_log SET phone = '', text = '' WHERE id = ?", r.id);
  db.run("UPDATE audit_log SET object_id = '' WHERE object_type = 'phone' AND object_id = ?", phone);
}

/** Владелец удаляет данные клиента навсегда: карточка обезличивается, трекер, заметки, уведомления и вход стираются.
 *  Суммы подписок, оплат и баланса остаются без имени и телефона — для учёта. */
function erase(me, id, body) {
  dom.owner(me);
  if (!body || body.confirm !== true) throw err.validation('Подтвердите удаление данных клиента');
  const c = db.get('SELECT * FROM clients WHERE id = ?', id);
  if (!c || c.erased_at) throw err.notFound();
  const phone = sms.normPhone(c.phone);
  const t = nowIso();
  return db.tx(() => {
    // все поля карточки — к значениям по умолчанию, кроме служебных и суммы баланса
    const keep = new Set(['id', 'created_at', 'demo', 'deleted_at', 'credit', 'erase_req_at', 'erased_at', 'updated_at', 'name']);
    const sets = [];
    for (const col of db.all('PRAGMA table_info(clients)')) {
      if (keep.has(col.name)) continue;
      sets.push(`${col.name} = ${col.dflt_value != null ? col.dflt_value : (col.notnull ? "''" : 'NULL')}`);
    }
    db.run(`UPDATE clients SET ${sets.join(', ')}, name = ?, sms_off = 1, erase_req_at = NULL, erased_at = ?, deleted_at = COALESCE(deleted_at, ?), updated_at = ? WHERE id = ?`, ERASED, t, t, t, id);
    for (const tb of ['client_notes', 'weights', 'notices', 'reminders', 'body_logs', 'food_logs', 'fit_ritmo', 'workout_sets', 'workouts', 'fit_pings', 'fit_rems']) db.run(`DELETE FROM ${tb} WHERE client_id = ?`, id);
    const subIds = db.all('SELECT id FROM subs WHERE client_id = ?', id).map((r) => r.id);
    db.run("UPDATE subs SET note = '', deleted_at = COALESCE(deleted_at, ?) WHERE client_id = ?", t, id);
    for (const sid of subIds) db.run("UPDATE deliveries SET note = '' WHERE kind = 'ev' AND ref_id = ?", sid);
    db.run("UPDATE balance_ops SET note = '' WHERE client_id = ?", id);
    db.run("UPDATE checkouts SET phone = '' WHERE client_id = ?", id);
    db.run("UPDATE sms_log SET phone = '', text = '' WHERE client_id = ?", id);
    // разовые заказы не привязаны к карточке — находим их по номеру
    if (phone) for (const o of db.all("SELECT id, phone FROM orders WHERE phone <> ''")) {
      if (sms.normPhone(o.phone) === phone) db.run("UPDATE orders SET who = ?, phone = '', addr = '', note = '', lat = NULL, lng = NULL WHERE id = ?", ERASED, o.id);
    }
    // вход в кабинет и push — по номеру: стираем, если под этим номером не осталось других карточек (семья с одним телефоном)
    if (phone && !cardsOf(phone).length) wipePhone(phone);
    auth.audit(me.id, 'client_erase', 'client', id, 'ok');
    dom.bump();
    return { ok: true };
  });
}

/** Раз в сутки: сроки хранения из политики. Коды входа (3 дня) чистит cabinet.requestCode, копии — system.prune. */
function retention() {
  const ago = (d) => new Date(time.nowMs() - d * DAY).toISOString();
  const n = (r) => (r && r.changes) || 0;
  return {
    sms: n(db.run('DELETE FROM sms_log WHERE created_at < ?', ago(365))),
    audit: n(db.run('DELETE FROM audit_log WHERE at < ?', ago(400))),
    sessions: n(db.run('DELETE FROM client_sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)', ago(30), ago(30))),
    staffSessions: n(db.run('DELETE FROM sessions WHERE expires_at < ?', ago(30))),
  };
}
function retentionIfDue(log = () => {}) {
  const T = time.today();
  if (db.getMeta('retention_day') === T) return null;
  db.setMeta('retention_day', T);
  const r = retention();
  if (r.sms || r.audit || r.sessions || r.staffSessions) log(`Сроки хранения: удалено SMS ${r.sms}, записей журнала ${r.audit}, старых входов ${r.sessions + r.staffSessions}`);
  return r;
}

module.exports = { consent, request, cancel, erase, retention, retentionIfDue, ERASED };
