-- Соцсети Ritmo на сайте: Instagram и Telegram-канал @ritmo_uz. Ставим, только если владелец ещё не вписал свои.
UPDATE settings SET value = json_set(value, '$.social', json_object('instagram', 'ritmo_uz', 'telegram', 'ritmo_uz'))
  WHERE key = 'cfg' AND json_valid(value) AND json_type(value, '$.social') IS NULL;
UPDATE settings SET value = json_set(value, '$.social.instagram', 'ritmo_uz')
  WHERE key = 'cfg' AND json_valid(value) AND json_type(value, '$.social') = 'object' AND COALESCE(json_extract(value, '$.social.instagram'), '') = '';
UPDATE settings SET value = json_set(value, '$.social.telegram', 'ritmo_uz')
  WHERE key = 'cfg' AND json_valid(value) AND json_type(value, '$.social') = 'object' AND COALESCE(json_extract(value, '$.social.telegram'), '') = '';
