-- 20.12.2026: поля клиента Фамилия и Телефон 2 (как в ROApp)
BEGIN;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS surname text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS phone2 text;
CREATE INDEX IF NOT EXISTS idx_clients_surname ON clients (surname);
COMMIT;
