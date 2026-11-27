'use strict';
// Пароли, сеансы, вход по телефону и первичная настройка (как в Ocean, адаптировано для кухни).
const crypto = require('node:crypto');
const db = require('./db');
const time = require('./time');
const { err, uuid, sha256, phoneDigits, V, AppError } = require('./util');

const SCRYPT_N = parseInt(process.env.PP_SCRYPT_N || '32768', 10);
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SESSION_ABS_MS = 30 * 24 * 3600 * 1000;   // сеанс живёт до 30 суток: повар и курьер входят редко
const SESSION_IDLE_MS = 7 * 24 * 3600 * 1000;    // и закрывается после недели без работы
const LOGIN_PER_PHONE = 8;                       // 8 неудачных попыток за 15 минут на номер
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_GLOBAL_PER_MIN = 40;
const COOKIE = 'pp_sid';
const MIN_PW = 8;

function scryptAsync(password, salt, n) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: n, r: SCRYPT_R, p: SCRYPT_P, maxmem: 256 * n * SCRYPT_R }, (e, key) => (e ? reject(e) : resolve(key)));
  });
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT_N);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${key.toString('base64')}`;
}
const DUMMY_HASH = `scrypt$${SCRYPT_N}$8$1$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`;
async function verifyPassword(password, stored) {
  const parts = String(stored || DUMMY_HASH).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = parseInt(parts[1], 10);
  const key = await scryptAsync(password, Buffer.from(parts[4], 'base64'), n);
  const expected = Buffer.from(parts[5], 'base64');
  return expected.length === key.length && crypto.timingSafeEqual(expected, key) && !!stored;
}
function validatePassword(pw, key = 'password') {
  if (typeof pw !== 'string') throw err.validation('Пароль: обязательное поле', { [key]: 'required' });
  const len = [...pw].length;
  if (len < MIN_PW) throw err.validation(`Пароль должен содержать не менее ${MIN_PW} символов`, { [key]: 'min' });
  if (len > 128) throw err.validation('Пароль должен содержать не более 128 символов', { [key]: 'max' });
  return pw;
}
/** Номер в виде 998901234567: так его можно вводить с «+», пробелами и без кода страны. */
function normPhone(s) {
  let d = phoneDigits(s).replace(/^\+/, '');
  if (d.length === 9) d = '998' + d;
  return d;
}
function validatePhone(body, key = 'phone') {
  const raw = V.str(body, key, { min: 5, max: 30, label: 'Телефон' });
  const n = normPhone(raw);
  if (!/^\d{9,15}$/.test(n)) throw err.validation('Телефон: введите номер, например +998 90 123 45 67', { [key]: 'format' });
  return { raw, norm: n };
}

// ---------- Сеансы ----------
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookieHeader(token, secure) {
  const attrs = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.floor(SESSION_ABS_MS / 1000)}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}
function clearCookieHeader(secure) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`;
}
function createSession(staffId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = time.nowMs();
  db.run('INSERT INTO sessions(token_hash, staff_id, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?)',
    sha256(token), staffId, new Date(now).toISOString(), new Date(now).toISOString(), new Date(now + SESSION_ABS_MS).toISOString());
  return token;
}
function revokeAllSessions(staffId) {
  db.run('UPDATE sessions SET revoked_at = ? WHERE staff_id = ? AND revoked_at IS NULL', time.nowIso(), staffId);
}
function authenticate(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token || token.length > 100) return null;
  const h = sha256(token);
  const s = db.get('SELECT * FROM sessions WHERE token_hash = ?', h);
  if (!s || s.revoked_at) return null;
  const now = time.nowMs();
  if (Date.parse(s.expires_at) <= now) return null;
  if (Date.parse(s.last_seen_at) + SESSION_IDLE_MS <= now) return null;
  const staff = db.get('SELECT * FROM staff WHERE id = ?', s.staff_id);
  if (!staff || !staff.is_active || !staff.password_hash) return null;
  if (now - Date.parse(s.last_seen_at) > 60000) db.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', new Date(now).toISOString(), h);
  return { staff, tokenHash: h };
}

// ---------- Журнал ----------
const SECRET_KEYS = /pass|token|hash|secret/i;
function scrub(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(scrub);
  const o = {};
  for (const [k, v] of Object.entries(obj)) o[k] = SECRET_KEYS.test(k) ? '[скрыто]' : scrub(v);
  return o;
}
function audit(staffId, action, objectType, objectId, result, details) {
  db.run('INSERT INTO audit_log(at, staff_id, action, object_type, object_id, result, details) VALUES (?,?,?,?,?,?,?)',
    time.nowIso(), staffId || null, action, objectType || null, objectId || null, result || 'ok', details ? JSON.stringify(scrub(details)) : null);
}

