-- Фитнес-трекер в кабинете клиента (1.38.0): знакомство, дневник еды, тело, тренировки, напоминания.
-- Пол, год рождения, рост, вес, активность и цель — уже в clients (миграция 004); дневник веса — weights (016).

-- Знакомство: целевой вес (от него белок 1,8–2 г/кг), шаги, тренировки в неделю, что обычно ест, аллергии и запреты.
ALTER TABLE clients ADD COLUMN target_kg REAL;
ALTER TABLE clients ADD COLUMN steps TEXT NOT NULL DEFAULT '';        -- lt5, 5to8, 8to12, gt12 (тысяч шагов в день)
ALTER TABLE clients ADD COLUMN train_week TEXT NOT NULL DEFAULT '';   -- 0, 1-2, 3-4, 5+
ALTER TABLE clients ADD COLUMN usual_food TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN allergy TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN fit_at TEXT;                            -- когда клиент начал трекер (заполнил знакомство)
ALTER TABLE clients ADD COLUMN fit_remind INTEGER NOT NULL DEFAULT 1;  -- напоминания трекера: обед, вечер, воскресенье

-- Тело: обхваты и показатели умных весов, одна запись в день (вес — в weights).
CREATE TABLE body_logs (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  date TEXT NOT NULL,
  waist REAL, chest REAL, hip REAL, biceps REAL,          -- см: талия по пупку, грудь, бедро, бицепс
  fat_pct REAL, muscle_kg REAL, water_pct REAL, visceral REAL, -- умные весы: жир %, мышцы кг, вода %, висцеральный жир
  created_at TEXT NOT NULL,
  UNIQUE (client_id, date)
);

-- Дневник еды. src: label — этикетка, menu — меню кафе, scale — взвесил (база × граммы), est — оценка на глаз.
-- Рацион Ritmo сюда не пишется: он считается из подписки и меню, отметки «половину» и «не ел» — в fit_ritmo.
CREATE TABLE food_logs (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  date TEXT NOT NULL,
  meal TEXT NOT NULL,              -- Завтрак, Перекус, Обед, Полдник, Ужин, Другое
  name TEXT NOT NULL,
  food_id TEXT,                    -- из базы продуктов (public/fitdata.js), если оттуда
  grams REAL,
  kcal REAL NOT NULL, p REAL NOT NULL, f REAL NOT NULL, c REAL NOT NULL,
  src TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_food_logs ON food_logs(client_id, date);

-- Рацион Ritmo в дневнике: сколько съел от приёма (1 — всё, по умолчанию; 0,5 — половину; 0 — не ел).
CREATE TABLE fit_ritmo (
  client_id TEXT NOT NULL REFERENCES clients(id),
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  part REAL NOT NULL CHECK (part IN (0, 0.5, 1)),
  PRIMARY KEY (client_id, date, meal)
);

-- Тренировки: идёт, пока ended_at пустой (одна на клиента). fact — тема забавного факта про объём (каждый раз новая).
CREATE TABLE workouts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  date TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  minutes INTEGER,
  volume REAL,
  fact TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX ix_workouts ON workouts(client_id, date);

-- Подходы: упражнение (из базы — по-русски, как в public/fitdata.js, или своё), вес × повторы.
CREATE TABLE workout_sets (
  id TEXT PRIMARY KEY,
  workout_id TEXT NOT NULL REFERENCES workouts(id),
  client_id TEXT NOT NULL REFERENCES clients(id),
  ex TEXT NOT NULL,
  kg REAL NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_workout_sets ON workout_sets(workout_id);
CREATE INDEX ix_workout_sets_client ON workout_sets(client_id, ex);

-- Напоминания трекера (push в обед и вечером) — один раз в день; недельная сводка уходит ещё и в «Новости».
CREATE TABLE fit_pings (
  client_id TEXT NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL,              -- lunch, eve, week
  ref TEXT NOT NULL,               -- дата
  created_at TEXT NOT NULL,
  PRIMARY KEY (client_id, kind, ref)
);
