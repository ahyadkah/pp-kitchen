-- Кабинет клиента: вход по коду из SMS, сеансы клиентов, дневник веса, уведомления, push-подписки, покупки онлайн.

-- Коды входа: хранится только хеш, код живёт 5 минут, не больше 5 попыток ввода.
CREATE TABLE client_codes (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,              -- 998XXXXXXXXX
  code_hash TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  used_at TEXT
);
CREATE INDEX ix_client_codes ON client_codes(phone, created_at);
CREATE INDEX ix_client_codes_time ON client_codes(created_at);

-- Сеанс клиента привязан к номеру телефона: под одним номером может быть несколько карточек (например, муж и жена).
CREATE TABLE client_sessions (
  token_hash TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX ix_client_sessions_phone ON client_sessions(phone);

-- Дневник веса: одна запись в день; by_client = 1 — клиент записал сам в кабинете.
CREATE TABLE weights (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  date TEXT NOT NULL,
  kg REAL NOT NULL CHECK (kg BETWEEN 30 AND 300),
  waist_cm REAL,
  by_client INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (client_id, date)
);

-- Уведомления в кабинете; с тем же kind и ref второе не создаётся (и push не уходит дважды).
CREATE TABLE notices (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  kind TEXT NOT NULL,               -- delivery, delivered, renew, sub, paid, test
  ref TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  read_at TEXT,
  push TEXT NOT NULL DEFAULT ''     -- '', sent, none, error
);
CREATE UNIQUE INDEX ux_notice_once ON notices(client_id, kind, ref) WHERE ref <> '';
CREATE INDEX ix_notices_client ON notices(client_id, created_at);

-- Push-уведомления: подписка браузера телефона клиента (Web Push).
CREATE TABLE push_subs (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  ua TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_ok_at TEXT,
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ix_push_phone ON push_subs(phone);

-- Покупка подписки в кабинете: заказ с номером для Payme и Click. Подписка создаётся после оплаты.
CREATE TABLE checkouts (
  id TEXT PRIMARY KEY,
  no INTEGER NOT NULL UNIQUE,
  client_id TEXT NOT NULL REFERENCES clients(id),
  phone TEXT NOT NULL,
  plan TEXT NOT NULL,
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 60),
  trial INTEGER NOT NULL DEFAULT 0,
  start TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  provider TEXT NOT NULL,           -- payme, click, cash
  status TEXT NOT NULL DEFAULT 'new',  -- new, paid, cancelled
  sub_id TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX ix_checkouts_client ON checkouts(client_id);

-- Транзакции платёжных систем. Payme: 1 создана, 2 проведена, -1 отменена до проведения, -2 возврат после.
-- Click: 1 после Prepare, 2 после Complete, -1 отменена.
CREATE TABLE pay_tx (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  checkout_id TEXT NOT NULL REFERENCES checkouts(id),
  amount INTEGER NOT NULL,          -- сумы
  state INTEGER NOT NULL,
  ext_time INTEGER,
  create_time INTEGER NOT NULL,
  perform_time INTEGER NOT NULL DEFAULT 0,
  cancel_time INTEGER NOT NULL DEFAULT 0,
  reason INTEGER,
  UNIQUE (provider, ext_id)
);
CREATE INDEX ix_pay_tx_checkout ON pay_tx(checkout_id);

-- Откуда подписка: '' — оформил владелец, cabinet — клиент сам в кабинете.
ALTER TABLE subs ADD COLUMN src TEXT NOT NULL DEFAULT '';
