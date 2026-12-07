-- Новое название бизнеса — Ritmda (было Ritmo), новые адреса: программа ritmda-app.uz, сайт ritmda.uz.
-- В настройках меняем название, подпись в текстах SMS и прежние адреса. Журналы и старые уведомления не трогаем.
UPDATE settings
   SET value = replace(replace(replace(value, 'ritmo-health.uz', 'ritmda.uz'), 'ritmo-app.uz', 'ritmda-app.uz'), 'Ritmo', 'Ritmda')
 WHERE key = 'cfg' AND json_valid(value)
   AND (instr(value, 'Ritmo') > 0 OR instr(value, 'ritmo-health.uz') > 0 OR instr(value, 'ritmo-app.uz') > 0);
UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'rev';
