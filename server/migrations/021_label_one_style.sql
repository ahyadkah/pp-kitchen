-- Наклейки: остался один вид — «Светлый». Настройка «Вид наклеек» убрана, старое значение не нужно.
UPDATE settings SET value = json_remove(value, '$.label.style') WHERE key = 'cfg' AND json_valid(value);
