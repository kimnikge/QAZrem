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
