-- Наклейки: новый размер по умолчанию — 58×60 мм (было 58×40) и вид «Светлый».
-- Меняем только если владелец не выбирал свой размер: 58×40 был размером по умолчанию.
UPDATE settings SET value = json_set(value, '$.label.h', 60)
  WHERE key = 'cfg' AND json_valid(value)
    AND json_extract(value, '$.label.w') = 58 AND json_extract(value, '$.label.h') = 40;
-- Вид: «Светлый» (b), если вид ещё не выбирали.
UPDATE settings SET value = json_set(value, '$.label.style', 'b')
  WHERE key = 'cfg' AND json_valid(value)
    AND json_type(value, '$.label') = 'object' AND json_extract(value, '$.label.style') IS NULL;
