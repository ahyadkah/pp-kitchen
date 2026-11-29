-- pp:foreign-keys-off
-- Новые рационы: Спорт+ (max), Обед + ужин (ou), Завтрак (brk). Ограничение CHECK в SQLite не меняется,
-- поэтому таблица подписок пересобирается с тем же набором колонок; паузы ссылаются на неё по-прежнему.
CREATE TABLE subs_new (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  plan TEXT NOT NULL CHECK (plan IN ('lite','bal','sport','max','ou','brk')),
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 60),
  start TEXT NOT NULL,
  trial INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  paid INTEGER NOT NULL DEFAULT 0,
  pay_method TEXT NOT NULL DEFAULT '',
  collect INTEGER NOT NULL DEFAULT 0 CHECK (collect >= 0),
  stop_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
INSERT INTO subs_new (id, client_id, plan, days, start, trial, price, paid, pay_method, collect, stop_at, note, demo, created_at, updated_at, deleted_at)
  SELECT id, client_id, plan, days, start, trial, price, paid, pay_method, collect, stop_at, note, demo, created_at, updated_at, deleted_at FROM subs;
DROP TABLE subs;
ALTER TABLE subs_new RENAME TO subs;
CREATE INDEX ix_subs_client ON subs(client_id);
