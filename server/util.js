'use strict';
const crypto = require('node:crypto');
const time = require('./time');

class AppError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra || null;
  }
}
const err = {
  validation: (message, fields) => new AppError(400, 'validation', message, fields ? { fields } : null),
  auth: (message) => new AppError(401, 'unauthenticated', message || 'Требуется вход'),
  forbidden: (message) => new AppError(403, 'forbidden', message || 'Недостаточно прав'),
  notFound: (message) => new AppError(404, 'not_found', message || 'Объект не найден или недоступен'),
  conflict: (code, message, extra) => new AppError(409, code || 'conflict', message, extra),
  rate: (message) => new AppError(429, 'rate_limited', message || 'Слишком много попыток. Повторите позже'),
};

const uuid = () => crypto.randomUUID();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- Нормализация ----------
function cleanText(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}
function normName(s) { return cleanText(s).replace(/\s+/g, ' ').toLocaleLowerCase('ru'); }
function phoneDigits(s) {
  const t = cleanText(s);
  return (t.startsWith('+') ? '+' : '') + t.replace(/\D/g, '');
}
function normEmail(s) { return cleanText(s).toLowerCase(); }

// ---------- Проверки (API-06) ----------
const V = {
  str(body, key, { min = 0, max, label, required = true } = {}) {
    const raw = body[key];
    if (raw !== undefined && raw !== null && typeof raw !== 'string') throw err.validation(`${label}: неверный тип`, { [key]: 'type' });
    const v = cleanText(raw).replace(/\s+/g, (m) => (m.includes('\n') ? m : ' '));
    if (!v && required && min > 0) throw err.validation(`${label}: обязательное поле`, { [key]: 'required' });
    if (v.length < min) throw err.validation(`${label}: минимум ${min} символов`, { [key]: 'min' });
    if (max && v.length > max) throw err.validation(`${label}: не более ${max} символов`, { [key]: 'max' });
    if (/<\s*\/?\s*[a-z!]/i.test(v)) throw err.validation(`${label}: разметка не допускается`, { [key]: 'markup' });
    return v;
  },
  int(body, key, { min, max, label, required = true, def } = {}) {
    let raw = body[key];
    if (raw === undefined || raw === null || raw === '') {
      if (def !== undefined) return def;
      if (!required) return null;
      throw err.validation(`${label}: обязательное поле`, { [key]: 'required' });
    }
    if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) raw = Number(raw.trim());
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw)) throw err.validation(`${label}: требуется целое число`, { [key]: 'integer' });
    if (min !== undefined && raw < min) throw err.validation(`${label}: не меньше ${fmtNum(min)}`, { [key]: 'min' });
    if (max !== undefined && raw > max) throw err.validation(`${label}: не больше ${fmtNum(max)}`, { [key]: 'max' });
    return raw;
  },
  date(body, key, { label, required = true } = {}) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') {
      if (!required) return null;
      throw err.validation(`${label}: обязательное поле`, { [key]: 'required' });
    }
    if (!time.isValidDate(raw)) throw err.validation(`${label}: неверная календарная дата`, { [key]: 'date' });
    return raw;
  },
  oneOf(body, key, values, { label, required = true, def } = {}) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') {
      if (def !== undefined) return def;
      if (!required) return null;
      throw err.validation(`${label}: обязательное поле`, { [key]: 'required' });
    }
    if (!values.includes(raw)) throw err.validation(`${label}: недопустимое значение`, { [key]: 'enum' });
    return raw;
  },
  id(body, key, { label, required = true } = {}) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') {
      if (!required) return null;
      throw err.validation(`${label}: обязательное поле`, { [key]: 'required' });
    }
    if (typeof raw !== 'string' || !/^[0-9a-f-]{36}$/i.test(raw)) throw err.validation(`${label}: неверный идентификатор`, { [key]: 'id' });
    return raw.toLowerCase();
  },
  bool(body, key, def = false) {
    const raw = body[key];
    if (raw === undefined || raw === null) return def;
    if (typeof raw !== 'boolean') throw err.validation(`Поле ${key}: требуется да/нет`, { [key]: 'bool' });
    return raw;
  },
  requestId(body) {
    const raw = body.request_id;
    if (typeof raw !== 'string' || !/^[0-9a-f-]{36}$/i.test(raw)) throw err.validation('Нет идентификатора запроса', { request_id: 'required' });
    return raw.toLowerCase();
  },
};

function fmtNum(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

const METHODS = ['cash', 'card', 'transfer'];
const METHOD_RU = { cash: 'Наличные', card: 'Карта', transfer: 'Перевод' };

function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

module.exports = { AppError, err, uuid, sha256, cleanText, normName, phoneDigits, normEmail, V, fmtNum, METHODS, METHOD_RU, stableStringify };
