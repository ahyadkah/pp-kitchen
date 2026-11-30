-- Имя и фамилия клиента — раздельно. Поле name остаётся как «Имя Фамилия» для списков, поиска и наклеек.
-- Старые записи: первое слово — имя, остальное — фамилия.
ALTER TABLE clients ADD COLUMN first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE clients ADD COLUMN last_name TEXT NOT NULL DEFAULT '';
UPDATE clients SET
  first_name = CASE WHEN instr(trim(name), ' ') > 0 THEN substr(trim(name), 1, instr(trim(name), ' ') - 1) ELSE trim(name) END,
  last_name = CASE WHEN instr(trim(name), ' ') > 0 THEN trim(substr(trim(name), instr(trim(name), ' ') + 1)) ELSE '' END;
