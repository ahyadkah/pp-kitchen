'use strict';
// Резервные копии (как в Ocean): ежедневная копия после 03:00 по Ташкенту, 7 последних, проверка целостности.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const db = require('./db');
const time = require('./time');
const { err } = require('./util');
const auth = require('./auth');

const DAILY_KEEP = 7;
const OTHER_KEEP = 10;
const BACKUP_NAME = /^pp-[a-z-]+-[0-9TZ-]+\.db$/;

function backupDir() {
  if (process.env.PP_BACKUP_DIR) return process.env.PP_BACKUP_DIR;
  const f = db.file();
  return path.join(f === ':memory:' ? require('node:os').tmpdir() : path.dirname(f), 'backups');
}
function verifyBackup(file) {
  const c = new DatabaseSync(file, { readOnly: true });
  try {
    const ic = c.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
    if (ic.length !== 1 || ic[0] !== 'ok') throw new Error('integrity_check: ' + ic.slice(0, 3).join('; '));
    const fk = c.prepare('PRAGMA foreign_key_check').all();
    if (fk.length) throw new Error('foreign_key_check: ' + fk.length + ' нарушений');
    const counts = {};
    for (const t of ['staff', 'clients', 'subs', 'orders', 'payments', 'expenses']) counts[t] = c.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;
    return counts;
  } finally { c.close(); }
}
function backupNow(kind) {
  if (db.file() === ':memory:') return null;
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const name = `pp-${kind}-${time.nowIso().replace(/[:.]/g, '-')}.db`;
  const final = path.join(dir, name);
  const tmp = final + '.tmp';
  if (/'/.test(tmp)) throw new Error('bad backup path');
  try {
    db.exec(`VACUUM INTO '${tmp}'`);
    const counts = verifyBackup(tmp);
    fs.renameSync(tmp, final);
    db.setMeta('backup_last_ok_at', time.nowIso());
    db.setMeta('backup_last_file', name);
    db.setMeta('backup_status', 'ok');
    if (kind === 'daily') db.setMeta('backup_last_daily_date', time.today());
    prune();
    return { name, counts };
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) { /* нет файла */ }
    db.setMeta('backup_status', 'failed');
    db.setMeta('backup_last_error', String(e.message).slice(0, 300));
    db.setMeta('backup_last_error_at', time.nowIso());
    throw e;
  }
}
function listBackups() {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => BACKUP_NAME.test(f)).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    return { name: f, size: st.size, created_at: st.mtime.toISOString(), kind: f.split('-')[1] };
  }).sort((a, b) => (a.name < b.name ? 1 : -1));
}
const MAX_AGE_DAYS = 90; // политика конфиденциальности: резервные копии — до 90 дней (удалённые данные уходят и из них)
function prune() {
  const all = listBackups();
  const old = new Date(Date.now() - MAX_AGE_DAYS * 86400000).toISOString();
  const drop = new Set([...all.filter((b) => b.kind === 'daily').slice(DAILY_KEEP), ...all.filter((b) => b.kind !== 'daily').slice(OTHER_KEEP), ...all.filter((b) => b.created_at < old)]);
  for (const x of drop) {
    try { fs.unlinkSync(path.join(backupDir(), x.name)); } catch (_) { /* уже удалён */ }
  }
}
function dailyBackupIfDue(log) {
  if (db.file() === ':memory:' || process.env.PP_DISABLE_BACKUPS === '1') return;
  if (db.getMeta('backup_last_daily_date') === time.today()) return;
  const hour = new Date(time.nowMs() + time.OFFSET_MS).getUTCHours();
  const lastTry = db.getMeta('backup_last_error_at');
  if (hour < 3 && db.getMeta('backup_last_daily_date')) return;
  if (lastTry && time.nowMs() - Date.parse(lastTry) < 15 * 60000) return;
  try { const r = backupNow('daily'); log(`Резервная копия создана: ${r.name}`); } catch (e) { log('ОШИБКА резервного копирования: ' + e.message); }
}
function status(me) {
  if (me.role !== 'owner') throw err.forbidden();
  let size = 0; try { size = fs.statSync(db.file()).size; } catch (_) { /* в памяти */ }
  return {
    schema_version: db.schemaVersion(), db_size: size,
    backup: { status: db.getMeta('backup_status') || 'never', last_ok_at: db.getMeta('backup_last_ok_at'), last_file: db.getMeta('backup_last_file'), last_error: db.getMeta('backup_last_error') },
    backups: listBackups(),
  };
}
function manualBackup(me) {
  if (me.role !== 'owner') throw err.forbidden();
  const r = backupNow('manual');
  if (!r) throw err.conflict('no_file', 'База в памяти: копия не нужна');
  auth.audit(me.id, 'backup_manual', 'system', null, 'ok', { name: r.name });
  return r;
}
/** Владелец скачал копию себе — копия есть не только на сервере (напоминание в «Нужно внимание» раз в неделю). */
function markDownloaded() { db.setMeta('backup_dl_at', new Date().toISOString()); }
function backupFile(me, name) {
  if (me.role !== 'owner') throw err.forbidden();
  if (!BACKUP_NAME.test(name)) throw err.notFound();
  const f = path.join(backupDir(), name);
  if (!fs.existsSync(f)) throw err.notFound('Копия не найдена');
  markDownloaded();
  return f;
}
/** Свежая копия для скачивания: делаем новую, чтобы владелец увёз сегодняшние данные. */
function latestFile(me) {
  if (me.role !== 'owner') throw err.forbidden();
  const r = backupNow('manual');
  if (!r) throw err.conflict('no_file', 'База в памяти: копия не нужна');
  auth.audit(me.id, 'backup_download', 'system', null, 'ok', { name: r.name });
  markDownloaded();
  return path.join(backupDir(), r.name);
}

