-- 1.49.2. Владелец поправил цены (16 декабря 2026): Balance 99 000, Pro 129 000, Ultra 159 000, Duo 55 000.
UPDATE settings SET value = json_set(value, '$.prices', json_patch(COALESCE(json_extract(value, '$.prices'), '{}'),
  '{"bal":99000,"sport":129000,"mass":159000,"ou":55000}'))
WHERE key = 'cfg';
