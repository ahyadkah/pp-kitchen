-- Что было в сумке курьера при доставке вечера: дни питания и приёмы пищи подписки.
-- Из этих чисел в карточке клиента складываются «доставлено» и «осталось» приёмов.
ALTER TABLE deliveries ADD COLUMN days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE deliveries ADD COLUMN meals INTEGER NOT NULL DEFAULT 0;
