'use strict';
// Telegram-бот владельца (2.7.0): каждый вечер присылает итоги дня (server/digest.js), по /today — сразу.
// Ключ бота — переменная PP_TG_TOKEN (Railway → Variables), его выдаёт @BotFather. Чат подключается одноразовой
// ссылкой из «Настроек» (t.me/<бот>?start=<код>, действует 15 минут). Входящие сообщения забираем getUpdates
// раз в минуту, а пока «Настройки» ждут подключения — каждые 3 секунды. Webhook не нужен: в Telegram настраивать
// ничего, кроме самого бота. Ключ бота не попадает ни в журнал, ни в ответы API.
const crypto = require('node:crypto');
const db = require('./db');
const time = require('./time');
const auth = require('./auth');
const i18n = require('./i18n');
const { err, V } = require('./util');
const digest = require('./digest');

const LINK_MS = 15 * 60000;
const AT_DEF = '22:30';
// время вечерней сводки: с 18:00 до 23:30, каждые полчаса
const TIMES = Array.from({ length: 12 }, (_, i) => `${String(18 + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
const token = () => String(process.env.PP_TG_TOKEN || '').trim();
const on = () => /^\d{5,}:[\w-]{20,}$/.test(token());
const base = () => String(process.env.PP_TG_URL || 'https://api.telegram.org').replace(/\/$/, '');
const hide = (s) => (token() ? String(s || '').split(token()).join('…') : String(s || ''));

class TgError extends Error { constructor(msg, code, params) { super(msg); this.code = code || 0; this.params = params || {}; } }
async function call(method, params = {}) {
  let r, j = null;
  try {
    r = await fetch(`${base()}/bot${token()}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(15000) });
    j = await r.json().catch(() => null);
  } catch (e) { throw new TgError(e && e.name === 'TimeoutError' ? 'Telegram не ответил за 15 секунд' : 'Нет связи с Telegram'); }
  if (!j || !j.ok) throw new TgError(hide((j && j.description) || `Telegram: HTTP ${r.status}`), (j && j.error_code) || r.status, j && j.parameters);
  return j.result;
}

// ---------- бот и настройки ----------
let bot = null; // { username, tok } — getMe, пока не сменили ключ
async function botName() {
  if (bot && bot.tok === token()) return bot.username;
  const r = await call('getMe');
  bot = { username: r.username, tok: token() };
  return bot.username;
}
const at = () => (TIMES.includes(db.getMeta('tg_at')) ? db.getMeta('tg_at') : AT_DEF);
function pending() {
  try { const L = JSON.parse(db.getMeta('tg_link') || 'null'); return L && L.exp > time.nowMs() ? L : null; } catch (_) { return null; }
}
const chats = () => db.all('SELECT * FROM tg_chats ORDER BY created_at');
const chatOf = (id) => db.get('SELECT * FROM tg_chats WHERE chat_id = ?', String(id));
const pub = (x) => ({ id: x.chat_id, title: x.title, kind: x.kind, lang: x.lang, created_at: x.created_at, last_ok_at: x.last_ok_at, last_error: x.last_error });
function owner(me) { if (!me || me.role !== 'owner') throw err.forbidden('Доступно только владельцу'); }
let pollError = null;

