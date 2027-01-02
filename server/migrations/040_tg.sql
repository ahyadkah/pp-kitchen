-- 2.7.0: Telegram-бот владельца — чаты, куда каждый вечер приходят итоги дня.
-- Чат подключается одноразовой ссылкой из «Настроек» (t.me/<бот>?start=<код>); lang — язык сводки.
CREATE TABLE tg_chats (
  chat_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'private',
  lang TEXT NOT NULL DEFAULT 'ru',
  staff_id TEXT,
  created_at TEXT NOT NULL,
  last_ok_at TEXT,
  last_error TEXT
);
