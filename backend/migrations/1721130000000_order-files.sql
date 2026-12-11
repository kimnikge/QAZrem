-- Migration: файлы заказа (вкладка Files как в ROApp)

CREATE TABLE IF NOT EXISTS order_files (
  id          SERIAL PRIMARY KEY,
  order_id    INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  file_name   VARCHAR(255) NOT NULL,
  mime_type   VARCHAR(120) NOT NULL,
  size_bytes  INT NOT NULL,
  storage_path TEXT NOT NULL,
  uploaded_by INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_files_order ON order_files (order_id);
