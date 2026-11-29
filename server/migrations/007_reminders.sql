-- Напоминания: когда клиенту написали про еженедельный опрос (week), продление (renew), после пробных дней (trial),
-- и отметка «не продлевает» (skip) — чтобы список не напоминал о нём снова.
CREATE TABLE reminders (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL CHECK (kind IN ('week','renew','trial','skip')),
  ref_id TEXT,
  date TEXT NOT NULL,
  staff_id TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_reminders_client ON reminders(client_id, kind, date);