// ---------- Вход ----------
function checkRateLimit(loginNorm) {
  const now = time.nowMs();
  const g = db.get('SELECT count(*) AS n FROM login_attempts WHERE at > ?', new Date(now - 60000).toISOString()).n;
  if (g >= LOGIN_GLOBAL_PER_MIN) throw err.rate('Слишком много попыток входа. Подождите минуту');
  const e = db.get('SELECT count(*) AS n FROM login_attempts WHERE login_norm = ? AND ok = 0 AND at > ?', loginNorm, new Date(now - LOGIN_WINDOW_MS).toISOString()).n;
  if (e >= LOGIN_PER_PHONE) throw err.rate('Слишком много неудачных попыток. Повторите через 15 минут');
}
async function login(body) {
  const phone = normPhone(typeof body.phone === 'string' ? body.phone.slice(0, 40) : '');
  const password = typeof body.password === 'string' ? body.password.slice(0, 256) : '';
  checkRateLimit(phone || '-');
  db.run('INSERT INTO login_attempts(login_norm, at, ok) VALUES (?,?,0)', phone || '-', time.nowIso());
  db.run('DELETE FROM login_attempts WHERE at < ?', new Date(time.nowMs() - 24 * 3600 * 1000).toISOString());
  const staff = phone ? db.get('SELECT * FROM staff WHERE phone_norm = ?', phone) : null;
  const ok = await verifyPassword(password, staff && staff.password_hash);
  if (!ok || !staff || !staff.is_active) {
    audit(staff ? staff.id : null, 'login', 'staff', staff ? staff.id : null, 'denied', { phone });
    throw new AppError(401, 'bad_credentials', 'Неверный телефон или пароль');
  }
  return db.tx(() => {
    const fresh = db.get('SELECT * FROM staff WHERE id = ?', staff.id);
    if (!fresh || !fresh.is_active || fresh.password_hash !== staff.password_hash) throw new AppError(401, 'bad_credentials', 'Неверный телефон или пароль');
    db.run('UPDATE login_attempts SET ok = 1 WHERE login_norm = ? AND ok = 0', phone);
    const token = createSession(staff.id);
    audit(staff.id, 'login', 'staff', staff.id, 'ok');
    return { token, staff: fresh };
  });
}
function logout(a) {
  if (!a) return;
  db.run('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL', time.nowIso(), a.tokenHash);
}
async function changeOwnPassword(a, body) {
  const current = typeof body.current_password === 'string' ? body.current_password : '';
  const next = validatePassword(body.new_password, 'new_password');
  const ok = await verifyPassword(current, a.staff.password_hash);
  if (!ok) throw err.validation('Текущий пароль указан неверно', { current_password: 'wrong' });
  if (current === next) throw err.validation('Новый пароль должен отличаться от текущего', { new_password: 'same' });
  const hash = await hashPassword(next);
  return db.tx(() => {
    const fresh = db.get('SELECT * FROM staff WHERE id = ?', a.staff.id);
    if (!fresh || fresh.password_hash !== a.staff.password_hash) throw err.conflict('stale', 'Пароль уже был изменён. Войдите заново');
    const now = time.nowIso();
    db.run('UPDATE staff SET password_hash = ?, must_change_password = 0, password_changed_at = ?, updated_at = ?, version = version + 1 WHERE id = ?', hash, now, now, fresh.id);
    revokeAllSessions(fresh.id);
    const token = createSession(fresh.id);
    audit(fresh.id, 'password_change', 'staff', fresh.id, 'ok');
    return { token };
  });
}

// ---------- Первичная настройка ----------
const SETUP_WINDOW_MS = 24 * 3600 * 1000;
let setupCode = null;
let setupIssuedAt = 0;
function setupNeeded() { return db.getMeta('setup_done') !== '1' && db.get('SELECT count(*) AS n FROM staff').n === 0; }
function initSetupCode(log) {
  if (!setupNeeded()) return;
  setupIssuedAt = time.nowMs();
  if (process.env.PP_SETUP_TOKEN) {
    setupCode = process.env.PP_SETUP_TOKEN;
    log('Первичная настройка: используйте код из переменной PP_SETUP_TOKEN (действует 24 часа после запуска).');
  } else {
    setupCode = crypto.randomBytes(9).toString('base64url');
    log(`Первичная настройка: одноразовый код владельца — ${setupCode} (действует 24 часа после запуска).`);
  }
}
async function performSetup(body) {
  if (!setupNeeded()) throw err.forbidden('Первичная настройка уже выполнена');
  if (!setupCode || time.nowMs() - setupIssuedAt > SETUP_WINDOW_MS) throw err.forbidden('Код настройки истёк. Перезапустите сервис для нового кода');
  const code = typeof body.setup_code === 'string' ? body.setup_code.trim() : '';
  const a = Buffer.from(sha256(code)); const b = Buffer.from(sha256(setupCode));
  if (!crypto.timingSafeEqual(a, b)) throw err.validation('Неверный код настройки', { setup_code: 'wrong' });
  const name = V.str(body, 'name', { min: 1, max: 120, label: 'Имя' });
  const phone = validatePhone(body);
  const pw = validatePassword(body.password);
  const hash = await hashPassword(pw);
  return db.tx(() => {
    if (!setupNeeded()) throw err.forbidden('Первичная настройка уже выполнена');
    const id = uuid();
    const now = time.nowIso();
    db.run(`INSERT INTO staff(id, name, phone, phone_norm, role, is_active, password_hash, must_change_password, created_at, updated_at, password_changed_at)
            VALUES (?,?,?,?, 'owner', 1, ?, 0, ?, ?, ?)`, id, name, phone.raw, phone.norm, hash, now, now, now);
    db.setMeta('setup_done', '1');
    setupCode = null;
    const token = createSession(id);
    audit(id, 'setup_owner', 'staff', id, 'ok', { phone: phone.norm });
    return { token };
  });
}

module.exports = {
  hashPassword, verifyPassword, validatePassword, validatePhone, normPhone, authenticate, login, logout, changeOwnPassword,
  createSession, revokeAllSessions, cookieHeader, clearCookieHeader, setupNeeded, initSetupCode, performSetup, audit, COOKIE,
};
