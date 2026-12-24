-- Объединённый идентификатор устройства (IMEI / серийный номер) как в ROApp:
-- imei больше не обязателен — серийник может храниться в serial_number
ALTER TABLE devices ALTER COLUMN imei DROP NOT NULL;
