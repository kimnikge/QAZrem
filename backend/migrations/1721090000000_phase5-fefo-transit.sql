-- Migration: FEFO, срок годности и многоэтапные перемещения (Phase 5)

ALTER TABLE part_batches
  ADD COLUMN IF NOT EXISTS expiry_date DATE;

ALTER TABLE stock_document_items
  ADD COLUMN IF NOT EXISTS expiry_date DATE;

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS is_transit BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO locations (name, address, is_stock_location, is_transit)
SELECT 'В пути', 'Виртуальный склад доставки', FALSE, TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM locations WHERE name = 'В пути' AND is_transit = TRUE
);

ALTER TABLE stock_documents
  ADD COLUMN IF NOT EXISTS is_multi_step BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;

ALTER TABLE stock_documents DROP CONSTRAINT IF EXISTS stock_documents_status_check;
ALTER TABLE stock_documents ADD CONSTRAINT stock_documents_status_check
  CHECK (status IN ('draft', 'in_transit', 'posted', 'cancelled'));

CREATE INDEX IF NOT EXISTS idx_part_batches_expiry
  ON part_batches (expiry_date);
