-- Название снова Ritmo, адреса прежние: программа ritmo-app.uz, сайт ritmo-health.uz (отмена миграции 023).
-- Текст SMS о доставке по умолчанию, укороченный в 1.33.0, возвращаем как был («привезём ваше питание»).
UPDATE settings
   SET value = replace(replace(replace(replace(value,
         'привезём питание на {дни}. Приятного аппетита! Ritmda, {телефон}', 'привезём ваше питание на {дни}. Приятного аппетита! Ritmda, {телефон}'),
         'ritmda-app.uz', 'ritmo-app.uz'), 'ritmda.uz', 'ritmo-health.uz'), 'Ritmda', 'Ritmo')
 WHERE key = 'cfg' AND json_valid(value)
   AND (instr(value, 'Ritmda') > 0 OR instr(value, 'ritmda-app.uz') > 0 OR instr(value, 'ritmda.uz') > 0);
UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'rev';
