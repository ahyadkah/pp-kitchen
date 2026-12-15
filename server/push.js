'use strict';
// Push-уведомления на телефон клиента (Web Push, RFC 8030/8291/8292) без внешних библиотек.
// Ключи VAPID создаются один раз и хранятся в базе (meta.vapid) или задаются переменными
// PP_VAPID_PUBLIC и PP_VAPID_PRIVATE (base64url). Сообщение шифруется ключом браузера (aes128gcm),
// поэтому push-сервис (Google, Apple, Mozilla) не видит текст.
const crypto = require('node:crypto');
const db = require('./db');

const TIMEOUT = 15000;
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

let keys = null;
function vapid() {
  if (keys) return keys;
  let jwk;
  if (process.env.PP_VAPID_PUBLIC && process.env.PP_VAPID_PRIVATE) {
    const pub = unb64u(process.env.PP_VAPID_PUBLIC);
    jwk = { kty: 'EC', crv: 'P-256', d: process.env.PP_VAPID_PRIVATE, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) };
  } else {
    const saved = db.getMeta('vapid');
    if (saved) jwk = JSON.parse(saved);
    else {
      jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
      db.setMeta('vapid', JSON.stringify(jwk));
    }
  }
  const priv = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  keys = { priv, pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])) };
  return keys;
}
const publicKey = () => vapid().pub;
function reset() { keys = null; jwts.clear(); }

/** Адрес для связи в подписи VAPID: push-сервисы (особенно Apple) требуют https или mailto. */
const subject = () => process.env.PP_PUSH_SUBJECT || `https://${process.env.PP_CANONICAL_HOST || 'ritmo-app.uz'}`;
// Apple просит не обновлять подпись чаще раза в час: держим её 50 минут для каждого push-сервиса (срок жизни — 12 часов)
const jwts = new Map();
function jwt(aud) {
  const now = Math.floor(Date.now() / 1000), c = jwts.get(aud);
  if (c && c.until > now && c.sub === subject()) return c.t;
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const p = b64u(JSON.stringify({ aud, exp: now + 12 * 3600, sub: subject() }));
  const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: vapid().priv, dsaEncoding: 'ieee-p1363' });
  const t = `${h}.${p}.${b64u(sig)}`;
  jwts.set(aud, { t, until: now + 50 * 60, sub: subject() });
  return t;
}

/** Шифрование по RFC 8291 (Content-Encoding: aes128gcm), одна запись. */
function encrypt(payload, p256dh, authSecret, opts = {}) {
  const ua = unb64u(p256dh), auth = unb64u(authSecret);
  const ecdh = crypto.createECDH('prime256v1');
  if (opts.asPrivate) ecdh.setPrivateKey(opts.asPrivate); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const secret = ecdh.computeSecret(ua);
  const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
  const one = Buffer.from([1]);
  const ikm = hmac(hmac(auth, secret), Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub, one]));
  const salt = opts.salt || crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), one])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), one])).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
}

/** Только адреса настоящих push-сервисов браузеров: сервер не должен ходить по произвольным ссылкам. */
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
function allowedEndpoint(s) {
  let u; try { u = new URL(String(s)); } catch (_) { return false; }
  const testHosts = (process.env.PP_PUSH_TEST_HOSTS || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (testHosts.includes(u.hostname)) return u.protocol === 'http:' || u.protocol === 'https:';
  return u.protocol === 'https:' && !u.port && HOSTS.some((re) => re.test(u.hostname));
}
function validKeys(p256dh, auth) {
  return typeof p256dh === 'string' && typeof auth === 'string' && unb64u(p256dh).length === 65 && unb64u(p256dh)[0] === 4 && unb64u(auth).length === 16;
}

/** Отправить одно уведомление. { status, reason }: 201 — принято, 404/410 — подписки больше нет; reason — пояснение push-сервиса.
    urgency high — доставить сразу (иначе Apple может придержать до «удобного» момента для батареи). */
async function sendX(sub, data, { ttl = 86400, urgency = 'high' } = {}) {
  if (!allowedEndpoint(sub.endpoint)) return { status: 400, reason: 'endpoint' };
  const body = encrypt(JSON.stringify(data), sub.p256dh, sub.auth);
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { TTL: String(ttl), Urgency: urgency, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      Authorization: `vapid t=${jwt(new URL(sub.endpoint).origin)}, k=${publicKey()}` },
    body, signal: AbortSignal.timeout(TIMEOUT),
  });
  let text = ''; try { text = await r.text(); } catch (_) { /* тело ответа не нужно */ }
  let reason = '';
  if (r.status < 200 || r.status >= 300) { try { reason = String(JSON.parse(text).reason || ''); } catch (_) { reason = text.slice(0, 80); } }
  return { status: r.status, reason };
}
const send = async (sub, data, opts) => (await sendX(sub, data, opts)).status;

module.exports = { publicKey, send, sendX, encrypt, allowedEndpoint, validKeys, jwt, reset };
