-- Параметры клиента для расчёта калорий: пол, год рождения, рост, вес, активность, цель
ALTER TABLE clients ADD COLUMN sex TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN birth_year INTEGER;
ALTER TABLE clients ADD COLUMN height_cm INTEGER;
ALTER TABLE clients ADD COLUMN weight_kg REAL;
ALTER TABLE clients ADD COLUMN activity TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN goal TEXT NOT NULL DEFAULT '';
