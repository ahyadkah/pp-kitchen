-- 1.49.0. Новые цены за день (владелец выбрал 16 декабря 2026, после сравнения с конкурентом): продукты ≈44% цены,
-- при этом на 15–20% ниже, чем у Green Food. Действующие подписки хранят свою цену и не меняются.
UPDATE settings SET value = json_set(value, '$.prices', json_patch(COALESCE(json_extract(value, '$.prices'), '{}'),
  '{"mini":69000,"lite":79000,"bal":95000,"bal2":109000,"sport":125000,"max":139000,"mass":155000,"ou":52000,"brk":35000}'))
WHERE key = 'cfg';

-- Питание и в воскресенье (по желанию клиента): еду на воскресенье везём в субботу вечером вместе с понедельником,
-- блюда — из другой недели двухнедельного меню. Цена дня — как обычно.
ALTER TABLE subs ADD COLUMN sun INTEGER NOT NULL DEFAULT 0;
ALTER TABLE checkouts ADD COLUMN sun INTEGER NOT NULL DEFAULT 0;
