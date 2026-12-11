-- Migration: техник на строке услуги (было добавлено вручную, фиксируем файлом)

ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS technician_id INT REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_services_technician ON order_services (technician_id);
