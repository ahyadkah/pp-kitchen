-- Анкета в кабинете клиента: какие приёмы пищи нужны — весь день (full), обед и ужин (ou), завтрак и перекус (brk).
ALTER TABLE clients ADD COLUMN pref_meals TEXT NOT NULL DEFAULT '';
