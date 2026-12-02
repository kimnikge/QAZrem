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
