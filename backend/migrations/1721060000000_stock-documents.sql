-- Migration: документы склада (Phase 2)
-- Шапка документа, строки, лента событий и связь с part_movements.

CREATE SEQUENCE IF NOT EXISTS stock_document_number_seq;

CREATE TABLE IF NOT EXISTS stock_documents (
  id                SERIAL PRIMARY KEY,
  doc_type          VARCHAR(30) NOT NULL,
  number            VARCHAR(40) NOT NULL UNIQUE,
  status            VARCHAR(20) NOT NULL DEFAULT 'draft',
  from_location_id  INT REFERENCES locations(id),
  to_location_id    INT REFERENCES locations(id),
  supplier_id       INT REFERENCES suppliers(id),
  order_id          INT REFERENCES orders(id),
  parent_id         INT REFERENCES stock_documents(id),
  reason            TEXT,
  comment           TEXT,
  created_by        INT NOT NULL REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  posted_at         TIMESTAMPTZ,
  cancelled_at      TIMESTAMPTZ,
  CHECK (doc_type IN ('receipt','writeoff','transfer','supplier_return','stocktaking')),
  CHECK (status IN ('draft','posted','cancelled'))
);

CREATE TABLE IF NOT EXISTS stock_document_items (
  id              SERIAL PRIMARY KEY,
  document_id     INT NOT NULL REFERENCES stock_documents(id) ON DELETE CASCADE,
  part_id         INT NOT NULL REFERENCES parts(id),
  batch_id        INT REFERENCES part_batches(id),
  batch_number    VARCHAR(100),
  quantity        INT NOT NULL CHECK (quantity > 0),
  purchase_price  DECIMAL(10,2),
  selling_price   DECIMAL(10,2),
  comment         TEXT
);

CREATE TABLE IF NOT EXISTS stock_document_events (
  id          SERIAL PRIMARY KEY,
  document_id INT NOT NULL REFERENCES stock_documents(id) ON DELETE CASCADE,
  user_id     INT REFERENCES users(id),
  event_type  VARCHAR(40) NOT NULL,
  payload     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_documents_type_status
  ON stock_documents (doc_type, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_documents_created
  ON stock_documents (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_document_items_document
  ON stock_document_items (document_id);
CREATE INDEX IF NOT EXISTS idx_stock_document_events_document
  ON stock_document_events (document_id, created_at);

ALTER TABLE stock_document_items DROP CONSTRAINT IF EXISTS stock_document_items_part_id_fkey;
ALTER TABLE stock_document_items ADD CONSTRAINT stock_document_items_part_id_fkey
  FOREIGN KEY (part_id) REFERENCES parts(id) ON DELETE CASCADE;

ALTER TABLE part_movements
  ADD COLUMN IF NOT EXISTS document_id INT REFERENCES stock_documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS document_item_id INT REFERENCES stock_document_items(id) ON DELETE SET NULL;

ALTER TABLE part_movements DROP CONSTRAINT IF EXISTS part_movements_type_check;
ALTER TABLE part_movements ADD CONSTRAINT part_movements_type_check
  CHECK (type IN (
    'incoming',
    'outgoing',
    'writeoff',
    'return_order',
    'return_supplier',
    'correction',
    'transfer',
    'reversal'
  ));

CREATE INDEX IF NOT EXISTS idx_part_movements_document
  ON part_movements (document_id);
