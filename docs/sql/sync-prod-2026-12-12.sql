-- Синхронизация прод-базы с веткой main (обновлено 12.12.2026)
-- Применять в Supabase → SQL Editor. Все операции идемпотентны.

BEGIN;
SET client_min_messages TO warning;

-- ===== 1721050000000_part-batch-stock.sql =====
-- Migration: партии по складам (Phase 1)
-- Добавляет part_batch_stock и переносит текущие партии/остатки
-- на два склада (locations), без ячеек и серийных номеров.

CREATE TABLE IF NOT EXISTS part_batch_stock (
  batch_id    INT NOT NULL REFERENCES part_batches(id) ON DELETE CASCADE,
  location_id INT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  quantity    INT NOT NULL CHECK (quantity >= 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (batch_id, location_id)
);

CREATE INDEX IF NOT EXISTS idx_part_batch_stock_location
  ON part_batch_stock (location_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_part_batch_stock_part
  ON part_batch_stock (batch_id);

-- ────────────────────────────────────────────────────────────
-- Служебная локация «Общий склад (система)» не является складом:
-- переносим её остатки на первый реальный склад.
-- ────────────────────────────────────────────────────────────

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS is_stock_location BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
DECLARE
  v_system INT;
  v_target INT;
BEGIN
  SELECT id INTO v_system
  FROM locations
  WHERE name = 'Общий склад (система)'
  LIMIT 1;

  SELECT id INTO v_target
  FROM locations
  WHERE is_stock_location = TRUE
    AND (v_system IS NULL OR id <> v_system)
  ORDER BY id
  LIMIT 1;

  IF v_system IS NOT NULL AND v_target IS NOT NULL AND v_system <> v_target THEN
    UPDATE locations SET is_stock_location = FALSE WHERE id = v_system;

    INSERT INTO part_locations (part_id, location_id, quantity, updated_at)
    SELECT part_id, v_target, quantity, NOW()
    FROM part_locations
    WHERE location_id = v_system
    ON CONFLICT (part_id, location_id)
    DO UPDATE SET quantity = part_locations.quantity + EXCLUDED.quantity,
                  updated_at = NOW();

    DELETE FROM part_locations WHERE location_id = v_system;
  END IF;
END $$;

-- ────────────────────────────────────────────────────────────
-- Бэкфилл: распределяем партии по локациям.
-- Сначала заполняем существующие остатки part_locations, затем
-- лишние партии кладём на склад по умолчанию, а лишние остатки
-- локаций оформляем LEGACY-партиями.
-- ────────────────────────────────────────────────────────────

CREATE TEMP TABLE IF NOT EXISTS _part_batch_stock_backfill (
  part_id     INT NOT NULL,
  location_id INT NOT NULL,
  remaining   INT NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  v_default_location INT;
  v_supplier INT;
  p RECORD;
  b RECORD;
  l RECORD;
  v_remaining INT;
  v_take INT;
  v_batch_id INT;
  v_batch_number TEXT;
BEGIN
  SELECT id INTO v_default_location
  FROM locations
  ORDER BY (name = 'Общий склад (система)') DESC, id
  LIMIT 1;

  IF v_default_location IS NULL THEN
    RAISE EXCEPTION 'Нет ни одной локации для склада';
  END IF;

  SELECT id INTO v_supplier FROM suppliers ORDER BY id LIMIT 1;
  IF v_supplier IS NULL THEN
    INSERT INTO suppliers (name, notes)
    VALUES ('Неизвестный поставщик (миграция)', 'Автосоздан для LEGACY-партий')
    RETURNING id INTO v_supplier;
  END IF;

  INSERT INTO _part_batch_stock_backfill (part_id, location_id, remaining)
  SELECT part_id, location_id, quantity
  FROM part_locations
  WHERE quantity > 0;

  -- Партии, для которых нет ни одной строки part_locations,
  -- кладём на склад по умолчанию.
  FOR p IN
    SELECT pb.part_id, SUM(pb.current_quantity)::int AS qty
    FROM part_batches pb
    WHERE pb.current_quantity > 0
      AND NOT EXISTS (
        SELECT 1 FROM _part_batch_stock_backfill bf WHERE bf.part_id = pb.part_id
      )
    GROUP BY pb.part_id
  LOOP
    INSERT INTO _part_batch_stock_backfill (part_id, location_id, remaining)
    VALUES (p.part_id, v_default_location, p.qty);
  END LOOP;

  -- Распределяем партии по вместимости локаций (FIFO по дате прихода).
  FOR p IN
    SELECT part_id, SUM(current_quantity)::int AS qty
    FROM part_batches
    WHERE current_quantity > 0
    GROUP BY part_id
  LOOP
    FOR b IN
      SELECT id, current_quantity
      FROM part_batches
      WHERE part_id = p.part_id AND current_quantity > 0
      ORDER BY received_at ASC, id ASC
    LOOP
      v_remaining := b.current_quantity;

      FOR l IN
        SELECT location_id, remaining
        FROM _part_batch_stock_backfill
        WHERE part_id = p.part_id AND remaining > 0
        ORDER BY location_id
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_take := LEAST(v_remaining, l.remaining);

        INSERT INTO part_batch_stock (batch_id, location_id, quantity)
        VALUES (b.id, l.location_id, v_take)
        ON CONFLICT (batch_id, location_id)
        DO UPDATE SET quantity = part_batch_stock.quantity + EXCLUDED.quantity,
                      updated_at = NOW();

        UPDATE _part_batch_stock_backfill
        SET remaining = remaining - v_take
        WHERE part_id = p.part_id AND location_id = l.location_id;

        v_remaining := v_remaining - v_take;
      END LOOP;

      -- Партия больше, чем остатки по локациям: кладём остаток
      -- на склад по умолчанию (в part_locations он появится ниже).
      IF v_remaining > 0 THEN
        INSERT INTO part_batch_stock (batch_id, location_id, quantity)
        VALUES (b.id, v_default_location, v_remaining)
        ON CONFLICT (batch_id, location_id)
        DO UPDATE SET quantity = part_batch_stock.quantity + EXCLUDED.quantity,
                      updated_at = NOW();
      END IF;
    END LOOP;
  END LOOP;

  -- Остатки локаций больше, чем партий: создаём LEGACY-партию.
  FOR l IN
    SELECT part_id, location_id, remaining
    FROM _part_batch_stock_backfill
    WHERE remaining > 0
    ORDER BY part_id, location_id
  LOOP
    v_batch_number := 'LEGACY-STOCK-' || l.part_id || '-' || l.location_id;

    INSERT INTO part_batches (
      part_id, batch_number, supplier_id, purchase_price,
      initial_quantity, current_quantity, received_at
    )
    SELECT
      l.part_id, v_batch_number, v_supplier,
      COALESCE(p.purchase_price, 0),
      l.remaining, l.remaining, CURRENT_DATE
    FROM parts p
    WHERE p.id = l.part_id
    ON CONFLICT (part_id, batch_number)
    DO UPDATE SET current_quantity = part_batches.current_quantity + EXCLUDED.current_quantity
    RETURNING id INTO v_batch_id;

    INSERT INTO part_batch_stock (batch_id, location_id, quantity)
    VALUES (v_batch_id, l.location_id, l.remaining)
    ON CONFLICT (batch_id, location_id)
    DO UPDATE SET quantity = part_batch_stock.quantity + EXCLUDED.quantity,
                  updated_at = NOW();
  END LOOP;
END $$;

-- Приводим агрегаты к новой истине.
INSERT INTO part_locations (part_id, location_id, quantity, updated_at)
SELECT pb.part_id, s.location_id, SUM(s.quantity)::int, NOW()
FROM part_batch_stock s
JOIN part_batches pb ON pb.id = s.batch_id
GROUP BY pb.part_id, s.location_id
ON CONFLICT (part_id, location_id)
DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = NOW();

UPDATE part_locations pl
SET quantity = 0, updated_at = NOW()
WHERE NOT EXISTS (
  SELECT 1
  FROM part_batch_stock s
  JOIN part_batches pb ON pb.id = s.batch_id
  WHERE pb.part_id = pl.part_id AND s.location_id = pl.location_id
);

UPDATE parts p
SET quantity = COALESCE((
  SELECT SUM(pb.current_quantity)::int
  FROM part_batches pb
  WHERE pb.part_id = p.id
), 0);

-- ────────────────────────────────────────────────────────────
-- Триггеры: part_batch_stock — источник истины для партий,
-- part_locations и parts.quantity.
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION recalc_batch_stock(
  p_batch_id INT,
  p_location_id INT
) RETURNS void AS $$
DECLARE
  v_part_id INT;
BEGIN
  UPDATE part_batches
  SET current_quantity = COALESCE((
    SELECT SUM(quantity)::int
    FROM part_batch_stock
    WHERE batch_id = p_batch_id
  ), 0)
  WHERE id = p_batch_id;

  SELECT part_id INTO v_part_id
  FROM part_batches
  WHERE id = p_batch_id;

  IF v_part_id IS NOT NULL AND EXISTS (SELECT 1 FROM parts WHERE id = v_part_id) THEN
    INSERT INTO part_locations (part_id, location_id, quantity, updated_at)
    VALUES (
      v_part_id,
      p_location_id,
      COALESCE((
        SELECT SUM(s.quantity)::int
        FROM part_batch_stock s
        JOIN part_batches pb ON pb.id = s.batch_id
        WHERE pb.part_id = v_part_id AND s.location_id = p_location_id
      ), 0),
      NOW()
    )
    ON CONFLICT (part_id, location_id)
    DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = NOW();
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sync_part_batch_stock_quantities() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM recalc_batch_stock(OLD.batch_id, OLD.location_id);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.batch_id IS DISTINCT FROM NEW.batch_id
       OR OLD.location_id IS DISTINCT FROM NEW.location_id THEN
      PERFORM recalc_batch_stock(OLD.batch_id, OLD.location_id);
    END IF;
    PERFORM recalc_batch_stock(NEW.batch_id, NEW.location_id);
    RETURN NEW;
  ELSE
    PERFORM recalc_batch_stock(NEW.batch_id, NEW.location_id);
    RETURN NEW;
  END IF;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_part_batch_stock_sync ON part_batch_stock;
CREATE TRIGGER trg_part_batch_stock_sync
AFTER INSERT OR UPDATE OR DELETE ON part_batch_stock
FOR EACH ROW EXECUTE FUNCTION sync_part_batch_stock_quantities();


-- ===== 1721060000000_stock-documents.sql =====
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


-- ===== 1721070000000_order-parts-location.sql =====
-- Migration: заказ списывает запчасть с выбранного склада (Phase 3)

ALTER TABLE order_parts
  ADD COLUMN IF NOT EXISTS location_id INT REFERENCES locations(id),
  ADD COLUMN IF NOT EXISTS writeoff_document_id INT REFERENCES stock_documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_parts_location
  ON order_parts (location_id);
CREATE INDEX IF NOT EXISTS idx_order_parts_writeoff_document
  ON order_parts (writeoff_document_id);


-- ===== 1721080000000_inventory-reconciliation.sql =====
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


-- ===== 1721090000000_phase5-fefo-transit.sql =====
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


-- ===== 1721100000000_order-roapp-fields.sql =====
-- Migration: поля заказа как в ROApp — срочность и предоплата

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS prepayment NUMERIC(12, 2) NOT NULL DEFAULT 0;



-- ===== 1721110000000_commission-rules.sql =====
-- Migration: правила комиссий (как в ROApp)
-- База расчёта: amount (от суммы) или profit (от прибыли).
-- per_unit: процент берётся с единицы товара и умножается на количество.
-- scope: global | role | category | service | part. Наиболее конкретное правило выигрывает.

CREATE TABLE IF NOT EXISTS commission_rules (
  id          SERIAL PRIMARY KEY,
  scope       VARCHAR(20) NOT NULL CHECK (scope IN ('global', 'role', 'category', 'service', 'part')),
  scope_id    INT,
  user_id     INT REFERENCES users(id) ON DELETE CASCADE,
  role        VARCHAR(20),
  calc_base   VARCHAR(20) NOT NULL DEFAULT 'amount' CHECK (calc_base IN ('amount', 'profit')),
  percent     NUMERIC(6, 2) NOT NULL CHECK (percent >= 0 AND percent <= 100),
  min_amount  NUMERIC(12, 2),
  per_unit    BOOLEAN NOT NULL DEFAULT FALSE,
  priority    INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commission_rules_lookup
  ON commission_rules (scope, scope_id, user_id);


-- ===== 1721120000000_order-events.sql =====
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


-- ===== 1721130000000_order-files.sql =====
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


-- ===== 1721140000000_employee-ledger.sql =====
-- Migration: баланс сотрудников — начисления комиссий и выплаты (payroll)

CREATE TABLE IF NOT EXISTS employee_ledger (
  id          SERIAL PRIMARY KEY,
  employee_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        VARCHAR(20) NOT NULL CHECK (kind IN ('accrual', 'payout', 'adjustment')),
  order_id    INT REFERENCES orders(id) ON DELETE SET NULL,
  amount      NUMERIC(12, 2) NOT NULL,
  comment     TEXT,
  created_by  INT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employee_ledger_employee ON employee_ledger (employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_employee_ledger_order ON employee_ledger (order_id);


-- ===== 1721150000000_app-settings.sql =====
-- Migration: общие настройки приложения (порядок ролей в каскаде комиссий)

CREATE TABLE IF NOT EXISTS app_settings (
  key        VARCHAR(80) PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (key, value)
VALUES ('commission_role_order', '["master", "reception", "admin"]'::jsonb)
ON CONFLICT (key) DO NOTHING;


-- ===== 1721160000000_temporary-services.sql =====
-- Migration: разовые услуги — попадают в заказ, но не в справочник

ALTER TABLE services
  ADD COLUMN IF NOT EXISTS is_temporary BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_services_temporary ON services (is_temporary);


-- ===== 1721170000000_order-services-technician.sql =====
-- Migration: техник на строке услуги (было добавлено вручную, фиксируем файлом)

ALTER TABLE order_services
  ADD COLUMN IF NOT EXISTS technician_id INT REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_services_technician ON order_services (technician_id);


COMMIT;
