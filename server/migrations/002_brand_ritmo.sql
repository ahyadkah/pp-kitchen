-- Новое название бизнеса — Ritmo. Меняем только прежнее название по умолчанию:
-- если владелец уже вписал своё, оно остаётся.
UPDATE settings
   SET value = json_set(value, '$.brand', 'Ritmo'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE key = 'cfg' AND json_extract(value, '$.brand') = 'ПП Наманган';
UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'rev';
