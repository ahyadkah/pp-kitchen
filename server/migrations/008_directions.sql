-- Направление подписки (программа по цели): lose — похудение, keep — поддержание, gain — набор массы, sport — спорт.
ALTER TABLE subs ADD COLUMN goal TEXT NOT NULL DEFAULT '' CHECK (goal IN ('', 'lose', 'keep', 'gain', 'sport'));
-- Уже оформленным подпискам: цель из карточки клиента, если её указали; иначе — по рациону.
UPDATE subs SET goal = COALESCE(
  (SELECT CASE c.goal WHEN 'lose' THEN 'lose' WHEN 'gain' THEN 'gain' WHEN 'keep' THEN 'keep' END FROM clients c WHERE c.id = subs.client_id),
  CASE plan WHEN 'lite' THEN 'lose' WHEN 'sport' THEN 'sport' WHEN 'max' THEN 'gain' ELSE 'keep' END);
