-- Migration: инвентаризация со сведением (Phase 4)

ALTER TABLE inventory_sheets
  ADD COLUMN IF NOT EXISTS category_id INT REFERENCES part_categories(id),
  ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ;

ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS resolution_type VARCHAR(30),
  ADD COLUMN IF NOT EXISTS resolution_document_id INT REFERENCES stock_documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolution_location_id INT REFERENCES locations(id),
  ADD COLUMN IF NOT EXISTS resolution_category_id INT REFERENCES part_categories(id),
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

ALTER TABLE inventory_items DROP CONSTRAINT IF EXISTS inventory_items_resolution_type_check;
ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_resolution_type_check
  CHECK (resolution_type IS NULL OR resolution_type IN (
    'writeoff', 'receipt', 'transfer', 'category_change', 'unknown'
  ));

CREATE INDEX IF NOT EXISTS idx_inventory_items_resolution
  ON inventory_items (resolution_type, resolution_document_id);
