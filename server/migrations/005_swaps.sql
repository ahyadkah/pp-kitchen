-- Замена нелюбимых блюд: список «приём|блюдо» в JSON, вместо них клиенту кладут запасное блюдо приёма
ALTER TABLE clients ADD COLUMN swaps TEXT NOT NULL DEFAULT '[]';
