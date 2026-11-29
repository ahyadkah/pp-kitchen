'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const time = require('./time');

let db = null;
let dbPath = null;
const cache = new Map();
let txDepth = 0;

function open(file) {
  if (db) close();
  dbPath = file;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}
function close() {
  if (!db) return;
  cache.clear();
  try { db.close(); } catch (_) { /* ignore */ }
  db = null;
}
function raw() { return db; }
function file() { return dbPath; }

function norm(params) {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
function all(sql, ...p) { return stmt(sql).all(...norm(p)); }
function get(sql, ...p) { return stmt(sql).get(...norm(p)); }
function run(sql, ...p) { return stmt(sql).run(...norm(p)); }
function exec(sql) { db.exec(sql); }

/**
 * Синхронная транзакция. Внутри нельзя использовать await — так весь блок
 * выполняется без чередования с другими запросами (сериализуемость).
 */
function tx(fn) {
  if (txDepth > 0) {
    const sp = 'sp' + txDepth;
    db.exec('SAVEPOINT ' + sp);
    txDepth++;
    try {
      const r = fn();
      if (r && typeof r.then === 'function') throw new Error('async function inside transaction');
      txDepth--;
      db.exec('RELEASE ' + sp);
      return r;
    } catch (e) {
      txDepth--;
      db.exec('ROLLBACK TO ' + sp);
      db.exec('RELEASE ' + sp);
      throw e;
    }
  }
  db.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const r = fn();
    if (r && typeof r.then === 'function') throw new Error('async function inside transaction');
    txDepth = 0;
    db.exec('COMMIT');
    return r;
  } catch (e) {
    txDepth = 0;
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  }
}

function nextCounter(name) {
  const row = get('UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value', name);
  if (row) return row.value;
  run('INSERT INTO counters(name, value) VALUES (?, 1)', name);
  return 1;
}

function getMeta(key) {
  const r = get('SELECT value FROM meta WHERE key = ?', key);
  return r ? r.value : null;
}
function setMeta(key, value) {
  run('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
}

// ---------- Миграции (OPS-03) ----------
function migrationsDir() { return path.join(__dirname, 'migrations'); }

function appliedVersions() {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  return new Set(all('SELECT version FROM schema_migrations').map((r) => r.version));
}

function pendingMigrations() {
  const done = appliedVersions();
  return fs.readdirSync(migrationsDir())
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .map((f) => ({ version: parseInt(f, 10), name: f }))
    .filter((m) => !done.has(m.version))
    .sort((a, b) => a.version - b.version);
}

function migrate({ backupFn } = {}) {
  const pending = pendingMigrations();
  if (!pending.length) return [];
  const hasData = get("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='staff'").n > 0;
  if (hasData && backupFn) backupFn('pre-migration');
  for (const m of pending) {
    const sql = fs.readFileSync(path.join(migrationsDir(), m.name), 'utf8');
    // Пересборка таблицы (новое ограничение CHECK) — с выключенными внешними ключами, как велит документация SQLite;
    // переключить их можно только вне транзакции, а перед фиксацией проверяем, что ни одна ссылка не порвалась.
    const noFk = /^--\s*pp:foreign-keys-off/m.test(sql);
    if (noFk) db.exec('PRAGMA foreign_keys = OFF');
    try {
      tx(() => {
        db.exec(sql);
        if (noFk && all('PRAGMA foreign_key_check').length) throw new Error(`Миграция ${m.name}: нарушены внешние ключи`);
        run('INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)', m.version, m.name, time.nowIso());
      });
    } finally {
      if (noFk) db.exec('PRAGMA foreign_keys = ON');
    }
  }
  return pending.map((m) => m.name);
}
function schemaVersion() {
  const r = get('SELECT max(version) AS v FROM schema_migrations');
  return r ? r.v : 0;
}

module.exports = {
  open, close, raw, file, all, get, run, exec, tx, nextCounter, getMeta, setMeta, migrate, schemaVersion,
  inTx: () => txDepth > 0,
};
