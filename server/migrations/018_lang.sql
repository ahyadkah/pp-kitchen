-- Язык: клиента — для кабинета, SMS и push (выбирает сам в кабинете или владелец в карточке),
-- сотрудника — для экранов программы. '' — русский.
ALTER TABLE clients ADD COLUMN lang TEXT NOT NULL DEFAULT '';
ALTER TABLE staff ADD COLUMN lang TEXT NOT NULL DEFAULT '';
