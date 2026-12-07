-- pp:foreign-keys-off
-- Напоминание об оплате (pay): «Должники» на экране «Сегодня» помнят, кому и когда написали про долг.
-- Ограничение CHECK в SQLite не меняется — таблица пересобирается с теми же колонками.
CREATE TABLE reminders_new (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL CHECK (kind IN ('week','renew','trial','skip','pay')),
  ref_id TEXT,
  date TEXT NOT NULL,
  staff_id TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
INSERT INTO reminders_new (id, client_id, kind, ref_id, date, staff_id, demo, created_at)
  SELECT id, client_id, kind, ref_id, date, staff_id, demo, created_at FROM reminders;
DROP TABLE reminders;
ALTER TABLE reminders_new RENAME TO reminders;
CREATE INDEX ix_reminders_client ON reminders(client_id, kind, date);
