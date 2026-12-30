-- 2.6.0. Активность для нормы калорий подробнее: «работа и быт» (sit, feet, labor) и виды спорта —
-- JSON [{k, n — раз в неделю, min — минут за раз, hi — интенсивно}], расчёт — public/activity.js.
-- Старая колонка activity (min…max) остаётся: у старых анкет норма считается по ней, у новых в неё пишется
-- уровень по итоговому коэффициенту (для направления «Спорт» и мест, где нужен один уровень).
ALTER TABLE clients ADD COLUMN life TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN sports TEXT NOT NULL DEFAULT '';
