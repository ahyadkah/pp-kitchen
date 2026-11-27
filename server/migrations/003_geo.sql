-- Точка доставки на карте: широта и долгота (пусто — точка не указана)
ALTER TABLE clients ADD COLUMN lat REAL;
ALTER TABLE clients ADD COLUMN lng REAL;
ALTER TABLE orders ADD COLUMN lat REAL;
ALTER TABLE orders ADD COLUMN lng REAL;
