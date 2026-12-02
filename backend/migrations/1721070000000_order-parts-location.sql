-- Migration: заказ списывает запчасть с выбранного склада (Phase 3)

ALTER TABLE order_parts
  ADD COLUMN IF NOT EXISTS location_id INT REFERENCES locations(id),
  ADD COLUMN IF NOT EXISTS writeoff_document_id INT REFERENCES stock_documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_parts_location
  ON order_parts (location_id);
CREATE INDEX IF NOT EXISTS idx_order_parts_writeoff_document
  ON order_parts (writeoff_document_id);
