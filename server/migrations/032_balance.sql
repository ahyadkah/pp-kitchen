-- Баланс клиента (1.46.0): история движений. Сам баланс — clients.credit (может быть меньше нуля, если владелец так поправил).
-- kind: topup — пополнение онлайн, change — смена рациона (разница), buy — оплата подписки с баланса, owner — поправка владельца.
CREATE TABLE balance_ops (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  ref TEXT,
  staff_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_balance_ops_client ON balance_ops(client_id, created_at);
-- что уже лежало на балансе после смен рациона в 1.45 — первой записью истории
INSERT INTO balance_ops(id, client_id, amount, kind, note, created_at)
  SELECT lower(hex(randomblob(16))), id, credit, 'change', 'Разница после смены рациона', COALESCE(updated_at, created_at) FROM clients WHERE credit <> 0;