async function state(me) {
  owner(me);
  const out = { on: on(), at: at(), times: TIMES, last: db.getMeta('tg_last') || null, chats: chats().map(pub), pending: !!pending() };
  if (out.on) { try { out.bot = await botName(); } catch (e) { out.error = e.message; } }
  if (pollError) out.pollError = pollError;
  return out;
}
/** Одноразовая ссылка: нажали в Telegram «Старт» — этот чат подключён. */
async function link(me, body) {
  owner(me);
  if (!on()) throw err.conflict('tg_off', 'Бот не подключён: добавьте PP_TG_TOKEN в Railway → Variables');
  let name;
  try { name = await botName(); } catch (e) { throw err.conflict('tg_error', 'Telegram: ' + e.message); }
  const lang = i18n.norm(body && body.lang);
  const code = crypto.randomBytes(12).toString('base64url');
  db.setMeta('tg_link', JSON.stringify({ code, exp: time.nowMs() + LINK_MS, staff: me.id, lang }));
  auth.audit(me.id, 'tg_link', 'tg', '', 'ok', { lang });
  return { url: `https://t.me/${name}?start=${code}`, group: `https://t.me/${name}?startgroup=${code}`, mins: LINK_MS / 60000 };
}
/** «Настройки» ждут подключения: забрать сообщения сейчас. */
async function check(me) { owner(me); await poll(); return state(me); }
function setAt(me, body) {
  owner(me);
  const v = V.oneOf(body, 'at', TIMES, { label: 'Время' });
  db.setMeta('tg_at', v);
  auth.audit(me.id, 'tg_at', 'tg', '', 'ok', { at: v });
  return { ok: true, at: v };
}
async function remove(me, body) {
  owner(me);
  const x = chatOf(V.str(body, 'id', { label: 'Чат', max: 40, required: true }));
  if (!x) throw err.notFound('Этот чат уже отключён');
  db.run('DELETE FROM tg_chats WHERE chat_id = ?', x.chat_id);
  auth.audit(me.id, 'tg_remove', 'tg', x.chat_id, 'ok', null);
  await say(x.chat_id, x.lang, 'Сводка отключена. Подключить снова можно в программе: Настройки → Сводка в Telegram.').catch(() => {});
  return { ok: true };
}
/** «Прислать сейчас»: итоги на эту минуту во все подключённые чаты. */
async function sendNow(me) {
  owner(me);
  if (!on()) throw err.conflict('tg_off', 'Бот не подключён');
  const list = chats();
  if (!list.length) throw err.conflict('tg_none', 'Сначала подключите Telegram');
  const r = await sendAll(list, time.today());
  auth.audit(me.id, 'tg_send', 'tg', '', r.failed.length ? 'partial' : 'ok', { sent: r.sent, failed: r.failed.length });
  return r;
}

