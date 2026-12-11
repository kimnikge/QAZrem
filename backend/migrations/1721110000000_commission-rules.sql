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
