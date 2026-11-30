-- SMS-оповещения клиентов: журнал отправок и отказ клиента от SMS.
CREATE TABLE sms_log (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  client_id TEXT,
  kind TEXT NOT NULL,             -- delivery (доставка сегодня), renew (подписка заканчивается), welcome (оформлена), test (проверка)
  ref TEXT NOT NULL DEFAULT '',   -- ключ «один раз»: с тем же kind и ref второе SMS не уходит
  phone TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  status TEXT NOT NULL,           -- sending, sent, test (тестовый режим, не отправлено), error
  provider_id TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  staff_id TEXT
);
CREATE UNIQUE INDEX ux_sms_once ON sms_log(kind, ref) WHERE ref <> '' AND status <> 'error';
CREATE INDEX ix_sms_time ON sms_log(created_at);
ALTER TABLE clients ADD COLUMN sms_off INTEGER NOT NULL DEFAULT 0;
