-- Свои напоминания клиента (1.43.0): витамины, БАДы, лекарства, протеин — название, доза, время приёма и расписание.
CREATE TABLE fit_rems (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  name TEXT NOT NULL,
  dose TEXT NOT NULL DEFAULT '',
  times TEXT NOT NULL,                    -- «08:00,20:00», по Ташкенту
  freq TEXT NOT NULL DEFAULT 'day',       -- day — каждый день, alt — через день (от даты начала), wd — по будням, week — по дням недели
  wdays TEXT NOT NULL DEFAULT '',         -- для week: «1,4» (1 — понедельник)
  start_date TEXT NOT NULL,
  end_date TEXT,                          -- последний день курса; пусто — без окончания
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX fit_rems_client ON fit_rems(client_id);
-- Приёмы: когда отправили push и когда клиент отметил «принял».
CREATE TABLE fit_rem_marks (
  rem_id TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  sent_at TEXT,
  taken_at TEXT,
  PRIMARY KEY (rem_id, date, time)
);
