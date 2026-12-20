-- Клиент: фамилия и второй телефон (как в ROApp: Имя / Фамилия / Телефон 2)

ALTER TABLE clients ADD COLUMN IF NOT EXISTS surname text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS phone2 text;

CREATE INDEX IF NOT EXISTS idx_clients_surname ON clients (surname);