// ---------- отправка ----------
const say = (chatId, lang, text) => call('sendMessage', { chat_id: chatId, text: i18n.tr(text, lang), link_preview_options: { is_disabled: true } });
async function sendTo(x, T, data) {
  try {
    await call('sendMessage', { chat_id: x.chat_id, text: digest.text(data, x.lang), parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
    db.run('UPDATE tg_chats SET last_ok_at = ?, last_error = NULL WHERE chat_id = ?', time.nowIso(), x.chat_id);
    return null;
  } catch (e) {
    // группу превратили в супергруппу — у чата новый номер: переносим и пробуем ещё раз
    if (e.params && e.params.migrate_to_chat_id && !chatOf(e.params.migrate_to_chat_id)) {
      db.run('UPDATE tg_chats SET chat_id = ? WHERE chat_id = ?', String(e.params.migrate_to_chat_id), x.chat_id);
      return sendTo({ ...x, chat_id: String(e.params.migrate_to_chat_id) }, T, data);
    }
    db.run('UPDATE tg_chats SET last_error = ? WHERE chat_id = ?', e.message.slice(0, 300), x.chat_id);
    return e.message;
  }
}
async function sendAll(list, T) {
  const data = digest.build(T), out = { sent: 0, failed: [] };
  for (const x of list) { const e = await sendTo(x, T, data); if (e) out.failed.push({ title: x.title, error: e }); else out.sent++; }
  return out;
}

// ---------- входящие: /start <код>, /today, /stop ----------
const langFrom = (code) => { const c = String(code || '').slice(0, 2); return c === 'uz' || c === 'en' ? c : 'ru'; };
const HELP = 'Команды: /today — итоги дня сейчас, /stop — отключить сводку.';
const INFO = 'Этот бот присылает итоги дня владельцу Ritmo. Подключить его можно в программе: Настройки → Сводка в Telegram.';
function same(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
async function handle(m, log) {
  if (!m || !m.chat || typeof m.text !== 'string') return;
  const id = String(m.chat.id), x = chatOf(id), group = m.chat.type !== 'private';
  const cmd = m.text.trim().match(/^\/([a-z]+)(?:@(\w+))?(?:\s+(\S+))?/i);
  if (cmd && cmd[2] && bot && cmd[2].toLowerCase() !== String(bot.username).toLowerCase()) return; // команда другому боту в группе
  const lang = x ? x.lang : langFrom(m.from && m.from.language_code);
  const c = cmd ? cmd[1].toLowerCase() : '';
  if (c === 'start') {
    const L = pending();
    if (cmd[3] && L && same(cmd[3], L.code)) {
      const title = (m.chat.title || [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || (m.chat.username ? '@' + m.chat.username : '') || id).slice(0, 120);
      db.run(`INSERT INTO tg_chats(chat_id, title, kind, lang, staff_id, created_at) VALUES (?,?,?,?,?,?)
              ON CONFLICT(chat_id) DO UPDATE SET title = excluded.title, kind = excluded.kind, lang = excluded.lang, staff_id = excluded.staff_id, last_error = NULL`,
        id, title, group ? 'group' : 'private', L.lang, L.staff, time.nowIso());
      db.setMeta('tg_link', '');
      auth.audit(L.staff, 'tg_linked', 'tg', id, 'ok', { kind: group ? 'group' : 'private' });
      if (log) log(`Telegram: подключён чат «${title}»`);
      await say(id, L.lang, `Готово! Каждый вечер в ${at()} сюда будут приходить итоги дня Ritmo.`);
      await say(id, L.lang, HELP);
      return;
    }
    if (x) return say(id, lang, HELP);
    return say(id, lang, cmd[3] ? 'Ссылка устарела. Откройте новую в программе: Настройки → Сводка в Telegram.' : INFO);
  }
  if (!x) { if (!group) await say(id, lang, INFO); return; }
  if (c === 'today') { await sendTo(x, time.today(), digest.build(time.today())); return; }
  if (c === 'stop') {
    db.run('DELETE FROM tg_chats WHERE chat_id = ?', id);
    auth.audit(null, 'tg_remove', 'tg', id, 'ok', { by: 'chat' });
    return say(id, lang, 'Сводка отключена. Подключить снова можно в программе: Настройки → Сводка в Telegram.');
  }
  if (!group) return say(id, lang, HELP);
}
let busy = false;
async function poll(log) {
  if (!on() || busy) return 0;
  busy = true; let n = 0;
  try {
    if (!bot || bot.tok !== token()) await botName();
    const ups = await call('getUpdates', { offset: +(db.getMeta('tg_offset') || 0), timeout: 0, allowed_updates: ['message'] });
    for (const u of ups) {
      db.setMeta('tg_offset', String(u.update_id + 1)); // сначала сдвигаем: сбой на одном сообщении не зациклит остальные
      try { await handle(u.message, log); n++; } catch (e) { if (log) log('Telegram: ' + hide(e.message)); }
    }
    pollError = null;
  } catch (e) { pollError = e.message; } finally { busy = false; }
  return n;
}

/** Раз в минуту из планировщика: входящие сообщения и вечерняя сводка в назначенное время (по Ташкенту). */
async function tick(log) {
  if (!on()) return 0;
  const list = chats();
  if (list.length || pending()) await poll(log);
  const T = time.today(), hm = new Date(time.nowMs() + time.OFFSET_MS).toISOString().slice(11, 16);
  const cur = chats();
  if (!cur.length || hm < at() || db.getMeta('tg_last') === T) return 0;
  db.setMeta('tg_last', T); // отмечаем до отправки: перезапуск сервера не пришлёт сводку дважды
  const r = await sendAll(cur, T);
  if (log && r.failed.length) log(`Telegram: сводка не ушла в ${r.failed.length} чат(а): ${r.failed.map((f) => f.error).join('; ')}`);
  return r.sent;
}

module.exports = { on, TIMES, state, link, check, setAt, remove, sendNow, tick, poll };
