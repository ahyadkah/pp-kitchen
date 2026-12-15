-- Программа тренировок по опроснику: ответы клиента (уровень, цель, место, время, ограничения) и какой день программы была тренировка.
ALTER TABLE clients ADD COLUMN fit_prog TEXT NOT NULL DEFAULT '';
ALTER TABLE workouts ADD COLUMN plan_day TEXT NOT NULL DEFAULT '';
