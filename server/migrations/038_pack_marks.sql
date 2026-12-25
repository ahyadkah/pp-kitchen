-- 1.65.0. Отметки фасовки: повар отмечает каждый разложенный контейнер (тип pack) — отметки видят все повара.
-- В SQLite условие CHECK не меняется на месте, поэтому таблицу пересоздаём с теми же данными.
CREATE TABLE kitchen_marks_new (
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('done','bought','pack')),
  key TEXT NOT NULL,
  staff_id TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (date, type, key)
);
INSERT INTO kitchen_marks_new (date, type, key, staff_id, updated_at) SELECT date, type, key, staff_id, updated_at FROM kitchen_marks;
DROP TABLE kitchen_marks;
ALTER TABLE kitchen_marks_new RENAME TO kitchen_marks;
