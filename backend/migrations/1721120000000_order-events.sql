-- Migration: журнал событий заказа (как «All events» в ROApp)

CREATE TABLE IF NOT EXISTS order_events (
  id         SERIAL PRIMARY KEY,
  order_id   INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  user_id    INT REFERENCES users(id),
  kind       VARCHAR(30) NOT NULL,
  field      VARCHAR(60),
  old_value  TEXT,
  new_value  TEXT,
  comment    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events (order_id, created_at DESC);
