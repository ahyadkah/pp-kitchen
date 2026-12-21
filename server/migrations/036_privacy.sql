-- 1.54.0. Политика конфиденциальности и удаление данных.
-- Согласие с политикой: номер, редакция, когда и с какого адреса (вход в кабинет по коду из SMS).
CREATE TABLE consents (id TEXT PRIMARY KEY, phone TEXT NOT NULL, doc TEXT NOT NULL, ver TEXT NOT NULL, at TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '');
CREATE INDEX ix_consents_phone ON consents(phone, doc, ver);
-- Клиент попросил удалить данные (из кабинета) и когда владелец их удалил.
ALTER TABLE clients ADD COLUMN erase_req_at TEXT;
ALTER TABLE clients ADD COLUMN erased_at TEXT;
