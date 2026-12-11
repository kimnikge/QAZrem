-- Migration: поля заказа как в ROApp — срочность и предоплата

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS prepayment NUMERIC(12, 2) NOT NULL DEFAULT 0;