// Восстановление: имя копии в PP_RESTORE_FROM и то же имя в PP_RESTORE_CONFIRM, затем Redeploy.
let restoredFlag = false;
function restoreAtStartup(dbFile, name, confirm, log) {
  const dir = process.env.PP_BACKUP_DIR || path.join(path.dirname(dbFile), 'backups');
  if (!BACKUP_NAME.test(name)) throw new Error('PP_RESTORE_FROM: укажите точное имя файла копии из раздела «Настройки → Резервные копии»');
  if (confirm !== name) { log('PP_RESTORE_FROM задан, но PP_RESTORE_CONFIRM не совпадает с ним — восстановление НЕ выполнено'); return; }
  const marker = path.join(path.dirname(dbFile), `restored-${name}.done`);
  if (fs.existsSync(marker)) { log(`Копия ${name} уже восстанавливалась — удалите переменные PP_RESTORE_FROM и PP_RESTORE_CONFIRM`); return; }
  const src = path.join(dir, name);
  if (!fs.existsSync(src)) throw new Error('Файл копии не найден: ' + src);
  const counts = verifyBackup(src);
  if (fs.existsSync(dbFile)) {
    const pre = path.join(dir, `pp-prerestore-${time.nowIso().replace(/[:.]/g, '-')}.db`);
    const cur = new DatabaseSync(dbFile);
    try { cur.exec(`VACUUM INTO '${pre.replace(/'/g, '')}'`); } finally { cur.close(); }
    log(`Текущее состояние сохранено перед восстановлением: ${path.basename(pre)}`);
  }
  for (const ext of ['', '-wal', '-shm']) { try { fs.unlinkSync(dbFile + ext); } catch (_) { /* нет файла */ } }
  fs.copyFileSync(src, dbFile);
  fs.writeFileSync(marker, time.nowIso());
  restoredFlag = true;
  log(`База восстановлена из ${name}. Сверка: ${JSON.stringify(counts)}`);
}
function consumeRestoreFlag() {
  if (!restoredFlag) return false;
  restoredFlag = false;
  db.run('UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL', time.nowIso());
  return true;
}

module.exports = {
  latestFile, markDownloaded, backupNow, listBackups, dailyBackupIfDue, status, manualBackup, backupFile, restoreAtStartup, consumeRestoreFlag };
