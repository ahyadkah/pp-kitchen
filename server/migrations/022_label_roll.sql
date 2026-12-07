-- Наклейки: вместо «да/нет» для цветного рулона (pre, версия 1.31) — какой рулон: белый (plain), с полосой (band) или с окном (window).
UPDATE settings SET value = json_remove(json_set(value, '$.label.roll', CASE WHEN json_extract(value, '$.label.pre') THEN 'band' ELSE 'plain' END), '$.label.pre')
  WHERE key = 'cfg' AND json_valid(value) AND json_type(value, '$.label.pre') IS NOT NULL;
