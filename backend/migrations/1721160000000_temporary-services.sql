-- Migration: разовые услуги — попадают в заказ, но не в справочник

ALTER TABLE services
  ADD COLUMN IF NOT EXISTS is_temporary BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_services_temporary ON services (is_temporary);
