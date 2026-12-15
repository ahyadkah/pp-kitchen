-- Смена рациона по ходу подписки (1.45.0). Клиент меняет рацион в кабинете с ближайшей доставки, которую ещё можно поменять.
-- Подписка делится: прежняя заканчивается перед этим днём (next_id — продолжение), новая с новым рационом идёт дальше (prev_id).
-- Если подписка ещё не началась — рацион меняется в ней самой.
ALTER TABLE subs ADD COLUMN prev_id TEXT;
ALTER TABLE subs ADD COLUMN next_id TEXT;
-- Баланс клиента, сум: перешёл на рацион дешевле — разница здесь и зачитывается при следующей подписке в кабинете.
ALTER TABLE clients ADD COLUMN credit INTEGER NOT NULL DEFAULT 0;
-- Онлайн-доплата за смену рациона идёт через те же заказы: kind = 'change', from_sub — какую подписку меняем.
-- credit — сколько зачли с баланса при покупке.
ALTER TABLE checkouts ADD COLUMN kind TEXT NOT NULL DEFAULT 'buy';
ALTER TABLE checkouts ADD COLUMN from_sub TEXT;
ALTER TABLE checkouts ADD COLUMN credit INTEGER NOT NULL DEFAULT 0;
-- Поправка стоимости подписки, сум: стоимость = price + carry. price — сколько клиент платит деньгами за эту подписку,
-- carry — что уже оплачено в прежней подписке (перенесено при смене рациона) или снято на баланс.
ALTER TABLE subs ADD COLUMN carry INTEGER NOT NULL DEFAULT 0;
