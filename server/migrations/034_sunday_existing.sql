-- 1.49.1. Кухня уже работала по воскресеньям (в настройках рабочие дни — все семь): все оформленные подписки
-- шли с воскресеньями. Теперь воскресенье — выбор клиента, поэтому у них отмечаем «с воскресеньями», чтобы дни не сдвинулись.
UPDATE subs SET sun = 1 WHERE EXISTS (SELECT 1 FROM settings s, json_each(s.value, '$.workdays') j WHERE s.key = 'cfg' AND j.value = 0);
UPDATE checkouts SET sun = 1 WHERE status = 'new' AND EXISTS (SELECT 1 FROM settings s, json_each(s.value, '$.workdays') j WHERE s.key = 'cfg' AND j.value = 0);
